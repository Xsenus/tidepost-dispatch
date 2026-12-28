"""Run after npm run build / check:catalog. No account, SDK or network service needed."""
import re
from datetime import datetime, timedelta, timezone
import json
import threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
CAPTURES = ROOT / "docs" / "media"
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

def install_game_clock(page):
    # install() alone still advances with wall time between automation calls.
    # Freeze before navigation so only run_for() can advance a 430 ms turn.
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    page.clock.install(time=start)
    page.clock.pause_at(start + timedelta(minutes=1))


def open_contract(page, contract_id):
    group=f"{(int(contract_id[3:])-1)//8+1:02}"
    if page.locator("#chapters").input_value()!=group:
        page.select_option("#chapters",group)
    page.select_option("#levels",contract_id)

def check():
    manifest = json.loads((ROOT / "qa/catalog.json").read_text(encoding="utf8"))["levels"]
    assert (ROOT / "dist/index.html").exists(), "npm run build first"
    CAPTURES.mkdir(parents=True, exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0), partial(Handler,directory=ROOT / "dist")) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(320,568),(390,844),(820,1180),(1440,900)]:
                ctx=browser.new_context(viewport={"width":width,"height":height},reduced_motion="reduce")
                page=ctx.new_page()
                errors=[]; network=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("request",lambda req:network.append(req.url))
                install_game_clock(page)
                page.goto(base,wait_until="networkidle")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
                expect(page.locator("#move-0")).to_be_visible()
                if width in (390,1440):
                    page.screenshot(path=CAPTURES/f"tutorial-{width}.png", full_page=True)
                if width==320:
                    page.locator("#move-0").focus()
                    page.keyboard.press("End");page.keyboard.press("Home");page.keyboard.press("ArrowDown")
                    assert page.locator("#move-0").input_value() != ""
                for entry in manifest[:5]:
                    open_contract(page,entry["id"])
                    for boat,orders in entry["replay"].items():
                        page.locator("#boats button").filter(has_text=f"{boat} ·").click()
                        for tick,port in enumerate(orders):
                            page.select_option(f"#move-{tick}",port)
                    if width==1440 and entry["id"]=="TP-0001":
                        button=page.locator("#run")
                        button.focus();page.keyboard.press("Enter")
                        expect(button).to_have_text("Пауза")
                        page.clock.run_for(430)
                        expect(page.locator("#clock")).to_contain_text("Такт 1")
                        button.click()
                        expect(button).to_have_text("Продолжить")
                        page.clock.run_for(1000)
                        expect(page.locator("#clock")).to_contain_text("Такт 1")
                        button.click()
                        page.clock.run_for(430)
                        expect(page.locator("#clock")).to_contain_text("Такт 2")
                        expect(button).to_have_text("Начать заново")
                        button.click()
                        expect(page.locator("#clock")).to_contain_text("Такт 0")
                        page.clock.run_for(860)
                    else:
                        for _ in range(entry["deliveryTick"]): page.locator("#step").click()
                    expect(page.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"),timeout=4000)
                    assert page.locator("#levels option:checked").inner_text().endswith("✓")
                page.reload()
                assert page.locator("#levels").input_value()=="TP-0005"
                assert all(name.endswith("✓") for name in page.locator("#levels option:not([value=''])").all_text_contents()[:5])
                # A deliberate early handoff is rejected. Editing restores the complete playable path.
                page.locator("#boats button").filter(has_text="B ·").click()
                page.select_option("#move-1","D")
                page.locator("#step").click();page.locator("#step").click()
                expect(page.locator("#result")).to_have_class("bad")
                assert page.locator("#row-1").evaluate("e=>e.classList.contains('error')")
                page.select_option("#move-1","")
                for _ in range(3): page.locator("#step").click()
                expect(page.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
                if width==1440:
                    legacy={"version":1,"selected":"TP-0002","entries":{
                        "TP-0002":{"version":1,"plan":{"A":["H","","D"]},"completed":True}
                    }}
                    page.evaluate("""raw=>{
                        localStorage.removeItem("tidepost.dispatch.v2");
                        localStorage.setItem("tidepost.dispatch.v1",raw)
                    }""",json.dumps(legacy))
                    page.reload()
                    assert page.locator("#levels").input_value()=="TP-0002"
                    assert page.locator("#levels option:checked").inner_text().endswith("✓")
                    assert page.locator("#move-2").input_value()=="D"
                    page.select_option("#move-0","")
                    assert page.evaluate("localStorage.getItem('tidepost.dispatch.v1')")==json.dumps(legacy)
                    assert page.evaluate("JSON.parse(localStorage.getItem('tidepost.dispatch.v2')).version")==2
                    unknown={"version":2,"selected":"TP-9000","entries":{
                        "TP-9000":{"revision":1,"plan":{"A":["H","D"]},"completed":True}
                    }}
                    # The player already opened the older build before another tab
                    # saved a later contract. The write-time guard must still apply.
                    page.evaluate("raw=>localStorage.setItem('tidepost.dispatch.v2',raw)",json.dumps(unknown))
                    page.select_option("#move-0","H")
                    expect(page.locator("#save-state")).to_contain_text("Временная сессия")
                    assert page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")==json.dumps(unknown)
                    page.reload()
                    expect(page.locator("#save-state")).to_contain_text("Временная сессия")
                    assert page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")==json.dumps(unknown)
                # A save written by a newer version must remain untouched.
                page.evaluate("localStorage.setItem('tidepost.dispatch.v2','corrupt-sentinel')")
                page.reload()
                expect(page.locator("#save-state")).to_contain_text("Временная сессия")
                page.select_option("#move-0","H")
                assert page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")=="corrupt-sentinel"
                assert not errors, errors
                assert all(urlsplit(url).netloc==urlsplit(base).netloc for url in network), network
                print(f"PASS {width}x{height}: 5 wins, conflict, recovery, isolated requests")
                ctx.close()
            browser.close()
        server.shutdown()

if __name__=="__main__": check()
