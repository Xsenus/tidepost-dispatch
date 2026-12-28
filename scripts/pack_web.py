"""Build an unsigned local standalone ZIP from release-dist's verified bytes. Python 3.9+."""
import argparse
import hashlib
import io
import json
import os
import tempfile
import sys
from pathlib import Path, PurePosixPath
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]

def portable(name):
    if not isinstance(name, str) or not name or '\\' in name or ':' in name:
        raise ValueError('Invalid ZIP member')
    parts=name.split('/')
    reserved={'CON','PRN','AUX','NUL',*(f'COM{i}' for i in range(1,10)),*(f'LPT{i}' for i in range(1,10))}
    if any(not p or p in ('.','..') or p.split('.')[0].upper() in reserved or p.endswith((' ','.')) or
           any(ord(c)<32 or ord(c)==127 or c in '<>"|?*' for c in p) for p in parts):
        raise ValueError('Non-portable ZIP member')
    return PurePosixPath(name)

def verified_members(site, rows):
    """Verify and freeze every member against the release receipt before export."""
    checked = []
    seen = set()
    for item in rows:
        rel=portable(item['path'])
        key=str(rel).casefold()
        if key in seen: raise ValueError('Duplicate ZIP member')
        seen.add(key)
        file=site.joinpath(*rel.parts)
        if file.is_symlink() or not file.resolve(strict=True).is_relative_to(site.resolve(strict=True)):
            raise ValueError('ZIP member is not in the verified site')
        raw=file.read_bytes()
        if len(raw)!=item['bytes'] or hashlib.sha256(raw).hexdigest()!=item['sha256']:
            raise ValueError('ZIP member differs from the release receipt')
        checked.append((str(rel),raw))
    if not any(n=='index.html' and data for n,data in checked): raise ValueError('Missing root index.html')
    return checked

def pack(site, rows):
    """Emit a deterministic, metadata-free ZIP."""
    checked = verified_members(site, rows)
    buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w',compression=zipfile.ZIP_DEFLATED, compresslevel=9) as blob:
        for name,data in sorted(checked):
            entry=zipfile.ZipInfo(name,(1980,1,1,0,0,0))
            entry.create_system=3;entry.external_attr=0o100644<<16
            blob.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return buffer.getvalue()

def write_new(path,raw):
    # No final path exists on our behalf until a closed, flushed, validated inode
    # is linked there exclusively. Never fall back to a copying/overwriting rename.
    staged = identity = None
    published = False
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.'+path.name+'.',
                                         suffix='.tmp', delete=False) as out:
            staged=Path(out.name)
            identity=os.fstat(out.fileno())
            if out.write(raw)!=len(raw): raise OSError('Short ZIP staging write')
            out.flush()
            os.fsync(out.fileno())
        if not os.path.samestat(staged.lstat(),identity) or staged.read_bytes()!=raw:
            raise OSError('Staged ZIP readback differs')
        os.link(staged,path)
        published = True
    finally:
        # A forced process exit may leave an unpublished sibling; it cannot block a
        # future attempt. Do not remove a path which no longer identifies our file.
        if staged is not None and identity is not None:
            try:
                if os.path.samestat(staged.lstat(),identity): staged.unlink()
            except FileNotFoundError:
                pass
            except OSError:
                # The verified final name is already committed, or a primary
                # exception is propagating. Cleanup must not change that outcome.
                state = 'already published' if published else 'not published'
                try:
                    if sys.stderr is not None:
                        print(f'Warning: ZIP {state}; could not remove its temporary sibling.',file=sys.stderr)
                except (OSError,ValueError):
                    # A closed diagnostic sink must not corrupt the JSON receipt or primary error.
                    pass

def output_name(requested):
    # Resolve the directory for containment; do not follow the *final* name.
    # An existing or dangling destination symlink must lose the no-replace race.
    return requested.parent.resolve(strict=True)/requested.name

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',required=True,type=Path)
    output=output_name(parser.parse_args().output)
    if output.is_relative_to(ROOT) or output.suffix.lower()!='.zip':
        parser.error('Choose a new .zip path outside the checkout')
    if not output.parent.is_dir(): parser.error('Output directory must exist')
    # Single supported production verifier; no inferred checks, installer, secrets or portal calls.
    checked=subprocess.run(['node','scripts/build-release.mjs','--verify-output'],cwd=ROOT,
                           check=True,stdout=subprocess.PIPE)
    receipt=json.loads(checked.stdout)
    raw=pack(ROOT/'release-dist/candidate/site',receipt['files'])
    write_new(output,raw)
    print(json.dumps({'kind':'unsigned-standalone-zip','sha256':hashlib.sha256(raw).hexdigest(),
                      'bytes':len(raw),'files':len(receipt['files']),'source':receipt['commit'],
                      'siteSha256':receipt['siteSha256'],'levels':receipt['levels']}, sort_keys=True))

if __name__=='__main__': main()
