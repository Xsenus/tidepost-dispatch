"""Build a separate local Yandex-hosting candidate. Never downloads or submits it."""
import argparse
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import tempfile
from pack_web import ROOT, output_name, pack, write_new

ASSET=re.compile(r'^assets/[A-Za-z0-9_-]+\.(?:js|css|mp3)$')
EXCLUDE=(b'tidepostPortalFixture',b'__YA_MOCK',b'sdk.games.s3.yandex.net')
MAX_BYTES=8_000_000  # deliberately conservative *project* budget, not a portal limit


class Entrypoint(HTMLParser):
    def __init__(self, members):
        super().__init__(convert_charrefs=True)
        self.members=members
        self.sdk=0;self.app=0;self.ru=0;self.body=False

    def handle_starttag(self,tag,attrs):
        pairs=dict(attrs)
        if len(pairs)!=len(attrs) or any(key.startswith('on') for key in pairs):
            raise ValueError('Duplicate attributes or inline event handler')
        if tag=='body': self.body=True
        if tag=='html' and pairs.get('lang')=='ru': self.ru+=1
        if tag=='script':
            src=pairs.get('src')
            if src=='/sdk.js':
                if self.body or pairs.get('id')!='yandex-platform-sdk' or 'async' not in pairs or 'type' in pairs:
                    raise ValueError('Archive must use the single official host SDK script in head')
                self.sdk+=1
            elif src and src.startswith('./') and src[2:] in self.members and src.endswith('.js') and pairs.get('type')=='module':
                self.app+=1
            else:
                raise ValueError('Unexpected script')
        for key in ('src','href','action'):
            if key not in pairs: continue
            val=pairs[key] or ''
            if tag=='script' and key=='src' and val=='/sdk.js':continue
            if tag=='a' and key=='href' and re.fullmatch(r'#[a-z-]+',val):continue
            if (tag=='script' and key=='src' or tag=='link' and key=='href') and val.startswith('./') and val[2:] in self.members:continue
            raise ValueError('Unexpected static URL')


def inventory(site):
    rows=[]; seen=set(); total=0; html=None
    for file in sorted(site.rglob('*')):
        name=file.relative_to(site).as_posix()
        if file.is_symlink():raise ValueError('Linked site member')
        if file.is_dir():
            if name!='assets':raise ValueError('Unexpected directory')
            continue
        if not file.is_file() or name!='index.html' and not ASSET.fullmatch(name):raise ValueError('Unexpected archive member')
        if name.casefold() in seen:raise ValueError('Duplicate member')
        seen.add(name.casefold())
        total+=file.stat().st_size
        if total>MAX_BYTES:raise ValueError('Project size budget exceeded')
        data=file.read_bytes()
        if any(marker in data for marker in EXCLUDE):raise ValueError('Test mock or absolute SDK URL in archive')
        if name=='index.html':html=data.decode('utf-8')
        rows.append(dict(path=name,bytes=len(data),sha256=hashlib.sha256(data).hexdigest()))
    if not html:raise ValueError('Missing root index.html')
    entry=Entrypoint({r['path'] for r in rows})
    entry.feed(html);entry.close()
    if (entry.sdk,entry.app,entry.ru)!=(1,1,1):raise ValueError('Missing or duplicated portal entry, SDK or RU locale')
    return rows


def clean_head():
    def git(*line):return subprocess.check_output(['git',*line],cwd=ROOT).decode('utf-8').strip()
    sha=git('rev-parse','HEAD')
    if git('status','--porcelain','--untracked-files=all'):
        raise ValueError('Yandex packaging requires a clean checkout')
    return sha


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',required=True,type=Path)
    output=output_name(p.parse_args().output)
    if output.is_relative_to(ROOT) or output.suffix.lower()!='.zip':
        p.error('Choose a new .zip outside the checkout')
    if output.exists() or output.is_symlink():raise FileExistsError('Output already exists')
    head=clean_head()
    receipt=json.loads(subprocess.check_output(['node','scripts/build-release.mjs','--verify-output'],cwd=ROOT))
    if receipt['commit']!=head or receipt['levels']!=1000:
        raise ValueError('Build and verify the standalone candidate for this exact 1000-level source first')
    with tempfile.TemporaryDirectory(prefix='tidepost-yandex-') as stage:
        subprocess.run(['node','scripts/build-yandex-archive.mjs',stage],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
        site=Path(stage)/'site'
        rows=inventory(site)
        raw=pack(site,rows)
        if clean_head()!=head:raise ValueError('Source moved during packaging')
    write_new(output,raw)
    print(json.dumps({'kind':'local-yandex-archive-candidate','sdkPath':'/sdk.js',
        'source':head,'levels':receipt['levels'],'supportedLocales':['ru'],
        'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw),'files':rows},sort_keys=True))

if __name__=='__main__':main()
