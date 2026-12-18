from pathlib import Path
import io
import json
import sys
import tempfile
import unittest
import zipfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from stage_rustore import payload, config_gate, staged_zip, digest, verify_webdir

HTML=b'<html lang="ru"><head><script type="module" src="./assets/game.js"></script></head><body><a href="#planner">Plan</a></body></html>'

def receipt(files):
    rows=[{'path':name,'bytes':len(raw),'sha256':digest(raw)} for name,raw in sorted(files.items())]
    return {'schema':1,'kind':'local-release-candidate','levels':1000,'commit':'d'*40,
            'catalogSha256':'a'*64,'siteSha256':digest(json.dumps(rows,separators=(',',':')).encode()),'files':rows}


class RustoreWebDirTests(unittest.TestCase):
    def files(self, html=HTML, js=b'export{}'):
        return {'index.html':html,'assets/game.js':js}

    def config(self, **extra):
        return {'appName':'Synthetic Test','appId':'org.example.synthetic','webDir':'www',**extra}

    def checked(self, files, *, receipt_override=None, extras=None):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td);(site/'assets').mkdir()
            for name,data in {**files,**(extras or {})}.items(): (site/name).write_bytes(data)
            return payload(site, receipt_override or receipt(files))

    def test_handoff_is_deterministic_exact_and_not_an_apk(self):
        sample=self.files()
        data,proof=self.checked(sample)
        self.assertEqual(data,sample)
        self.assertTrue(proof['requiresNativeAcceptance'])
        self.assertEqual(proof['webDir'],'www')
        raw=staged_zip(data,proof)
        self.assertEqual(raw,staged_zip(dict(reversed(list(data.items()))),proof))
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.namelist(),['webdir-receipt.json','www/assets/game.js','www/index.html'])
            self.assertEqual(z.read('www/index.html'),HTML)
            self.assertEqual(z.read('www/assets/game.js'),sample['assets/game.js'])
            self.assertEqual(json.loads(z.read('webdir-receipt.json')),proof)

    def test_tampering_and_unlisted_files_fail(self):
        sample=self.files()
        with self.assertRaisesRegex(ValueError,'differs'):self.checked(self.files(js=b'changed'),receipt_override=receipt(sample))
        with self.assertRaisesRegex(ValueError,'file set'):self.checked(sample,extras={'assets/extra.js':b'not owned'})
        with self.assertRaisesRegex(ValueError,'digest'):self.checked(sample,receipt_override={**receipt(sample),'siteSha256':'f'*64})

    def test_incomplete_campaign_not_a_candidate(self):
        sample=self.files()
        with self.assertRaisesRegex(ValueError,'1000'):self.checked(sample,receipt_override={**receipt(sample),'levels':999})

    def test_does_not_stage_portal_or_mock(self):
        for marker in (b'/sdk.js',b'YaGames.init',b'tidepostPortalFixture',b'serviceWorker.register'):
            with self.subTest(marker=marker),self.assertRaises(ValueError):self.checked(self.files(js=marker))

    def test_resource_policy_checks_remote_and_filesystem_root(self):
        for url in (b'/assets/game.js',b'https://example.invalid/game.js',b'//example.invalid/game.js',b'./assets/missing.js'):
            with self.subTest(url=url),self.assertRaises(ValueError):self.checked(self.files(HTML.replace(b'./assets/game.js',url)))

    def test_no_special_html_capability(self):
        for markup in (b'<iframe></iframe>',b'<base href="/"><meta http-equiv="refresh">',b'<a onclick="fake()">x</a>',b'<script>alert(1)</script>'):
            with self.subTest(markup=markup),self.assertRaises(ValueError):self.checked(self.files(HTML.replace(b'</head>',markup+b'</head>')))

    def test_config_allows_approved_stable_offline_shape(self):
        self.assertTrue(config_gate(self.config()))
        self.assertTrue(config_gate(self.config(server={'hostname':'localhost','androidScheme':'https','cleartext':False,'allowNavigation':[]},
            android={'allowMixedContent':False,'webContentsDebuggingEnabled':False,'loggingBehavior':'none'})))

    def test_config_blocks_live_reload_and_origin_changes(self):
        for value in ({'url':'http://127.0.0.1:5173'},{'hostname':'game.example.invalid'},{'androidScheme':'file'},
                      {'cleartext':True},{'allowNavigation':['example.invalid']}):
            with self.subTest(value=value),self.assertRaises(ValueError):config_gate(self.config(server=value))

    def test_config_blocks_debug_permission_and_identity_regressions(self):
        for extra in ({'android':{'webContentsDebuggingEnabled':True}},{'android':{'allowMixedContent':True}},
                      {'loggingBehavior':'production'},{'appId':None},{'webDir':'dist'}):
            with self.subTest(extra=extra),self.assertRaises(ValueError):config_gate(self.config(**extra))


class PayloadProofTests(unittest.TestCase):
    files=RustoreWebDirTests.files
    checked=RustoreWebDirTests.checked
    # In addition to the packager's unit tests, verify hostile *readback* independently.
    def verify_fixture(self,patch=None,change=None,*,source=None,site=None):
        files=self.files()
        catalog=json.dumps({'levels':[{'id':f'TP-{i:04}'} for i in range(1,1001)]}).encode()
        normal={**receipt(files),'catalogSha256':digest(catalog)}
        data,proof=self.checked(files,receipt_override=normal)
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/'webdir.zip'
            path.write_bytes(staged_zip(data if change is None else change(data),proof if patch is None else patch(proof)))
            return verify_webdir(path,expected_source=source or normal['commit'],
                                 expected_site=site or normal['siteSha256'],catalog=catalog)

    def test_handoff_validates_against_trusted_receipt_and_catalog(self):
        data,proof=self.verify_fixture()
        self.assertEqual(data,self.files())
        self.assertTrue(proof['requiresNativeAcceptance'])

    def test_forged_source_origin_flag_schema_levels_and_webdir_fail(self):
        for key,bad in [('schema',True),('schema',2),('source','f'*40),('source','D'*40),
                        ('originModel','http://localhost'),('originModel','https://example.invalid'),
                        ('requiresNativeAcceptance',False),('requiresNativeAcceptance',1),('levels',999),
                        ('levels',1000.0),('webDir','dist')]:
            with self.subTest(key=key,bad=bad),self.assertRaises(ValueError):
                self.verify_fixture(lambda proof:{**proof,key:bad})

    def test_caller_source_and_site_are_not_optional_or_self_reported(self):
        for args in ({'source':'e'*40},{'source':'D'*40},{'site':'c'*64},{'site':'invalid'}):
            with self.subTest(args=args),self.assertRaises(ValueError):
                self.verify_fixture(**args)

    def test_forged_inventory_digest_and_order_fail(self):
        with self.assertRaisesRegex(ValueError,'trusted site'):
            self.verify_fixture(lambda p:{**p,'files':[{**r,'sha256':'b'*64} for r in p['files']]})
        with self.assertRaisesRegex(ValueError,'order'):
            self.verify_fixture(lambda p:{**p,'files':p['files'][::-1]})

    def test_wrong_catalog_and_hash_correct_member_name_with_bad_bytes_fail(self):
        with self.assertRaisesRegex(ValueError,'trusted source, site or catalog'):
            self.verify_fixture(lambda p:{**p,'catalogSha256':'b'*64})
        with self.assertRaisesRegex(ValueError,'member digest'):
            self.verify_fixture(change=lambda d:{**d,'assets/game.js':b'export[]'})

    def test_duplicate_json_receipt_fields_fail_before_assets(self):
        files=self.files()
        catalog=json.dumps({'levels':[{'id':str(n)} for n in range(1000)]}).encode()
        normal={**receipt(files),'catalogSha256':digest(catalog)}
        _,proof=self.checked(files,receipt_override=normal)
        duplicate=json.dumps(proof).replace('"schema": 1','"schema": 0, "schema": 1')
        with tempfile.TemporaryDirectory() as td:
            archive=Path(td)/'duplicate.zip'
            with zipfile.ZipFile(archive,'w') as z:
                z.writestr('webdir-receipt.json',duplicate)
                for name,raw in files.items():z.writestr('www/'+name,raw)
            with self.assertRaisesRegex(ValueError,'Duplicate receipt keys'):
                verify_webdir(archive,expected_source=normal['commit'],expected_site=normal['siteSha256'],catalog=catalog)

    def test_oversize_unlisted_and_wrong_size_members_fail(self):
        with self.assertRaisesRegex(ValueError,'Unexpected ZIP member'):
            self.verify_fixture(change=lambda d:{**d,'extra.env':b'synthetic'})
        with self.assertRaisesRegex(ValueError,'member size'):
            self.verify_fixture(change=lambda d:{**d,'assets/game.js':b'export {a}'})
        with self.assertRaisesRegex(ValueError,'Uncompressed'):
            self.verify_fixture(change=lambda d:{**d,'assets/game.js':b'x'*(8_000_000+32769)})

if __name__=='__main__':unittest.main()
