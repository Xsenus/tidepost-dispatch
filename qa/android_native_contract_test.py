"""Offline native input negative tests. All apparent toolchain artifacts are fixtures."""
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from check_android_offline import DESIGN, candidate_profile, probe, verify_config, verify_manifest, verify_native_assets

XML=(DESIGN/'merged-manifest.fixture.xml').read_text(encoding='utf-8')
PROFILE=candidate_profile()


class NativeOfflineTest(unittest.TestCase):
    def manifest(self, text):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/'AndroidManifest.xml';path.write_text(text,encoding='utf-8')
            return verify_manifest(path,PROFILE)

    def test_synthetic_merged_manifest_and_config_pass_without_android_runtime(self):
        self.assertTrue(self.manifest(XML))
        self.assertEqual(verify_config(DESIGN/'capacitor.test.json',PROFILE)['server']['hostname'],'localhost')
        self.assertFalse(PROFILE['storeRelease'])

    def test_permissions_debug_cleartext_backup_and_shared_uid_denied(self):
        for marker in ('android:debuggable','android:usesCleartextTraffic','android:allowBackup'):
            with self.subTest(marker=marker), self.assertRaises(ValueError):
                self.manifest(XML.replace(marker+'="false"',marker+'="true"'))
        for insertion in ('<uses-permission android:name="android.permission.INTERNET"/>',
                          '<uses-permission-sdk-23 android:name="android.permission.ACCESS_FINE_LOCATION"/>',
                          '<queries><package android:name="example.fixture"/></queries>'):
            with self.subTest(tag=insertion),self.assertRaises(ValueError):
                self.manifest(XML.replace('<application ',insertion+'<application '))
        with self.assertRaises(ValueError):self.manifest(XML.replace('android:versionCode=','android:sharedUserId="example.fixture" android:versionCode='))

    def test_unexpected_application_class_and_permissions_rejected(self):
        for attribute in ('android:name=".ExtraApplication"', 'android:permission="example.protected.ACCESS"',
                          'android:theme="@style/UnreviewedTheme"', 'android:label="@string/future_label"'):
            with self.subTest(attribute=attribute),self.assertRaisesRegex(ValueError,'application attributes'):
                self.manifest(XML.replace('<application ','<application '+attribute+' '))

    def test_minimal_attribute_shapes_at_each_manifest_depth(self):
        changes=(
            ('<manifest ', '<manifest android:versionName="0.1" '),
            ('<uses-sdk ', '<uses-sdk android:maxSdkVersion="36" '),
            ('<activity ', '<activity android:permission="example.protected.LAUNCH" '),
            ('<intent-filter>', '<intent-filter android:priority="99">'),
            ('<action ', '<action invented="true" '),
            ('<category ', '<category android:label="foreign" '),
        )
        for old,new in changes:
            with self.subTest(old=old,new=new),self.assertRaisesRegex(ValueError,'attributes'):
                self.manifest(XML.replace(old,new))

    def test_expanded_namespace_not_spelling_controls_attribute_policy(self):
        self.assertTrue(self.manifest(XML.replace('xmlns:android=','xmlns:d=').replace('android:','d:')))
        alias=XML.replace('<manifest ','<manifest xmlns:external="urn:other" ')
        self.assertRaisesRegex(ValueError,'application attributes',self.manifest,
                               alias.replace('<application ','<application external:debuggable="false" '))
        self.assertRaisesRegex(ValueError,'application attributes',self.manifest,
                               XML.replace('<application android:allowBackup','<application allowBackup'))

    def test_leaf_elements_cannot_hide_nested_metadata(self):
        first=XML.replace('android:name="android.intent.action.MAIN" />',
                          'android:name="android.intent.action.MAIN"><meta-data android:name="unexpected"/></action>')
        second=XML.replace('android:targetSdkVersion="36" />',
                           'android:targetSdkVersion="36"><hidden/></uses-sdk>')
        for mutation in (first,second):
            with self.subTest(mutation=mutation[-240:]),self.assertRaises(ValueError):self.manifest(mutation)

    def test_min_target_package_and_version_pin(self):
        for old,bad in (('Version="26"','Version="24"'),('Version="36"','Version="34"'),
                        ('android:versionCode="1"','android:versionCode="2"'),
                        ('package="invalid.packaging.tidepost.offlinecheck"','package="ru.example.production"')):
            with self.subTest(old=old),self.assertRaises(ValueError):self.manifest(XML.replace(old,bad))

    def test_extra_exported_component_or_deeplink_denied(self):
        with self.assertRaises(ValueError):
            self.manifest(XML.replace('</application>','<receiver android:name=".Other" android:exported="true"/></application>'))
        with self.assertRaises(ValueError):
            self.manifest(XML.replace('</intent-filter>','<data android:scheme="https"/></intent-filter>'))
        with self.assertRaises(ValueError):
            self.manifest(XML.replace('android:exported="true"','android:exported="false"'))

    def test_overlay_and_document_type_rejected_before_claiming_merged_manifest(self):
        with self.assertRaises(ValueError):
            self.manifest(XML.replace('<manifest ','<manifest xmlns:tools="http://schemas.android.com/tools" tools:node="merge" '))
        with self.assertRaises(ValueError):
            self.manifest(XML.replace('<manifest ','<!DOCTYPE manifest [<!ENTITY ext "fixture">]><manifest '))

    def test_cap_config_is_test_identity_and_stable_origin_only(self):
        cfg=json.loads((DESIGN/'capacitor.test.json').read_text(encoding='utf-8'))
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/'capacitor.config.json'
            for injected in ({'appId':'org.example.production'},
                             {'server':{'url':'http://127.0.0.1:5173'}},
                             {'server':{'hostname':'changed.invalid'}},
                             {'android':{'allowMixedContent':True}}):
                with self.subTest(injected=injected),self.assertRaises(ValueError):
                    path.write_text(json.dumps({**cfg,**injected}),encoding='utf-8')
                    verify_config(path,PROFILE)

    def test_verified_assets_are_exact_not_raw_standalone_or_extra_bridges(self):
        with tempfile.TemporaryDirectory() as td:
            pub=Path(td); (pub/'assets').mkdir()
            specimen={'index.html':b'<html></html>','assets/game.js':b'export {};'}
            for name,raw in specimen.items():(pub/name).write_bytes(raw)
            self.assertEqual(verify_native_assets(pub,specimen),sorted(specimen))
            (pub/'cordova.js').write_bytes(b'new unreviewed bridge')
            with self.assertRaisesRegex(ValueError,'Unreviewed'):verify_native_assets(pub,specimen)
            (pub/'cordova.js').unlink()
            (pub/'assets/game.js').write_bytes(b'mutated JS')
            with self.assertRaisesRegex(ValueError,'differs'):verify_native_assets(pub,specimen)

    def test_cache_probe_missing_tools_does_not_claim_ready_or_build(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            got=probe(PROFILE,root/'sdk',root/'gradle',root/'mods')
            self.assertEqual(len(got['missing']),9)
            self.assertFalse(got['cacheMatches'])
            self.assertFalse(got['buildExecuted'])
            self.assertFalse(got['publicationReady'])

    def test_probe_checks_all_exact_pins_and_archive_digest_not_just_names(self):
        raw=b'synthetic distribution for validation fixture'
        pinned={**PROFILE,'gradleDistributionSha256':hashlib.sha256(raw).hexdigest()}
        with tempfile.TemporaryDirectory() as td,patch('check_android_offline.java_major',return_value=21):
            t=Path(td);sdk=t/'sdk';g=t/'gradle';mods=t/'mods'
            def put(p,raw=b'mock'):
                p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw);return p
            put(sdk/'platforms/android-36/android.jar')
            for name in ('aapt2','d8','zipalign'):put(sdk/'build-tools/36.0.0'/name)
            distro=g/'wrapper/dists/gradle-8.14.3-bin/mock'
            put(distro/'gradle-8.14.3/bin/gradle')
            stamp=put(distro/'gradle-8.14.3-bin.zip',raw)
            put(g/'caches/modules-2/files-2.1/com.android.tools.build/gradle/8.13.0/mock/gradle-8.13.0.jar')
            for item in ('core','android','cli'):put(mods/'@capacitor'/item/'package.json',b'{"version":"8.7.1"}')
            good=probe(pinned,sdk,g,mods)
            self.assertTrue(good['cacheMatches'])
            self.assertFalse(good['buildExecuted'])
            stamp.write_bytes(b'wrong bytes with same name')
            bad=probe(pinned,sdk,g,mods)
            self.assertEqual(bad['missing'],['gradleDistributionShaVerified'])


if __name__=='__main__':unittest.main()
