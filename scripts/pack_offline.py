"""Turn the verified standalone release into a single offline HTML with local music."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess

from pack_web import ROOT, output_name, verified_members, write_new


def embed(members):
    # Limit replacement to the actual layout emitted by Vite. A future
    # additional chunk or changed reference needs its own offline test.
    files = dict(members)
    if len(files) != 4 or 'index.html' not in files:
        raise ValueError("Unexpected standalone asset set")

    def asset(ext):
        matches = [path for path in files if re.fullmatch(r'assets/[\w-]+\.' + ext, path)]
        if len(matches) != 1:
            raise ValueError("Expected one " + ext + " asset")
        return matches[0]

    module, sheet, song = (asset(ext) for ext in ('js', 'css', 'mp3'))
    html = files['index.html'].decode()
    js, css = files[module].decode(), files[sheet].decode()
    link = f'<link rel="stylesheet" crossorigin href="./{sheet}">'
    script = f'<script type="module" crossorigin src="./{module}"></script>'
    track = f'new URL("{Path(song).name}",import.meta.url).href'
    if html.count(script) != 1 or html.count(link) != 1 or js.count(track) != 1:
        raise ValueError("Unexpected asset references")
    if "</script" in js.lower() or "</style" in css.lower():
        raise ValueError("Inline element closing tag in bundle")
    data = base64.b64encode(files[song]).decode('ascii')
    js = js.replace(track, '"data:audio/mpeg;base64,' + data + '"')
    html = html.replace(link, '<style>' + css + '</style>')
    html = html.replace(script, '<script type="module">' + js + '</script>')
    if './assets/' in html or 'import.meta.url' in html:
        raise ValueError("Unresolved asset references")
    return html.encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True, type=Path)
    output = output_name(parser.parse_args().output)
    if output.is_relative_to(ROOT) or output.suffix.lower() != '.html':
        parser.error("Choose a new .html path outside the checkout")
    receipt = json.loads(subprocess.check_output(
        ['node', 'scripts/build-release.mjs', '--verify-output'], cwd=ROOT))
    raw = embed(verified_members(ROOT / 'release-dist/candidate/site', receipt['files']))
    write_new(output, raw)
    print(json.dumps({'kind': 'offline-html', 'source': receipt['commit'],
                      'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest(),
                      'siteSha256': receipt['siteSha256'], 'levels': receipt['levels']}))


if __name__ == '__main__':
    main()
