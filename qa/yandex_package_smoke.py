"""Play a real Yandex archive locally; the only /sdk.js ever served is this synthetic fixture."""
import re
import argparse
from http.server import BaseHTTPRequestHandler
import json
from pathlib import Path
from urllib.parse import urlsplit
import zipfile
from browser_smoke import install_game_clock
from playwright.sync_api import expect
from yandex_preview_smoke import sandbox_resources

NORMAL=b"""
const listeners = new Map();
window.yaLocalProof={trace:[], emit:e=>listeners.get('game_api_'+e)?.(),listeners};
const log=(name)=>window.yaLocalProof.trace.push(name);
YaGames={init:async()=>{log('init');return {
 environment:{i18n:{get lang(){log('locale');return 'en';}}},
 on:(e,f)=>listeners.set(e,f), off:(e,f)=>{if(listeners.get(e)===f)listeners.delete(e);},
 features:{LoadingAPI:{ready(){
    if(document.documentElement.lang!=='ru'||!document.querySelector('#move-0')) throw Error('premature Ready');
    log('ready');
 }}, GameplayAPI:{start:()=>log('start'),stop:()=>log('stop')}},
}}};
"""
REJECT=b"window.YaGames={init:()=>Promise.reject(Error('synthetic SDK init failure'))}"
PENDING=b"window.YaGames={init:()=>new Promise(()=>{})}"
BAD_READY = b'''
const listeners=new Map();
const record={trace:[],listeners};window.yaLocalProof=record;
window.YaGames={init:()=>{record.trace.push('init');return Promise.resolve({
 features:{LoadingAPI: READY_IMPLEMENTATION},
 on(name,callback){
   listeners.set(name,callback);record.trace.push('on:'+name);
   if(name==='game_api_pause') callback();
   THROW_DURING_SUBSCRIBE
 },
 off(name,callback){
   listeners.delete(name);record.trace.push('off:'+name);
   if(name==='game_api_pause') callback(); // late delivery from a failing host
 },
});}};
'''
THROWS_SUBSCRIBE=BAD_READY.replace(b'READY_IMPLEMENTATION',b'{ready(){throw Error("Ready must stay uncalled")}}').replace(b'THROW_DURING_SUBSCRIBE',b'if(name==="game_api_resume") throw Error("synthetic second listener failure");')
BAD_READY=BAD_READY.replace(b'THROW_DURING_SUBSCRIBE',b'')
MISSING_READY=BAD_READY.replace(b'READY_IMPLEMENTATION',b'{ready:42}')
THROWS_READY=BAD_READY.replace(b'READY_IMPLEMENTATION',b'''{ready(){
  window.yaLocalProof.trace.push('ready:'+document.querySelector('main').inert);
  throw Error('synthetic host rejected Ready');
}}''')
FAILED_SETUP=('missing-ready','throws-ready','throws-subscribe')
CASES=('normal','reject','pending','missing',*FAILED_SETUP)


def check(archive,channel,cases=CASES):
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None and 'sdk.js' not in z.namelist()
        contents={name:z.read(name) for name in z.namelist()}
    prefix='/pit/archive/'; attempts=[]; current={'case':cases[0]}
    class Host(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_GET(self):
            path=urlsplit(self.path).path
            attempts.append(path)
            if path=='/iframe':
                body=b'<!doctype html><html lang="ru"><title>Local portal</title><iframe title="Tidepost" width="900" height="640" src="/pit/archive/"></iframe></html>'
                mime='text/html'
            elif path=='/sdk.js':
                body={'normal':NORMAL,'reject':REJECT,'pending':PENDING,'missing':None,'missing-ready':MISSING_READY,'throws-ready':THROWS_READY,'throws-subscribe':THROWS_SUBSCRIBE}[current['case']]
                if body is None:self.send_error(404);return
                mime='application/javascript'
            elif path.startswith(prefix) and (name:=path[len(prefix):] or 'index.html') in contents:
                body=contents[name];mime='application/javascript' if name.endswith('.js') else 'text/css' if name.endswith('.css') else 'audio/mpeg' if name.endswith('.mp3') else 'text/html'
            else:self.send_error(404);return
            self.send_response(200);self.send_header('Content-Type',mime+'; charset=utf-8')
            self.send_header('X-Content-Type-Options','nosniff');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)
    receipts=[]
    with sandbox_resources(Host,channel) as (base,browser,ctx):
        blocked=[]
        def gate(route):
            if route.request.url.startswith(base+'/'):route.continue_()
            else:blocked.append(route.request.url);route.abort()
        ctx.route('**/*',gate)
        for scenario in cases:
            current['case']=scenario
            attempts.clear()
            page=ctx.new_page();errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            install_game_clock(page)
            page.goto(base+'/iframe',wait_until='networkidle')
            frame=page.frame_locator('iframe')
            if scenario in ('pending','missing'):page.clock.run_for(3500)
            expect(frame.locator('#move-0')).to_be_visible(timeout=5000)
            expect(frame.locator('html')).to_have_attribute('lang','ru')
            assert attempts.count('/sdk.js')==1,attempts
            if scenario=='normal':
                fw=frame.locator('body')
                trace=lambda:fw.evaluate('()=>window.yaLocalProof.trace')
                emit=lambda what:fw.evaluate('(el,e)=>window.yaLocalProof.emit(e)',what)
                assert trace()==['init','locale','ready','start'],trace()
                frame.locator('#move-0').select_option('H')
                frame.locator('#move-1').select_option('D')
                frame.locator('#run').click();page.clock.run_for(440)
                expect(frame.locator('#clock')).to_contain_text('Такт 1')
                emit('pause');emit('pause')
                assert fw.evaluate('()=>document.querySelector("main").inert')
                page.clock.run_for(1100)
                expect(frame.locator('#clock')).to_contain_text('Такт 1')
                emit('resume');emit('resume')
                assert not fw.evaluate('()=>document.querySelector("main").inert')
                page.clock.run_for(480)
                expect(frame.locator('#result')).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
                assert trace()==['init','locale','ready','start','stop','start','stop'],trace()
                frame.locator('body').evaluate('()=>dispatchEvent(new PageTransitionEvent("pagehide"))')
                assert fw.evaluate('()=>window.yaLocalProof.listeners.size')==0
                signals=trace()
            else:
                fw=frame.locator('body')
                assert not fw.evaluate('()=>document.querySelector("main").inert'),f'{scenario}: board locked after fallback'
                expect(frame.locator('#portal-status')).to_contain_text('Можно играть')
                signals=[]
                if scenario in FAILED_SETUP:
                    signals=fw.evaluate('()=>window.yaLocalProof.trace')
                    assert fw.evaluate('()=>window.yaLocalProof.listeners.size')==0,signals
                    if scenario=='missing-ready':assert signals==['init'],signals
                    else:
                        expected=['init','on:game_api_pause','on:game_api_resume']
                        if scenario=='throws-ready':expected.append('ready:true')
                        assert signals==[*expected,'off:game_api_pause','off:game_api_resume'],signals
                frame.locator('#move-0').select_option('H');frame.locator('#move-1').select_option('D')
                frame.locator('#step').click();frame.locator('#step').click()
                expect(frame.locator('#result')).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
            assert not errors and not blocked and not any(p.startswith('/assets/') for p in attempts),(errors,blocked,attempts)
            receipts.append({'sdk':scenario,'result':'win','locale':'ru','signals':signals,
                             'requests':list(attempts),'externalRequests':len(blocked)})
            page.close()
    print(json.dumps(receipts))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('zip',type=Path);p.add_argument('--channel');p.add_argument('--case',choices=CASES)
    args=p.parse_args();check(args.zip,args.channel,(args.case,) if args.case else CASES)
