"""Inspect a test-only native candidate's inputs without building, signing or connecting a device."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET
from stage_rustore import ROOT, config_gate, verify_webdir

DESIGN=ROOT/'qa/android-offline'
A='{http://schemas.android.com/apk/res/android}'
TOOLS='{http://schemas.android.com/tools}'


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def candidate_profile():
    value=read_json(DESIGN/'profile.json')
    if (value['kind']!='tidepost-test-only-native-candidate' or value['storeRelease'] is not False or
        value['unsignedRequired'] is not True or value['applicationId']!='invalid.packaging.tidepost.offlinecheck'):
        raise ValueError('Not the authorized test-only profile')
    return value


def java_major(path):
    if not path:return None
    try:
        run=subprocess.run([str(path),'-version'],capture_output=True,text=True,check=True,timeout=8)
    except (OSError,subprocess.SubprocessError):
        return None
    match=re.search(r'(?:java version|openjdk version|javac)\s+"?([0-9]+)',run.stdout+run.stderr)
    return int(match.group(1)) if match else None


def probe(profile,sdk,gradle_home,packages,*,java=None,javac=None):
    """Report cache evidence only. A cache match is not a successful build."""
    def cap(name):
        try:return read_json(packages/'@capacitor'/name/'package.json')['version']==profile['capacitor']
        except (OSError,ValueError,KeyError,TypeError):return False
    def binary(directory,name):
        return any((directory/(name+suffix)).is_file() for suffix in ('','.exe','.bat'))
    def nonempty(path):return path.is_file() and path.stat().st_size>0
    java_v=java_major(java);javac_v=java_major(javac)
    pkg=sdk/'build-tools'/profile['buildTools']
    distro=gradle_home/'wrapper/dists'/f"gradle-{profile['gradle']}-bin"
    agp=gradle_home/'caches/modules-2/files-2.1/com.android.tools.build/gradle'/profile['androidGradlePlugin']
    def verified_zip(path):
        if not nonempty(path) or path.stat().st_size>250_000_000:return False
        dig=hashlib.sha256()
        with path.open('rb') as stream:
            for piece in iter(lambda:stream.read(1_048_576),b''):dig.update(piece)
        return dig.hexdigest()==profile['gradleDistributionSha256']
    flags={
        'jdkMatched':java_v==profile['jdk'] and javac_v==profile['jdk'],
        'androidPlatformInstalled':nonempty(sdk/'platforms'/f"android-{profile['compileSdk']}"/'android.jar'),
        'buildToolsInstalled':all(binary(pkg,name) for name in ('aapt2','d8','zipalign')),
        'gradleDistributionExtracted':any(binary(p/'bin','gradle') for p in distro.glob(f"*/gradle-{profile['gradle']}")),
        'gradleDistributionShaVerified':any(verified_zip(p) for p in distro.glob(f"*/gradle-{profile['gradle']}-bin.zip")),
        'androidGradlePluginArtifactCached':any(nonempty(p) for p in agp.glob("*/gradle-*.jar")),
        'capacitorCorePinPresent':cap('core'),
        'capacitorAndroidPinPresent':cap('android'),
        'capacitorCliPinPresent':cap('cli'),
    }
    return {'kind':'offline-native-toolchain-inventory-not-build','profile':profile['kind'],'checks':flags,
            'missing':[name for name,result in flags.items() if not result],
            'javaMajor':java_v,'javacMajor':javac_v,'cacheMatches':all(flags.values()),
            'buildExecuted':False,'publicationReady':False}


def verify_config(path,profile):
    cfg=read_json(path)
    config_gate(cfg)
    if cfg['appId']!=profile['applicationId']:
        raise ValueError('Capacitor appId is not the reserved test ID')
    return cfg


def manifest_attrs(element, label, *, android=(), plain=()):
    # ElementTree expands namespace URIs. Arbitrary aliases for Android are OK;
    # lookalikes in the empty/another namespace are not Android attributes.
    expected={*(A+name for name in android),*plain}
    if set(element.attrib)!=expected:
        raise ValueError(f"Unexpected or missing {label} attributes for the synthetic manifest profile")


def verify_manifest(path,profile):
    if path.stat().st_size>1_048_576:raise ValueError('Unexpected manifest payload')
    raw=path.read_bytes()
    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():raise ValueError('Unexpected manifest payload')
    root=ET.fromstring(raw)
    if any(key.startswith(TOOLS) for node in root.iter() for key in node.attrib):
        raise ValueError('Source overlay still has tools: markers; supply effective merged XML')
    if any((node.text or '').strip() or (node.tail or '').strip() for node in root.iter()):
        raise ValueError('Unexpected manifest text')
    if root.tag!='manifest':raise ValueError('Expected an unnamespaced manifest root')
    manifest_attrs(root,'manifest',android=('versionCode',),plain=('package',))
    if (root.get('package')!=profile['applicationId'] or
        root.get(A+'versionCode')!=str(profile['versionCode'])):
        raise ValueError('Merged manifest identity or version is not the exact test profile')
    if any(node.tag not in ('uses-sdk','application') for node in root):
        raise ValueError('Offline test candidate has a permission, feature, query or unexpected top-level tag')
    sdks=root.findall('uses-sdk');apps=root.findall('application')
    if len(sdks)!=1 or len(sdks[0]):raise ValueError('Expected one leaf uses-sdk')
    sdk=sdks[0]
    manifest_attrs(sdk,'uses-sdk',android=('minSdkVersion','targetSdkVersion'))
    if (sdk.get(A+'minSdkVersion')!=str(profile['minSdk']) or
        sdk.get(A+'targetSdkVersion')!=str(profile['targetSdk'])):
        raise ValueError('Merged manifest SDK range mismatch')
    if len(apps)!=1:raise ValueError('Expected one application')
    app=apps[0]
    flags=('allowBackup','usesCleartextTraffic','debuggable')
    # No custom Application class or component-wide permissions. Unknown metadata
    # requires explicit review of its value and semantics; this is not a Gradle schema.
    manifest_attrs(app,'application',android=flags)
    if any(app.get(A+key)!='false' for key in flags):
        raise ValueError('Offline test flags or network defaults differ')
    if len(app)!=1 or app[0].tag!='activity':raise ValueError('Exactly one explicit launcher, no receivers/services/providers')
    act=app[0]
    manifest_attrs(act,'activity',android=('name','exported'))
    name=act.get(A+'name','')
    if name.startswith('.'):name=profile['applicationId']+name
    if (name!=profile['activity'] or act.get(A+'exported')!='true' or
        len(act)!=1 or act[0].tag!='intent-filter'):
        raise ValueError('Unexpected launcher')
    intent=act[0]
    manifest_attrs(intent,'intent filter')
    elements=list(intent)
    if (len(elements)!=2 or {el.tag:el.get(A+'name') for el in elements}!={
        'action':'android.intent.action.MAIN','category':'android.intent.category.LAUNCHER'}):
        raise ValueError('Launcher must not expose deeplinks or other intents')
    for element in elements:
        if len(element):raise ValueError('Nested intent leaf data')
        manifest_attrs(element,element.tag,android=('name',))
    return True


def verify_native_assets(public, contents):
    if public.is_symlink() or not public.is_dir():raise ValueError('Expected a real assets/public directory')
    found={}
    for file in public.rglob('*'):
        if file.is_symlink() or not file.resolve(strict=True).is_relative_to(public.resolve(strict=True)):
            raise ValueError('Symlink or redirected path in native public assets')
        name=file.relative_to(public).as_posix()
        if file.is_dir():
            if name!='assets':raise ValueError('Unexpected public asset directory')
            continue
        if not file.is_file() or name not in contents:raise ValueError('Unreviewed public asset; including auto-generated bridge files')
        source=contents[name]
        if file.stat().st_size!=len(source) or file.read_bytes()!=source:
            raise ValueError('Native public asset differs from trusted web payload')
        found[name]=file
    if set(found)!=set(contents):raise ValueError('Missing files in native public assets')
    return sorted(found)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest='command',required=True)
    pr=sub.add_parser('probe',help='Read installation/cache evidence without repairing or building')
    sdk=os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
    default_sdk=(Path(os.environ['LOCALAPPDATA'])/'Android/Sdk') if 'LOCALAPPDATA' in os.environ else Path.home()/'Android/Sdk'
    pr.add_argument('--sdk',type=Path,default=Path(sdk) if sdk else default_sdk)
    pr.add_argument('--gradle-cache',type=Path,default=Path(os.environ.get('GRADLE_USER_HOME',str(Path.home()/'.gradle'))))
    pr.add_argument('--node-modules',type=Path,default=ROOT/'node_modules')
    v=sub.add_parser('verify-inputs',help='Verify future merged XML, config and actual copied assets without building')
    for field in ('manifest','capacitor-config','web-zip','public-dir'):v.add_argument('--'+field,type=Path,required=True)
    v.add_argument('--expected-source',required=True);v.add_argument('--expected-site-sha',required=True)
    args=p.parse_args();profile=candidate_profile()
    if args.command=='probe':
        result=probe(profile,args.sdk,args.gradle_cache,args.node_modules,java=shutil.which('java'),javac=shutil.which('javac'))
        print(json.dumps(result,sort_keys=True))
        return 0 if result['cacheMatches'] else 2
    verify_config(args.capacitor_config,profile);verify_manifest(args.manifest,profile)
    www,evidence=verify_webdir(args.web_zip,expected_source=args.expected_source,expected_site=args.expected_site_sha,
                               catalog=(ROOT/'qa/catalog.json').read_bytes())
    files=verify_native_assets(args.public_dir,www)
    print(json.dumps({'kind':'test-only-native-inputs-not-apk','appId':profile['applicationId'],
          'permissions':[],'localOnly':True,'webSource':evidence['source'],'checkedFiles':files,
          'apkCreated':False,'publicationReady':False},sort_keys=True))
    return 0

if __name__=='__main__':raise SystemExit(main())
