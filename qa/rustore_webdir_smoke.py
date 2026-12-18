"""Simulate the Capacitor local origin in isolated Chromium; this is not Android/WebView."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit
import zipfile
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, open_contract

ORIGIN='https://localhost'
SAVE='tidepost.dispatch.v2'

def hash256(value): return hashlib.sha256(value).hexdigest()

def check(path, channel):
    with zipfile.ZipFile(path) as z:
        evidence=json.loads(z.read('webdir-receipt.json'))
        assert evidence['kind']=='capacitor-offline-webdir-handoff-not-apk'
        contents={r['path']:z.read('www/'+r['path']) for r in evidence['files']}
        assert z.testzip() is None and z.namelist()==sorted(['webdir-receipt.json',*['www/'+name for name in contents]])
        assert all(hash256(contents[r['path']])==r['sha256'] for r in evidence['files'])
    catalog=(ROOT/'qa/catalog.json').read_bytes()
    assert hash256(catalog)==evidence['catalogSha256']
    rows=json.loads(catalog)['levels']
    assert len(rows)==1000
    summary=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(**({'channel':channel} if channel else {}))
        try:
            for row in (rows[0],rows[-1]):
                ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,
                                        service_workers='block',offline=True)
                try:
                    intercepted=[]; rejected=[]; errors=[]
                    def local_origin(route):
                        incoming=urlsplit(route.request.url)
                        asset=incoming.path[1:] or 'index.html'
                        if (incoming.scheme!='https' or incoming.netloc!='localhost' or incoming.query or
                            asset not in contents):
                            rejected.append(route.request.url);route.abort();return
                        mime='text/html' if asset=='index.html' else ('text/css' if asset.endswith('.css') else 'application/javascript')
                        route.fulfill(status=200,content_type=mime+'; charset=utf-8',body=contents[asset])
                        intercepted.append(asset)
                    ctx.route('**/*',local_origin)
                    page=ctx.new_page();page.on('pageerror',lambda err:errors.append(str(err)))
                    page.goto(ORIGIN+'/',wait_until='load')
                    expect(page.locator('#move-0')).to_be_visible()
                    assert page.evaluate('!navigator.onLine && isSecureContext && location.origin==="https://localhost"')
                    assert sorted(intercepted)==sorted(contents),intercepted
                    open_contract(page,row['id'])
                    for boat,orders in row['replay'].items():
                        page.locator('#boats button').filter(has_text=boat+' ·').tap()
                        for t,dest in enumerate(orders):
                            if dest:page.select_option(f'#move-{t}',dest)
                    for _ in range(row['deliveryTick']):page.locator('#step').tap()
                    expect(page.locator('#result')).to_have_class('win')
                    expect(page.locator('#levels option:checked')).to_contain_text('✓')
                    saved=page.evaluate('k=>localStorage.getItem(k)',SAVE)
                    assert saved and json.loads(saved)['version']==2
                    page.reload(wait_until='load')
                    expect(page.locator('#levels')).to_have_value(row['id'])
                    expect(page.locator('#levels option:checked')).to_contain_text('✓')
                    assert page.evaluate('k=>localStorage.getItem(k)',SAVE)==saved
                    original='unknown-native-data-sentinel'
                    page.evaluate('(x)=>localStorage.setItem(x[0],x[1])',[SAVE,original])
                    page.reload(wait_until='load')
                    expect(page.locator('#save-state')).to_contain_text('Временная сессия')
                    first=rows[0]['replay']['A'][0]
                    page.select_option('#move-0',first)
                    assert page.evaluate('k=>localStorage.getItem(k)',SAVE)==original
                    assert not rejected and not errors,(rejected,errors)
                    summary.append({'contract':row['id'],'width':390,'touch':True,'initialOffline':True,
                                    'origin':ORIGIN,'interceptedLocalResponses':len(intercepted),
                                    'filesServed':sorted(set(intercepted)),'externalRequests':len(rejected),
                                    'saveReloadByteIdentical':True,'unknownBytesUntouched':True,'result':'win'})
                finally:ctx.close()
            version=browser.version
        finally:browser.close()
    print(json.dumps({'scope':'simulated local Android origin, no native runtime','browser':version,
                      'source':evidence['source'],'cases':summary},sort_keys=True))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('zip',type=Path);p.add_argument('--channel')
    a=p.parse_args();check(a.zip,a.channel)
