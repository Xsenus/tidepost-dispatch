"""Prepare a verified offline www payload for a future Android project; not an APK/AAB."""
import argparse
import hashlib
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import re
import subprocess
import zipfile
from pack_web import ROOT, output_name, write_new

ASSET=re.compile(r'assets/[A-Za-z0-9_-]+\.(?:js|css)')
APP_ID=re.compile(r'(?:[A-Za-z][A-Za-z0-9_]*\.)+[A-Za-z][A-Za-z0-9_]*')
# Restrict *this profile* until a later release checks new browser capabilities.
BAD=(b'/sdk.js',b'tidepostPortalFixture',b'YaGames.init',b'serviceWorker.register',b'javascript:')
MAX_BYTES=8_000_000

def digest(data):
    return hashlib.sha256(data).hexdigest()


def config_gate(config):
    if not isinstance(config,dict) or set(config)-{'appId','appName','webDir','server','android','loggingBehavior'}:
        raise ValueError('Unknown native profile fields; review explicitly before extending')
    if config.get('webDir')!='www':raise ValueError('Offline profile must use packaged www')
    identity=config.get('appId')
    if not isinstance(identity,str) or not APP_ID.fullmatch(identity):raise ValueError('Define the approved Android appId first')
    if not isinstance(config.get('appName'),str) or not config['appName'].strip():raise ValueError('App name required')
    server=config.get('server',{})
    if not isinstance(server,dict) or set(server)-{'hostname','androidScheme','cleartext','allowNavigation'}:
        raise ValueError('Host URLs, live reload and unreviewed server options are forbidden')
    if server.get('hostname','localhost')!='localhost' or server.get('androidScheme','https')!='https':
        raise ValueError('Keep the local HTTPS origin stable for saves')
    if server.get('cleartext',False) is not False or server.get('allowNavigation',[])!=[]:
        raise ValueError('Do not add external origins or cleartext')
    android=config.get('android',{})
    if not isinstance(android,dict) or set(android)-{'allowMixedContent','webContentsDebuggingEnabled','loggingBehavior'}:
        raise ValueError('Unreviewed Android options')
    if any(android.get(k,False) is not False for k in ('allowMixedContent','webContentsDebuggingEnabled')):
        raise ValueError('Mixed content or debug switch is not permitted')
    if any(container.get('loggingBehavior','none')!='none' for container in (config,android)):
        raise ValueError('Release bridge logging must be disabled')
    return True


class OfflineEntry(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs=set();self.modules=0

    def handle_starttag(self,tag,attrs):
        val=dict(attrs)
        if (len(attrs)!=len(val) or any(k.startswith('on') for k in val)
            or tag in {'iframe','frame','base','object','embed','form'} or
            tag=='meta' and 'http-equiv' in val):
            raise ValueError('Unexpected HTML capability in offline entry')
        if tag=='script':
            self.modules+=1
            if val.get('type')!='module' or not val.get('src'):
                raise ValueError('Expected external local ES module')
        for key in ('src','href','action','srcset','poster','data'):
            if key not in val:continue
            name=val[key] or ''
            if tag=='a' and key=='href' and re.fullmatch(r'#[a-z-]+',name):continue
            if ((tag=='script' and key=='src' and name.endswith('.js')) or
                (tag=='link' and key=='href' and val.get('rel')=='stylesheet' and name.endswith('.css'))) and (
                    name.startswith('./') and ASSET.fullmatch(name[2:])):
                self.refs.add(name[2:]);continue
            raise ValueError('Offline entry has non-local, missing or unreviewed resources')


def payload(site,receipt):
    if (receipt.get('schema')!=1 or receipt.get('kind')!='local-release-candidate'
        or receipt.get('levels')!=1000 or not re.fullmatch(r'[a-f0-9]{40}',receipt.get('commit',''))
        or not re.fullmatch(r'[a-f0-9]{64}',receipt.get('catalogSha256',''))
        or not re.fullmatch(r'[a-f0-9]{64}',receipt.get('siteSha256',''))):
        raise ValueError('Standalone receipt does not describe a verified 1000-level candidate')
    rows=receipt['files']
    encoded=json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode('utf-8')
    if not isinstance(rows,list) or digest(encoded)!=receipt['siteSha256']:raise ValueError('Site inventory digest mismatch')
    data={}; total=0
    for row in rows:
        name=row['path']
        if name in data or name!='index.html' and not ASSET.fullmatch(name):
            raise ValueError('Unsupported/duplicate web member')
        file=site/name
        if file.is_symlink() or not file.is_file() or file.resolve().parent not in (site.resolve(),site.resolve()/'assets'):
            raise ValueError('Untrusted web entry')
        total+=file.stat().st_size
        if total>MAX_BYTES:raise ValueError('Offline web payload exceeds local budget')
        content=file.read_bytes()
        if len(content)!=row['bytes'] or digest(content)!=row['sha256']:
            raise ValueError('Source differs from the standalone receipt')
        if any(marker in content for marker in BAD):
            raise ValueError('Portal, mock or an unreviewed network registration in standalone bytes')
        data[name]=content
    actual={path.relative_to(site).as_posix() for path in site.rglob('*') if path.is_file() or path.is_symlink()}
    if set(data)!=actual or 'index.html' not in data:raise ValueError('Unexpected file set')
    html=OfflineEntry()
    html.feed(data['index.html'].decode('utf-8'));html.close()
    if html.modules!=1 or not html.refs or html.refs!=actual-{'index.html'}:
        raise ValueError('Missing, orphaned or unlisted local asset')
    evidence={'schema':1,'kind':'capacitor-offline-webdir-handoff-not-apk','source':receipt['commit'],
              'webDir':'www','originModel':'https://localhost','levels':1000,
              'catalogSha256':receipt['catalogSha256'],'standaloneSiteSha256':receipt['siteSha256'],
              'requiresNativeAcceptance':True,'files':receipt['files']}
    return data,evidence


def staged_zip(data,evidence):
    members={f'www/{name}':value for name,value in data.items()}
    members['webdir-receipt.json']=json.dumps(evidence,sort_keys=True,indent=2).encode()+b'\n'
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for name,content in sorted(members.items()):
            info=zipfile.ZipInfo(name,(1980,1,1,0,0,0));info.create_system=3;info.external_attr=0o100644<<16
            z.writestr(info,content,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return buf.getvalue()


def verify_webdir(path,*,expected_source,expected_site,catalog):
    # Hash binding to independently verified input, not proof of a signer or store approval.
    if not isinstance(expected_source,str) or not re.fullmatch(r'[a-f0-9]{40}',expected_source):
        raise ValueError('Canonical trusted source SHA required')
    if not isinstance(expected_site,str) or not re.fullmatch(r'[a-f0-9]{64}',expected_site):
        raise ValueError('Canonical trusted standalone site SHA required')
    if path.stat().st_size>MAX_BYTES+65536:raise ValueError('Compressed archive exceeds local budget')
    catalog_sha=digest(catalog)
    if len(json.loads(catalog)['levels'])!=1000:raise ValueError('Trusted catalog must contain 1000 levels')
    with zipfile.ZipFile(path) as archive:
        members=archive.infolist()
        names=[item.filename for item in members]
        meta='webdir-receipt.json'
        if len({name.casefold() for name in names})!=len(names) or meta not in names:
            raise ValueError('Duplicate archive member or missing receipt')
        if any(name!=meta and name!='www/index.html' and
               (not name.startswith('www/') or not ASSET.fullmatch(name[4:])) for name in names):
            raise ValueError('Unexpected ZIP member')
        if sum(m.file_size for m in members)>MAX_BYTES+32768 or archive.getinfo(meta).file_size>32768:
            raise ValueError('Uncompressed archive exceeds local budget')
        def unique_fields(pairs):
            result=dict(pairs)
            if len(result)!=len(pairs):raise ValueError('Duplicate receipt keys')
            return result
        received=json.loads(archive.read(meta),object_pairs_hook=unique_fields)
        keys={'schema','kind','source','webDir','originModel','levels','catalogSha256',
              'standaloneSiteSha256','requiresNativeAcceptance','files'}
        if not isinstance(received,dict) or set(received)!=keys:
            raise ValueError('Unexpected webdir receipt structure')
        if (type(received['schema']) is not int or received['schema']!=1
            or received['kind']!='capacitor-offline-webdir-handoff-not-apk'
            or received['webDir']!='www' or received['originModel']!='https://localhost'
            or received['requiresNativeAcceptance'] is not True
            or type(received['levels']) is not int or received['levels']!=1000):
            raise ValueError('Receipt disagrees with the offline Android profile')
        if (received['source'],received['standaloneSiteSha256'],received['catalogSha256'])!=(
                expected_source,expected_site,catalog_sha):
            raise ValueError('Receipt does not match trusted source, site or catalog')
        rows=received['files']; known={}
        if not isinstance(rows,list):raise ValueError('Invalid file inventory')
        for row in rows:
            if not isinstance(row,dict) or set(row)!={'path','bytes','sha256'}:
                raise ValueError('Invalid inventory row')
            name=row['path'];size=row['bytes'];sha=row['sha256']
            if not isinstance(name,str) or not(name=='index.html' or ASSET.fullmatch(name)) or name.casefold() in known:
                raise ValueError('Invalid or repeated inventory path')
            if type(size) is not int or size<1 or not isinstance(sha,str) or not re.fullmatch(r'[a-f0-9]{64}',sha):
                raise ValueError('Invalid inventory size or digest')
            known[name.casefold()]=name
        if 'index.html' not in known or set(names)!={meta,*('www/'+name for name in known.values())}:
            raise ValueError('Receipt and ZIP member sets differ')
        # Match the existing release verifier's compact JSON (ordered file array and field names).
        canonical=[{'path':r['path'],'bytes':r['bytes'],'sha256':r['sha256']} for r in rows]
        if canonical!=sorted(canonical,key=lambda row:row['path']):
            raise ValueError('Noncanonical inventory order')
        encoded=json.dumps(canonical,ensure_ascii=False,separators=(',',':')).encode('utf-8')
        if digest(encoded)!=expected_site:
            raise ValueError('Receipt inventory digest differs from trusted site')
        contents={}
        for row in canonical:
            name=row['path'];member=archive.getinfo('www/'+name)
            if member.file_size!=row['bytes']:raise ValueError('Archive member size mismatch')
            data=archive.read(member)
            if digest(data)!=row['sha256']:raise ValueError('Archive member digest mismatch')
            contents[name]=data
    return contents,received


def clean_head():
    def git(*line):return subprocess.check_output(['git',*line],cwd=ROOT).decode('utf-8').strip()
    head=git('rev-parse','HEAD')
    if git('status','--porcelain','--untracked-files=all'):
        raise ValueError('Use a clean checkout')
    return head


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output',required=True,type=Path)
    p.add_argument('--check-config',type=Path,help='Optional future locally prepared Capacitor JSON; never copied into the ZIP')
    args=p.parse_args()
    output=output_name(args.output)
    if output.is_relative_to(ROOT) or output.suffix.lower()!='.zip':p.error('Choose a new .zip outside the checkout')
    if args.check_config:config_gate(json.loads(args.check_config.read_text(encoding='utf-8')))
    head=clean_head()
    receipt=json.loads(subprocess.check_output(['node','scripts/build-release.mjs','--verify-output'],cwd=ROOT))
    if receipt['commit']!=head:raise ValueError('Build the standalone candidate on this exact SHA first')
    data,evidence=payload(ROOT/'release-dist/candidate/site',receipt)
    raw=staged_zip(data,evidence)
    if clean_head()!=head:raise ValueError('Source changed during staging')
    write_new(output,raw)
    print(json.dumps({**evidence,'bytes':len(raw),'sha256':digest(raw)},sort_keys=True))

if __name__=='__main__':main()
