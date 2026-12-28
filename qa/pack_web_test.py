"""Tests for the unsigned release archiver; no external services or SDK."""
import hashlib, io, os, subprocess, sys, tempfile, unittest, zipfile
from unittest.mock import patch
from contextlib import redirect_stderr
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from pack_web import pack, write_new, portable, output_name

def row(name,data):
    return {'path':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}

class WebPackTests(unittest.TestCase):
    def test_metadata_and_order_do_not_change_bytes(self):
        with tempfile.TemporaryDirectory() as td:
            base=Path(td)
            for n,v in [('index.html',b'html'),('game.js',b'js')]: (base/n).write_bytes(v)
            rows=[row('index.html',b'html'),row('game.js',b'js')]
            data=pack(base,rows);self.assertEqual(data,pack(base,list(reversed(rows))))
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                self.assertEqual(z.namelist(),['game.js','index.html'])
                self.assertEqual(z.read('index.html'),b'html')
                self.assertIsNone(z.testzip())
    def test_rejects_path_escape_and_empty_parts(self):
        for member in ('/a','../a','A:/b','a\\b','a//b','./x','a/..','a.','NUL','com9.exe','a|b','a\x01b'):
            with self.subTest(member=member), self.assertRaises(ValueError): portable(member)
    def test_rejects_hash_mismatch(self):
        with tempfile.TemporaryDirectory() as td:
            base=Path(td); (base/'index.html').write_bytes(b'evil')
            with self.assertRaisesRegex(ValueError,'differs'): pack(base,[row('index.html',b'good')])
    def test_rejects_case_collision(self):
        with tempfile.TemporaryDirectory() as td:
            base=Path(td); (base/'index.html').write_bytes(b'a')
            with self.assertRaisesRegex(ValueError,'Duplicate'):
                pack(base,[row('index.html',b'a'),row('INDEX.HTML',b'a')])
    def test_requires_index(self):
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaisesRegex(ValueError,'index'): pack(Path(td),[])
    def test_never_replaces_destination(self):
        with tempfile.TemporaryDirectory() as td:
            output=Path(td)/'site.zip';write_new(output,b'original')
            with self.assertRaises(FileExistsError): write_new(output,b'changed')
            self.assertEqual(output.read_bytes(),b'original')

    def test_disk_error_does_not_publish_or_poison_retry(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td); output=directory/'site.zip'
            with patch('os.fsync',side_effect=OSError('disk unavailable')), self.assertRaises(OSError):
                write_new(output,b'full artifact')
            self.assertEqual(list(directory.iterdir()),[])
            write_new(output,b'full artifact')
            self.assertEqual(output.read_bytes(),b'full artifact')

    def test_readback_mismatch_is_not_published(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td);output=directory/'site.zip'
            with patch.object(Path,'read_bytes',return_value=b'corrupt'), self.assertRaises(OSError):
                write_new(output,b'expected')
            self.assertEqual(list(directory.iterdir()),[])

    def test_racing_writer_keeps_its_own_complete_file(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td);output=directory/'site.zip'
            link=os.link
            def competing_link(staged,dest):
                self.assertEqual(Path(staged).read_bytes(),b'complete ours')
                self.assertFalse(output.exists())
                output.write_bytes(b'complete theirs')
                return link(staged,dest)
            with patch('os.link',side_effect=competing_link), self.assertRaises(FileExistsError):
                write_new(output,b'complete ours')
            self.assertEqual(output.read_bytes(),b'complete theirs')
            self.assertEqual(list(directory.iterdir()),[output])

    def test_process_death_during_staging_allows_immediate_retry(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td);output=directory/'site.zip'
            script="import os,sys;from pathlib import Path;from pack_web import write_new;os.fsync=lambda fd:os._exit(42);write_new(Path(sys.argv[1]),b'interrupted')"
            child=subprocess.run([sys.executable,'-c',script,str(output)],cwd=Path(__file__).resolve().parents[1]/'scripts')
            self.assertEqual(child.returncode,42)
            self.assertFalse(output.exists())
            original_temps={p:p.read_bytes() for p in directory.iterdir()}
            write_new(output,b'verified retry')
            self.assertEqual(output.read_bytes(),b'verified retry')
            self.assertEqual(original_temps,{p:p.read_bytes() for p in directory.iterdir() if p!=output})

    def test_dangling_destination_is_not_followed(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td); target=directory/'other.zip'; link=directory/'site.zip'
            try: link.symlink_to(target)
            except (OSError,NotImplementedError) as err: self.skipTest(str(err))
            actual=output_name(link)
            self.assertEqual(actual,link)
            with self.assertRaises(FileExistsError): write_new(actual,b'ours')
            self.assertTrue(link.is_symlink())
            self.assertFalse(target.exists())
            self.assertEqual(list(directory.iterdir()),[link])

    def test_cleanup_denied_after_publish_keeps_success_and_valid_final(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td);out=directory/'site.zip'; notices=io.StringIO()
            with redirect_stderr(notices), patch.object(Path,'unlink',side_effect=PermissionError('locked')):
                write_new(out,b'verified and published')
            self.assertEqual(out.read_bytes(),b'verified and published')
            self.assertIn('already published',notices.getvalue())
            self.assertEqual(len(list(directory.glob('*.tmp'))),1)

    def test_cleanup_denied_before_publish_preserves_primary_failure(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td);out=directory/'site.zip'; notices=io.StringIO()
            primary=OSError('primary flush fault')
            with redirect_stderr(notices), patch('os.fsync',side_effect=primary), patch.object(Path,'unlink',side_effect=PermissionError('cleanup fault')):
                with self.assertRaises(OSError) as raised: write_new(out,b'unpublished')
            self.assertIs(raised.exception,primary)
            self.assertFalse(out.exists())
            self.assertIn('not published',notices.getvalue())
            self.assertEqual(len(list(directory.glob('*.tmp'))),1)

    def test_filesystem_without_links_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            directory=Path(td);output=directory/'site.zip'
            with patch('os.link',side_effect=OSError('unavailable')), self.assertRaises(OSError):
                write_new(output,b'complete')
            self.assertEqual(list(directory.iterdir()),[])

if __name__=='__main__': unittest.main()
