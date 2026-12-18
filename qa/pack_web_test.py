"""Tests for the unsigned release archiver; no external services or SDK."""
import hashlib, io, sys, tempfile, unittest, zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from pack_web import pack, write_new, portable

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

if __name__=='__main__': unittest.main()
