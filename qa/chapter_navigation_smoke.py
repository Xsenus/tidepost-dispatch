"""Keyboard/reload/DOM identity checks against the built game navigation."""
import re
import json
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, Handler, open_contract

def check():
    assert (ROOT/"dist/index.html").is_file()
    entries=json.loads((ROOT/"qa/catalog.json").read_text(encoding="utf-8"))["levels"]
    count=len(entries)
    last=(count+7)//8
    last_contract=entries[-1]["id"]
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"dist")) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(320,568),(390,844),(1440,900)]:
                ctx=browser.new_context(viewport={"width":width,"height":height},reduced_motion="reduce")
                page=ctx.new_page()
                page.goto(base,wait_until="networkidle")
                chapters=page.get_by_label("Глава",exact=True)
                levels=page.get_by_label("Контракт",exact=True)
                expect(chapters).to_have_value("01")
                expect(levels).to_have_value("TP-0001")
                page.select_option("#move-0","H")
                page.select_option("#move-1","D")
                saved=page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")
                chapters.focus()
                page.keyboard.press("End")
                expect(chapters).to_be_focused()
                expect(chapters).to_have_value(f"{last:02}")
                page.select_option("#chapters","15")
                expect(levels).to_have_value("")
                expect(page.locator("#catalog-note")).to_contain_text("Открыт контракт 0001 из главы 01")
                expect(page.locator("#title")).to_have_text("Письмо смотрителю")
                assert page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")==saved

                # Finishing the active game doesn't rebuild the other open chapter.
                page.evaluate("""window.__navProbe=document.querySelector('#levels option[value="TP-0120"]')""")
                page.locator("#step").click()
                page.locator("#step").click()
                expect(page.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
                assert page.evaluate("""window.__navProbe===document.querySelector('#levels option[value="TP-0120"]')""")
                assert page.evaluate("JSON.parse(localStorage.getItem('tidepost.dispatch.v2')).selected")=="TP-0001"

                chapters.focus()
                page.keyboard.press("Home")
                expect(chapters).to_have_value("01")
                expect(levels).to_have_value("TP-0001")
                assert page.locator("#levels option:checked").inner_text().endswith("✓")
                page.evaluate("""window.__navProbe=document.querySelector('#levels option[value="TP-0001"]')""")
                page.locator("#boats button").first.click()
                page.locator("#hint").click()
                assert page.evaluate("""window.__navProbe===document.querySelector('#levels option[value="TP-0001"]')""")

                chapters.focus()
                page.keyboard.press("End")
                expect(chapters).to_have_value(f"{last:02}")
                for _ in range(last-15): page.keyboard.press("ArrowUp")
                expect(chapters).to_have_value("15")
                if width==390:
                    result=ROOT/"qa"/"output"
                    result.mkdir(parents=True,exist_ok=True)
                    page.screenshot(path=result/"navigation-browse-390.png",full_page=True)
                page.keyboard.press("Tab")
                expect(levels).to_be_focused()
                page.keyboard.press("End")
                expect(levels).to_have_value("TP-0120")
                expect(levels).to_be_focused()
                expect(page.locator("#kicker")).to_contain_text("0120")
                assert page.evaluate("JSON.parse(localStorage.getItem('tidepost.dispatch.v2')).selected")=="TP-0120"

                page.select_option("#chapters","03")
                expect(levels).to_have_value("")
                expect(page.locator("#kicker")).to_contain_text("0120")
                page.reload()
                expect(chapters).to_have_value("15")
                expect(levels).to_have_value("TP-0120")
                expect(page.locator("#kicker")).to_contain_text("0120")
                # Chapter filtering must not turn other chapters into foreign
                # saved records. Write TP-0120 with TP-0001 still completed.
                page.select_option("#move-0","Q")
                expect(page.locator("#save-state")).to_contain_text("Прогресс на этом устройстве")
                page.reload()
                expect(levels).to_have_value("TP-0120")
                assert page.locator("#move-0").input_value()=="Q"
                assert page.evaluate("JSON.parse(localStorage.getItem('tidepost.dispatch.v2')).entries['TP-0001'].completed")
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                for control in (chapters,levels):
                    box=control.bounding_box()
                    assert box["width"]>=44 and box["height"]>=44
                open_contract(page,"TP-0001")
                expect(page.locator("#levels option:checked")).to_contain_text("✓")
                assert page.evaluate("JSON.parse(localStorage.getItem('tidepost.dispatch.v2')).entries['TP-0001'].completed")
                for cid, group in [("TP-0144","18"),("TP-0145","19"),("TP-0152","19"),("TP-0153","20"),("TP-0160","20"),("TP-0161","21"),("TP-0168","21"),("TP-0169","22"),("TP-0176","22"),("TP-0177","23"),("TP-0184","23"),("TP-0185","24"),("TP-0192","24"),("TP-0193","25"),("TP-0200","25"),("TP-0201","26"),("TP-0208","26"),("TP-0209","27"),("TP-0216","27"),("TP-0217","28"),("TP-0224","28"),("TP-0225","29"),("TP-0232","29"),("TP-0233","30"),("TP-0240","30"),("TP-0241","31"),("TP-0248","31"),("TP-0249","32"),("TP-0256","32"),("TP-0257","33"),("TP-0264","33"),("TP-0265","34"),("TP-0272","34"),("TP-0273","35"),("TP-0280","35"),("TP-0281","36"),("TP-0288","36"),("TP-0289","37"),("TP-0296","37"),("TP-0297","38"),("TP-0304","38"),("TP-0305","39"),("TP-0312","39"),("TP-0313","40"),("TP-0320","40"),("TP-0321","41"),("TP-0328","41"),("TP-0329","42"),("TP-0336","42"),("TP-0337","43"),("TP-0344","43"),("TP-0345","44"),("TP-0352","44"),("TP-0353","45"),("TP-0360","45"),("TP-0361","46"),("TP-0368","46"),("TP-0369","47"),("TP-0376","47"),("TP-0377","48"),("TP-0384","48"),("TP-0385","49"),("TP-0392","49"),("TP-0393","50"),("TP-0400","50"),("TP-0401","51"),("TP-0408","51"),("TP-0409","52"),("TP-0416","52"),("TP-0417","53"),("TP-0424","53"),("TP-0425","54"),("TP-0432","54"),("TP-0433","55"),("TP-0440","55"),("TP-0441","56"),("TP-0448","56"),("TP-0449","57"),("TP-0456","57"),("TP-0457","58"),("TP-0464","58"),("TP-0465","59"),("TP-0472","59"),("TP-0473","60"),("TP-0480","60"),("TP-0481","61"),("TP-0488","61"),("TP-0489","62"),("TP-0496","62"),("TP-0497","63"),("TP-0504","63"),("TP-0505","64"),("TP-0512","64"),("TP-0513","65"),("TP-0520","65"),("TP-0521","66"),("TP-0528","66"),("TP-0529","67"),("TP-0536","67"),("TP-0537","68"),("TP-0544","68"),("TP-0545","69"),("TP-0552","69"),("TP-0553","70"),("TP-0560","70"),("TP-0561","71"),("TP-0568","71"),("TP-0569","72"),("TP-0576","72"),("TP-0577","73"),("TP-0584","73"),("TP-0585","74"),("TP-0592","74"),("TP-0593","75"),("TP-0600","75"),("TP-0601","76"),("TP-0608","76"),("TP-0609","77"),("TP-0616","77"),("TP-0617","78"),("TP-0624","78"),("TP-0625","79"),("TP-0632","79"),("TP-0633","80"),("TP-0640","80"),("TP-0641","81"),("TP-0648","81"),("TP-0649","82"),("TP-0656","82"),("TP-0657","83"),("TP-0664","83"),("TP-0665","84"),("TP-0672","84"),("TP-0673","85"),("TP-0680","85"),("TP-0681","86"),("TP-0688","86"),("TP-0689","87"),("TP-0696","87"),("TP-0697","88"),("TP-0704","88"),("TP-0705","89"),("TP-0712","89"),("TP-0713","90"),("TP-0720","90"),("TP-0721","91"),("TP-0728","91"),("TP-0729","92"),("TP-0736","92"),("TP-0737","93"),("TP-0744","93"),("TP-0745","94"),("TP-0752","94"),("TP-0753","95"),("TP-0760","95"),("TP-0761","96"),("TP-0768","96"),("TP-0769","97"),("TP-0776","97"),("TP-0777","98"),("TP-0784","98"),("TP-0785","99"),("TP-0792","99"),("TP-0793","100"),("TP-0800","100"),("TP-0801","101"),("TP-0808","101"),("TP-0809","102"),("TP-0816","102"),("TP-0817","103"),("TP-0824","103"),("TP-0825","104"),("TP-0832","104"),("TP-0833","105"),("TP-0840","105"),("TP-0841","106"),("TP-0848","106"),("TP-0849","107"),("TP-0856","107"),("TP-0857","108"),("TP-0864","108"),("TP-0865","109"),("TP-0872","109"),("TP-0873","110"),("TP-0880","110"),("TP-0881","111"),("TP-0888","111"),("TP-0889","112"),("TP-0896","112"),("TP-0897","113"),("TP-0904","113"),("TP-0905","114"),("TP-0912","114"),("TP-0913","115"),("TP-0920","115"),("TP-0921","116"),("TP-0928","116"),("TP-0929","117"),("TP-0936","117"),("TP-0937","118"),("TP-0944","118"),("TP-0945","119"),("TP-0952","119"),("TP-0953","120"),("TP-0960","120"),("TP-0961","121"),("TP-0968","121"),("TP-0969","122"),("TP-0976","122"),("TP-0977","123"),("TP-0984","123"),("TP-0985","124"),("TP-0992","124"),("TP-0993","125"),("TP-1000","125")]:
                    open_contract(page,cid)
                    expect(chapters).to_have_value(group)
                    expect(levels).to_have_value(cid)
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width,cid)
                page.reload()
                expect(levels).to_have_value(last_contract)
                ctx.close()
                print(f"PASS {width}x{height}: keyboard, view-only browsing, stable options, reload and retained completion")
            browser.close()
        server.shutdown()

if __name__=="__main__": check()
