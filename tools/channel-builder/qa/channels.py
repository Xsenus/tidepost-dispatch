"""Test official VK Bridge with a local host stub, and the exact WebView assets from the unsigned APK."""
from pathlib import Path
from hashlib import sha256
from urllib.parse import urlsplit
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect
import json
import re

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "channel-dist"
GAME = json.loads((ROOT / "channels/game.json").read_text("utf-8"))
RECEIPT = json.loads((OUT / "build.json").read_text("utf-8"))
HOST = "http://127.0.0.1:17123"
ORIGIN = "http://127.0.0.1:17124"
HTML = b"""<!DOCTYPE html><meta charset="utf-8"><style>*{margin:0;border:0}</style>
<iframe width="100%" height="800" title="platform"></iframe>
<script>
window.calls=[];
const game=document.querySelector('iframe');
addEventListener('message', e=>{
 if(e.source===game.contentWindow && e.data?.type==='vk-connect')calls.push(e.data)
});
game.src="http://127.0.0.1:17124/index.html"
</script>"""
MIME = {".js":"text/javascript", ".css":"text/css", ".html":"text/html", ".svg":"image/svg+xml"}

def unpack(channel):
    android = channel == "android"
    name = GAME["slug"] + ("-unsigned.apk" if android else "-"+channel+".zip")
    path = OUT / name
    assert RECEIPT["artifacts"][name] == sha256(path.read_bytes()).hexdigest()
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        if android:
            assert {"classes.dex","AndroidManifest.xml"} <= set(archive.namelist())
            # The WebView resolves the whitelisted Vite paths to root APK assets.
            expected={name: "assets/"+Path(name).name for name in RECEIPT["input"]}
            assert len(expected)==len(set(expected.values()))
            paths=[n for n in archive.namelist() if n.startswith("assets/")]
            assert sorted(paths)==sorted(expected.values()),paths
            files={name:archive.read(local) for name,local in expected.items()}
            assert {n:sha256(f).hexdigest() for n,f in files.items()}==RECEIPT["input"]
        else:
            files={n:archive.read(n) for n in archive.namelist()}
            assert files["vk-bridge.js"]==(ROOT / "node_modules/@vkontakte/vk-bridge/dist/browser.min.js").read_bytes()
            assert b"VKWebAppInit" in files["start.js"]
        return files

def interact(frame,channel):
    expect(frame.locator("#title")).to_have_text(re.compile(".+"))
    frame.locator("#levels").select_option(value="TP-0002")
    frame.locator("#hint").click()
    expect(frame.locator("#hint")).to_have_attribute("aria-expanded","true")
    prefix="" if channel=="android" else channel+"."
    key=prefix+GAME["storage"][0]
    expect(frame.locator("body")).not_to_have_attribute("inert","")
    data=frame.locator("body").evaluate("(_,key)=>localStorage.getItem(key)", key)
    assert data and json.loads(data)
    return key

def check_bridge_pause(page,frame,post,key):
    body=frame.locator("body")
    assert body.evaluate("() => !document.hidden")
    snapshot=lambda:body.evaluate("(_,key)=>localStorage.getItem(key)",key)
    def hide():
        post({"type":"VKWebAppViewHide","data":{}})
        expect(body).to_have_attribute("inert","")
        assert body.evaluate("() => !document.hidden")
    def restore():
        post({"type":"VKWebAppViewRestore","data":{}})
        expect(body).not_to_have_attribute("inert","")
    # Stop a winning voyage without a page visibility transition. Freeze timers
    # until the host replies so a slow CI host cannot finish the voyage first.
    page.clock.pause_at("2026-01-01T01:00:00Z")
    frame.locator("#levels").select_option(value="TP-0001")
    frame.locator("#move-0").select_option(label="→ Береста")
    frame.locator("#move-1").select_option(label="→ Маяк")
    run=frame.locator("#run")
    # Delay Web Audio unlock until after the native host hides this view.
    body.evaluate("""() => {
        const resume=AudioContext.prototype.resume
        const gain=AudioContext.prototype.createGain
        const unlocked=new Promise(resolve=>window.unlockSound=resolve)
        window.soundStarts=0
        AudioContext.prototype.resume=function(){
            return resume.call(this).then(()=>unlocked)
        }
        AudioContext.prototype.createGain=function(){
            window.soundStarts++
            return gain.call(this)
        }
    }""")
    frame.locator("#sound").click()
    run.click()
    expect(run).to_have_text("Пауза")
    before=snapshot()
    hide()
    hide()
    body.evaluate("() => unlockSound()")
    expect(frame.locator("#sound")).to_have_attribute("aria-pressed","true")
    assert body.evaluate("() => soundStarts === 0")
    page.clock.run_for(1600)
    expect(frame.locator("#clock")).to_contain_text("Такт 0")
    expect(run).to_have_text("Продолжить")
    assert snapshot()==before
    restore()
    page.clock.run_for(1600)
    assert snapshot()==before
    expect(frame.locator("#clock")).to_contain_text("Такт 0")
    # A manually paused schedule must likewise stay put through hide/restore.
    run.click()
    page.clock.run_for(450)
    run.click()
    expect(run).to_have_text("Продолжить")
    hide()
    restore()
    page.clock.run_for(1600)
    expect(frame.locator("#clock")).to_contain_text("Такт 1")
    assert snapshot()==before
    run.click()
    page.clock.run_for(500)
    expect(frame.locator("#result")).to_have_class("win")
    assert snapshot()!=before
    assert body.evaluate("() => soundStarts === 1")
    expect(frame.locator("#sound")).to_have_attribute("aria-pressed","true")

def run(browser,channel,mode):
    files=unpack(channel)
    ctx=browser.new_context(viewport={"width":390 if mode=="mobile" else 1280,"height":820},
        has_touch=mode=="mobile",service_workers="block")
    if mode=="mobile":
        ctx.add_init_script("""window.mobileCalls=[];
        window.AndroidBridge={VKWebAppInit:raw=>mobileCalls.push({handler:'VKWebAppInit',params:JSON.parse(raw)})}""")
    unexpected,errors=[],[]
    origin="https://appassets.androidplatform.net" if channel=="android" else ORIGIN
    served=set()
    def serve(route):
        url=route.request.url
        if url==HOST+"/":
            return route.fulfill(status=200,content_type="text/html",body=HTML)
        name=urlsplit(url).path[1:]
        if url==origin+"/"+name and name in files:
            served.add(name)
            return route.fulfill(status=200,content_type=MIME[Path(name).suffix]+"; charset=utf-8",body=files[name])
        unexpected.append(url)
        route.abort()
    ctx.route("**/*",serve)
    page=ctx.new_page()
    if channel!="android": page.clock.install(time="2026-01-01T00:00:00Z")
    page.on("pageerror",lambda err:errors.append(str(err)))
    page.set_default_timeout(9000)
    try:
        if channel=="android":
            page.goto(origin+"/index.html")
            key=interact(page,channel)
            assert {n for n in files if n.endswith((".js",".css"))} <= served
            assert page.evaluate("Array.from(document.styleSheets).some(s=>s.href && s.cssRules.length>0)")
            page.reload()
            assert page.evaluate("Array.from(document.styleSheets).some(s=>s.href && s.cssRules.length>0)")
            expect(page.locator("#levels")).to_have_value("TP-0002")
        else:
            if mode=="mobile":
                page.goto(ORIGIN+"/index.html")
                frame=page
                page.wait_for_function("window.mobileCalls.length>0")
                calls=page.evaluate("mobileCalls")
                post=lambda msg:page.evaluate("m=>dispatchEvent(new CustomEvent('VKWebAppEvent',{detail:m}))",msg)
            else:
                page.goto(HOST+"/")
                page.wait_for_function("window.calls.length>0")
                frame=page.frame_locator("iframe")
                calls=page.evaluate("calls")
                post=lambda msg:page.evaluate("m=>game.contentWindow.postMessage(m,'http://127.0.0.1:17124')",msg)
            assert [item["handler"] for item in calls]==["VKWebAppInit"]
            expect(frame.locator("#channel-status")).to_be_visible()
            expect(frame.locator("#title")).to_have_text("")
            request=calls[0]["params"]["request_id"]
            if mode=="rejected":
                post({"type":"VKWebAppInitFailed","data":{"request_id":request,"error_type":"client_error"}})
                expect(frame.locator("#channel-status")).to_contain_text("Не удалось")
                expect(frame.locator("#title")).to_have_text("")
                key=None
            else:
                post({"type":"VKWebAppInitResult","data":{"request_id":request,"result":True}})
                expect(frame.locator("#channel-status")).to_have_count(0)
                key=interact(frame,channel)
                check_bridge_pause(page,frame,post,key)
                messages=page.evaluate("mobileCalls" if mode=="mobile" else "calls")
                assert len(messages)==1
        assert not unexpected and not errors,(unexpected,errors)
        print(channel,mode,"pass",flush=True)
        return {"channel":channel,"case":mode,"storage":key,"result":"pass"}
    finally:
        ctx.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="msedge",headless=True,args=["--disable-background-networking"])
    try:
        results=[run(browser,app,case) for app in ("vk","ok") for case in ("web","mobile","rejected")]
        results.append(run(browser,"android","extracted-web-assets"))
        report={"mode":"offline SDK host stubs and APK asset test, not a device or portal run",
                "bridgePause":"voyage timer, manual pause, delayed audio unlock and local save",
                "edge":browser.version,"artifacts":RECEIPT["artifacts"],"results":results}
        (OUT/"verification.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    finally:
        browser.close()
