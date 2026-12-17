"""Isolated native selector scaling probe; never mutates the campaign or its saves."""
import json
import platform
from statistics import median
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler

PROBE = """({size, samples, warmup})=>{
    const source=document.getElementById("levels");
    const shelf=source.parentElement.cloneNode(false);
    const target=source.cloneNode(false);
    target.id="qa-level-scale"; target.setAttribute("aria-label","Isolated QA scale selector");
    shelf.append(target); const copy=source.parentElement.parentElement.cloneNode(false); copy.append(shelf); source.parentElement.parentElement.after(copy);

    const mock=Array.from({length:size},(_,i)=>[
      "QA-"+String(i+1).padStart(4,"0"),
      String(i+1)+". Тестовое название для проверки ширины списка и быстрой прокрутки"
    ]);
    const active=mock[Math.floor(mock.length / 2)][0];
    const times=[];
    for(let run=0;run<samples+warmup;run++){
      const start=performance.now();
      // The same native option rebuild as updateList(), on an inert sibling.
      target.replaceChildren(...mock.map(([id,text])=>new Option(text,id)));
      target.value=active;
      const box=target.getBoundingClientRect();
      if(run>=warmup) times.push(+(performance.now()-start).toFixed(3));
      if(box.right>innerWidth || document.documentElement.scrollWidth>innerWidth)
        throw Error("selector overflow at "+innerWidth+" / "+size);
      if(target.value!==active || target.options.length!==size) throw Error("selector selection lost");
    }
    return times;
}"""

def run():
    report={"scope":"isolated selector DOM rebuild + forced layout; not campaign load or usability",
            "platform":platform.platform(),"sampleCount":9,"warmup":2,"runs":[]}
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"dist")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            report["chromium"]=browser.version
            for width,height in [(320,568),(390,844),(1440,900)]:
                for size in (120,1000):
                    ctx=browser.new_context(viewport={"width":width,"height":height})
                    page=ctx.new_page()
                    page.goto(f"http://127.0.0.1:{server.server_port}/",wait_until="networkidle")
                    history_before=page.evaluate("JSON.stringify(localStorage)")
                    times=page.evaluate(PROBE,{"size":size,"samples":9,"warmup":2})
                    probe=page.locator("#qa-level-scale")
                    probe.focus()
                    page.keyboard.press("End")
                    assert probe.input_value()==f"QA-{size:04}"
                    page.keyboard.press("Home")
                    assert probe.input_value()=="QA-0001"
                    assert page.locator("#levels option").count()==120
                    assert page.evaluate("JSON.stringify(localStorage)")==history_before
                    report["runs"].append({"width":width,"options":size,
                       "medianMilliseconds":median(times),"samplesMilliseconds":times})
                    ctx.close()
            browser.close()
        server.shutdown()
    print(json.dumps(report,ensure_ascii=False,indent=2))

if __name__=="__main__": run()
