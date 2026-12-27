"""Fail-closed inventory rules for the separate Yandex ZIP."""
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from pack_yandex import inventory, MAX_BYTES

GOOD='<!doctype html><html lang="ru"><head><script id="yandex-platform-sdk" async src="/sdk.js"></script><script type="module" src="./assets/game.js"></script></head><body><a href="#planner">Schedule</a></body></html>'

class ArchivePreflight(unittest.TestCase):
    def verify(self, html=GOOD, add=None):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td)
            (site/'assets').mkdir()
            (site/'assets/game.js').write_text('export{}',encoding='utf8')
            (site/'index.html').write_text(html,encoding='utf8')
            for name,raw in (add or {}).items():
                (site/name).parent.mkdir(parents=True,exist_ok=True)
                (site/name).write_bytes(raw)
            return inventory(site)
    def test_verified_hashed_root_and_module(self):
        rows=self.verify();self.assertEqual([r['path'] for r in rows],['assets/game.js','index.html'])
        self.assertTrue(all(r['bytes'] and len(r['sha256'])==64 for r in rows))
    def test_local_music_in_the_archive(self):
        name='assets/harbor-test.mp3'
        rows=self.verify(add={name:b'ID3'})
        self.assertIn(name,[r['path'] for r in rows])
        for bad in ('harbor.mp3','assets/nested/harbor.mp3','assets/harbor.mp3.map'):
            with self.subTest(name=bad),self.assertRaises(ValueError):self.verify(add={bad:b'ID3'})
    def test_cdn_path_is_not_the_archive_loader(self):
        with self.assertRaises(ValueError): self.verify(GOOD.replace('/sdk.js','https://sdk.games.s3.yandex.net/sdk.js'))
    def test_game_mount_must_be_relative(self):
        with self.assertRaises(ValueError): self.verify(GOOD.replace('./assets/game.js','/assets/game.js'))
    def test_blocks_fixtures_secrets_and_debug_files_by_allowlist(self):
        for name in ('fixture.js','.env','assets/main.js.map','assets/secret.json'):
            with self.subTest(name=name),self.assertRaises(ValueError):self.verify(add={name:b'content'})
    def test_does_not_pass_mock_sdk_in_asset(self):
        with self.assertRaises(ValueError):self.verify(add={'assets/mock.js':b'var __YA_MOCK={}'})
    def test_missing_or_duplicate_provider_is_not_a_release(self):
        sdk='<script id="yandex-platform-sdk" async src="/sdk.js"></script>'
        for replacement in ('',sdk+sdk,sdk.replace(' async','')):
            with self.subTest(replacement=replacement),self.assertRaises(ValueError):self.verify(GOOD.replace(sdk,replacement))
    def test_incoming_sdk_is_not_in_archive_file_list(self):
        with self.assertRaises(ValueError):self.verify(add={'sdk.js':b'unverified provider'})
    def test_language_claim_and_size_budget_are_checked(self):
        with self.assertRaises(ValueError):self.verify(GOOD.replace('lang="ru"','lang="en"'))
        with self.assertRaises(ValueError):self.verify(add={'assets/too-big.js':b'x'*(MAX_BYTES+1)})

if __name__=='__main__':unittest.main()
