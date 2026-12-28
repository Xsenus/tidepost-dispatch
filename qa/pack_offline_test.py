"""Guard against partial and unsafe embedding of a changed bundle."""
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from pack_offline import embed

SAMPLE = {
    "index.html": (b'<script type="module" crossorigin src="./assets/game.js"></script>'
                   b'<link rel="stylesheet" crossorigin href="./assets/style.css">'),
    "assets/game.js": b'const music=new URL("song.mp3",import.meta.url).href;',
    "assets/style.css": b'body{color:teal}',
    "assets/song.mp3": b'ID3',
}


class OfflineExport(unittest.TestCase):
    def test_four_assets_are_self_contained(self):
        html = embed(SAMPLE)
        self.assertIn(b'<style>body{color:teal}</style>', html)
        self.assertIn(b'const music="data:audio/mpeg;base64,SUQz";', html)
        self.assertNotIn(b'./assets/', html)

    def test_does_not_silently_lose_or_break_assets(self):
        for changes in [
            {'assets/chunk.js': b'extra'},
            {'assets/game.js': SAMPLE['assets/game.js'] + b'"</ScRiPt>"'},
            {'assets/style.css': b'</STYLE>'},
            {'assets/game.js': b'const music="song.mp3"'},
            {'assets/game.js': SAMPLE['assets/game.js'] + b'const other=import.meta.url;'},
            {'index.html': b'<script src="game.js"></script>'},
        ]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                embed({**SAMPLE, **changes})


if __name__ == '__main__':
    unittest.main()
