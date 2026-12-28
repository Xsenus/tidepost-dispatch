"""Run against the current build and an independently built prior catalog."""
import re
import argparse
import json
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, Handler, open_contract

def check(prior, prior_count, current_count, anchor_id, latest_id):
    anchor_group=f"{(int(anchor_id[3:])-1)//8+1:02}"
    last_group=f"{(int(latest_id[3:])-1)//8+1:02}"
    current=ROOT/"dist"
    for root in (current,prior):
        assert (root/"index.html").is_file(), root
    old_assets={p.name:p for p in (prior/"assets").iterdir() if p.is_file()}
    current_assets={p.name:p for p in (current/"assets").iterdir() if p.is_file()}
    assert (prior/"index.html").read_bytes()!=(current/"index.html").read_bytes()
    for name in old_assets.keys() & current_assets.keys():
        assert old_assets[name].read_bytes()==current_assets[name].read_bytes(), name

    class TwoBuilds(Handler):
        def translate_path(self, raw_url):
            path=urlsplit(raw_url).path
            if path=="/prior": return str(prior/"index.html")
            if path=="/current": return str(current/"index.html")
            if path.startswith("/assets/"):
                name=path.removeprefix("/assets/")
                exact=current_assets.get(name,old_assets.get(name))
                if exact: return str(exact)
            return str(current/"missing")
    plans={e["id"]:e for e in json.loads((ROOT/"qa/catalog.json").read_bytes())["levels"]}
    def complete(page, contract):
        open_contract(page,contract)
        plan=plans[contract]
        for boat,row in plan["replay"].items():
            page.locator("#boats button").filter(has_text=f"{boat} ·").click()
            for tick,port in enumerate(row):
                if port: page.select_option(f"#move-{tick}",port)
        for _ in range(plan["deliveryTick"]): page.locator("#step").click()
        expect(page.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
        expect(page.locator("#levels option:checked")).to_contain_text("✓")

    def raw(page): return page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")
    def anchor(page):
        expect(page.locator("#levels")).to_have_value(anchor_id)
        expect(page.locator("#chapters")).to_have_value(anchor_group)
    def temporary(page): expect(page.locator("#save-state")).to_contain_text("Временная сессия")
    with ThreadingHTTPServer(("127.0.0.1",0),TwoBuilds) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(390,844),(1440,900)]:
                ctx=browser.new_context(viewport={"width":width,"height":height},reduced_motion="reduce")
                errors=[]; requests=[]
                def window(path):
                    page=ctx.new_page()
                    page.on("pageerror",lambda error:errors.append(str(error)))
                    page.on("request",lambda req:requests.append(req.url))
                    page.goto(f"{base}/{path}",wait_until="networkidle")
                    return page
                older=window("prior")
                expect(older.locator("#chapters option")).to_have_count(prior_count)
                complete(older,anchor_id)
                previous=json.loads(raw(older))["entries"][anchor_id]
                newer=window("current")
                expect(newer.locator("#chapters option")).to_have_count(current_count)
                anchor(newer)
                expect(newer.locator("#levels option:checked")).to_contain_text("✓")
                complete(newer,latest_id)
                latest=raw(newer)
                assert json.loads(latest)["entries"][anchor_id]==previous
                assert json.loads(latest)["entries"][latest_id]["completed"]
                # First old tab is deliberately still open. A save must refuse
                # the new nonempty entry even before a reload of the old app.
                older.locator("#boats button").first.click()
                first_move=next(t for t, command in enumerate(next(iter(previous["plan"].values()))) if command)
                assert older.locator(f"#move-{first_move}").input_value()
                older.select_option(f"#move-{first_move}","")
                temporary(older)
                assert raw(older)==latest
                # The same check on old application startup, then a real edit.
                older.reload()
                temporary(older)
                open_contract(older,anchor_id)
                expect(older.locator("#levels option:checked")).to_contain_text("✓")
                older.locator("#boats button").first.click()
                older.select_option(f"#move-{first_move}","")
                assert raw(older)==latest
                newer.reload()
                expect(newer.locator("#levels")).to_have_value(latest_id)
                expect(newer.locator("#chapters")).to_have_value(last_group)
                expect(newer.locator("#levels option:checked")).to_contain_text("✓")
                assert raw(newer)==latest
                assert not errors, errors
                assert all(urlsplit(url).netloc==urlsplit(base).netloc for url in requests)
                ctx.close()
                print(f"PASS {width}x{height}: old→new→old (open and reloaded)→new; byte-identical V2")
            browser.close()
        server.shutdown()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("prior_dist",type=Path)
    parser.add_argument("--prior-count",type=int,default=123)
    parser.add_argument("--current-count",type=int,default=125)
    parser.add_argument("--anchor-id",default="TP-0984")
    parser.add_argument("--latest-id",default="TP-1000")
    args=parser.parse_args()
    check(args.prior_dist.resolve(),args.prior_count,args.current_count,args.anchor_id,args.latest_id)
