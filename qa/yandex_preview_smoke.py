"""Run the real standalone build inside a strict nested iframe plus an isolated mocked portal."""
import re
import argparse
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import threading
import sys
from urllib.parse import urlsplit
from browser_smoke import install_game_clock
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
PAGE=b'<!doctype html><html lang="ru"><head><meta charset=utf-8></head><body><h1>Local synthetic portal fixture</h1><iframe title="Tidepost" width="800" height="650"></iframe><script type=module src="/fixture.js"></script></body></html>'

def cleanup(action):
    original=sys.exc_info()[1]
    try:
        action()
    except Exception as secondary:
        if original is None:raise
        if hasattr(original,'add_note'):
            original.add_note('Fixture cleanup also failed: '+type(secondary).__name__)


@contextmanager
def sandbox_resources(handler, channel):
    # All resources are owned here, even if startup or an assertion fails.
    with ThreadingHTTPServer(('127.0.0.1',0),handler) as server:
        worker=threading.Thread(name='tidepost-yandex-local',
                                target=server.serve_forever,args=(0.05,),daemon=True)
        worker.start()
        try:
            with sync_playwright() as playwright:
                browser=playwright.chromium.launch(**({'channel':channel} if channel else {}))
                try:
                    ctx=browser.new_context(viewport={'width':1024,'height':768},
                                            reduced_motion='reduce',service_workers='block')
                    try:
                        yield f'http://127.0.0.1:{server.server_port}',browser,ctx
                    finally:
                        cleanup(ctx.close)
                finally:
                    cleanup(browser.close)
        finally:
            cleanup(server.shutdown)
            worker.join()


def run(dist, *, channel):
    fixture=subprocess.check_output(['node','qa/build-yandex-preview-fixture.mjs'],cwd=ROOT)
    files={p.relative_to(dist).as_posix():p.read_bytes() for p in dist.rglob('*') if p.is_file()}
    assert set(n.split('/')[0] for n in files)=={'index.html','assets'}, 'standalone entry only'
    assert b'tidepostPortalFixture' not in b''.join(files.values())
    class Host(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_GET(self):
            uri=urlsplit(self.path).path
            if uri=='/sandbox': contents,mime=PAGE,'text/html'
            elif uri=='/fixture.js': contents,mime=fixture,'application/javascript'
            elif uri.startswith('/game/') and (name := uri[6:] or 'index.html') in files:
                contents=files[name]
                mime='text/html' if name=='index.html' else ('text/css' if name.endswith('.css') else 'application/javascript')
            else: self.send_error(404); return
            self.send_response(200);self.send_header('Content-Type',mime+'; charset=utf-8')
            self.send_header('X-Content-Type-Options','nosniff'); self.end_headers()
            self.wfile.write(contents)
    with sandbox_resources(Host,channel) as (base,browser,ctx):
        # Browser guard, even if a future code change accidentally tries a non-test network.
        blocked=[]
        def request_guard(route):
            if route.request.url.startswith(base+'/'): route.continue_()
            else: blocked.append(route.request.url);route.abort()
        ctx.route('**/*',request_guard)
        page=ctx.new_page(); errors=[]; responses=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('response',lambda r:responses.append((urlsplit(r.url).path,r.status)))
        install_game_clock(page)
        page.goto(base+'/sandbox',wait_until='networkidle')
        statuses=lambda:page.evaluate('window.tidepostPortalFixture.statuses')
        ev=lambda name:page.evaluate('e=>window.tidepostPortalFixture.emit(e)',name)
        frame=page.frame_locator('iframe')
        assert statuses()==['ready']
        page.evaluate('window.tidepostPortalFixture.markReady()')
        assert statuses()==['ready']
        ev('pause');ev('pause');ev('resume')
        assert statuses()==['ready'] # idle must not start
        frame.locator('#levels').select_option('TP-0003')
        frame.locator('#move-0').select_option('S')
        frame.locator('#move-2').select_option('D')
        frame.locator('#run').click()
        expect(frame.locator('#run')).to_have_text('Пауза')
        page.clock.run_for(440)
        expect(frame.locator('#clock')).to_contain_text('Такт 1')
        ev('pause');ev('pause')
        expect(frame.locator('#run')).to_have_text('Продолжить')
        page.clock.run_for(1200)
        expect(frame.locator('#clock')).to_contain_text('Такт 1')
        ev('resume');ev('resume')
        expect(frame.locator('#run')).to_have_text('Пауза')
        page.clock.run_for(920)
        expect(frame.locator('#result')).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
        expect(frame.locator('#levels option:checked')).to_contain_text('✓')
        assert statuses()==['ready','start','stop','start','stop'],statuses()
        ev('pause');ev('resume')  # winning screen is idle
        page.evaluate('window.tidepostPortalFixture.dispose()')
        assert page.evaluate('window.tidepostPortalFixture.listeners()')==0
        ev('pause');ev('resume')
        assert statuses()==['ready','start','stop','start','stop']
        assert not errors and not blocked and not page.evaluate('window.tidepostPortalFixture.errors')
        assert len(responses)>=5 and all(code==200 for _,code in responses),responses
        receipt={'scope':'mock SDK; actual nested standalone, no non-loopback traffic',
            'signals':statuses(),'requests':responses,'resumeAtTick':1,'contract':'TP-0003','result':'win',
            'listenerCountAfterDispose':0,'externalRequests':len(blocked),'browser':browser.version}
    print(json.dumps(receipt))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--channel')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    args=parser.parse_args();run(args.dist.resolve(),channel=args.channel)
