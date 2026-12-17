"""Replay each fixed campaign plan through browser event handlers in the real build."""
import json
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, CAPTURES, Handler

def check():
    manifest=json.loads((ROOT/"qa/catalog.json").read_text(encoding="utf8"))["levels"]
    assert [e["id"] for e in manifest]==[f"TP-{n:04}" for n in range(1,25)]
    assert (ROOT/"dist/index.html").is_file(), "npm run build first"
    CAPTURES.mkdir(parents=True, exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"dist")) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(320,568),(390,844),(820,1180),(1440,900)]:
                ctx=browser.new_context(viewport={"width":width,"height":height},reduced_motion="reduce",has_touch=width<821)
                page=ctx.new_page()
                errors=[]; network=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("request",lambda req:network.append(req.url))
                page.goto(base,wait_until="networkidle")
                assert page.locator("#levels option").count()==24
                for e in manifest:
                    page.select_option("#levels",e["id"])
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width,e["id"])
                    page.evaluate("""entry => {
                      for (const [boat, orders] of Object.entries(entry.replay)) {
                        const btn=[...document.querySelectorAll("#boats button")]
                          .find(x=>x.textContent.startsWith(boat+" ·"));
                        if (!btn) throw Error("Boat missing "+boat);
                        btn.click();
                        orders.forEach((port,t)=>{
                          if (port==="") return;
                          const control=document.getElementById("move-"+t);
                          control.value=port;
                          if (control.value!==port) throw Error("Missing port "+port);
                          control.dispatchEvent(new Event("change",{bubbles:true}));
                        });
                      }
                      for (let i=0;i<entry.deliveryTick;i++) document.getElementById("step").click();
                    }""",e)
                    expect(page.locator("#result")).to_have_class("win")
                    expect(page.locator("#clock")).to_contain_text(f"Такт {e['deliveryTick']} ·")
                    assert page.locator("#levels option:checked").inner_text().endswith("✓")
                expect(page.locator("#result")).to_contain_text("Все контракты этой партии отмечены штампами")
                if width in (390,1440):
                    expect(page.locator("#boats button").filter(has_text="Стриж")).to_be_visible()
                    expect(page.locator("#series-footer")).to_contain_text("№ 03")
                    page.screenshot(path=CAPTURES/f"campaign-{width}.png",full_page=True)
                page.reload()
                assert page.locator("#levels").input_value()=="TP-0024"
                assert all(text.endswith("✓") for text in page.locator("#levels option").all_text_contents())
                assert not errors, errors
                assert all(urlsplit(u).netloc==urlsplit(base).netloc for u in network)
                print(f"PASS {width}x{height}: 24/24 campaign schedules through actual UI, progress reloaded")
                ctx.close()
            browser.close()
        server.shutdown()

if __name__=="__main__": check()
