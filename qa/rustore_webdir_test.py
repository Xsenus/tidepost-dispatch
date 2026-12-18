from pathlib import Path
import io
import json
import sys
import tempfile
import unittest
import zipfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from stage_rustore import payload, config_gate, staged_zip, digest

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


if __name__=='__main__':unittest.main()
