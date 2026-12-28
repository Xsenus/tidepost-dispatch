"""Compare the old selector with the real chapter component, on fake option data only."""
import json
import shutil
import subprocess
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler

class ModuleHandler(Handler):
    extensions_map = {**Handler.extensions_map, '.mjs': 'text/javascript'}

PAGE = """<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/campaign.css"><title>Offline chooser benchmark</title>
</head><body><main><section id="fixture" class="top"></section></main>
<script type="module">
import {mountCampaignNavigation} from "/nav.mjs";
window.measure = ({kind, count, iterations, warmup}) => {
  const root=document.getElementById("fixture");
  const records=Array.from({length:count},(_,i)=>({
    id:"QA-"+String(i+1).padStart(4,"0"),
    title:"Тестовое имя для оценки полного обновления длинного списка",
  }));
  const group=id=>({number:String(Math.floor((Number(id.slice(3))-1)/8)+1).padStart(2,"0"),name:"Глава проверки"});
  const initial=records[0].id;
  let host, chapter, contract, note, nav, opened=initial, selected, completed;
  function label(prefix) {
    const l=document.createElement("label"); l.className="selectbox"; l.textContent=prefix;
    const select=document.createElement("select"); l.append(select); host.append(l);
    return select;
  }
  function reset(){
    root.replaceChildren();
    host=document.createElement("div"); host.className="catalog-navigation";
    const title=document.createElement("h1"); title.textContent="Проверка списка";
    root.append(title,host);
    if(kind==="new") chapter=label("Глава");
    contract=label("Контракт");
    note=document.createElement("p");host.append(note);
    opened=initial; completed=new Set();
  }
  function oldUpdate(id) {
    contract.replaceChildren(...records.map((item,i)=>new Option(
      i+1+". "+item.title+(completed.has(item.id)?" ✓":""),item.id)));
    contract.value=id;
  }
  function start(){
    if(kind==="old") oldUpdate(initial);
    else nav=mountCampaignNavigation(chapter,contract,note,records,group,initial,
      (id)=>completed.has(id),(id)=>{opened=id;});
  }
  function change(id){
    if(kind==="old"){oldUpdate(id); opened=id;}
    else {
      const num=group(id).number;
      if(chapter.value!==num){
        chapter.value=num; chapter.dispatchEvent(new Event("change"));
        if(contract.value!=="" || opened===id) throw Error("browse changed active contract");
      }
      contract.value=id;contract.dispatchEvent(new Event("change"));
    }
  }
  function inspect(){
    const box=contract.getBoundingClientRect();
    if(box.right>innerWidth+.5||document.documentElement.scrollWidth>innerWidth)
      throw Error("chooser overflow");
    if(contract.value!==opened) throw Error("chooser lost selection");
    if(kind==="new"&&contract.options.length>9) throw Error("chapter went over 8 contracts");
  }
  const run=(phase)=>{
    const times=[];
    if(phase!=="mount"){reset();start();inspect();}
    for(let i=0;i<iterations+warmup;i++){
      if(phase==="mount")reset();
      const target=records[i%2?8:count-1].id;
      const t=performance.now();
      if(phase==="mount")start();
      if(phase==="jump_and_open")change(target);
      // On a planner redraw (e.g. switching boats) the old game called updateList; the new game
      // does not interact with either selector. The same layout check follows.
      if(phase==="unchanged_redraw"&&kind==="old") oldUpdate(opened);
      inspect();
      if(i>=warmup)times.push(+(performance.now()-t).toFixed(3));
    }
    const sorted=[...times].sort((a,b)=>a-b);
    return {medianMs:sorted[Math.floor(sorted.length/2)],
      p95Ms:sorted[Math.ceil(.95*sorted.length)-1],samples:times};
  };
  return Object.fromEntries(["mount","jump_and_open","unchanged_redraw"].map(x=>[x,run(x)]));
};
</script></body></html>"""

def check():
    css=next((ROOT/"dist/assets").glob("index-*.css"))
    with TemporaryDirectory(prefix="tidepost-nav-bench-") as scratch:
        path=Path(scratch)
        subprocess.run(["node","-e",
            "const fs=require('node:fs'),ts=require('typescript');"
            "fs.writeFileSync(process.argv[2],ts.transpileModule(fs.readFileSync(process.argv[1],'utf8'),"
            "{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText)",
            str(ROOT/"src/campaign-nav.ts"),str(path/"nav.mjs")],cwd=ROOT,check=True)
        (path/"index.html").write_text(PAGE,encoding="utf8")
        shutil.copyfile(css,path/"campaign.css")
        with ThreadingHTTPServer(("127.0.0.1",0),partial(ModuleHandler,directory=path)) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            base=f"http://127.0.0.1:{server.server_port}/"
            report={"scope":"DOM chooser only; native menu, game render and saves not timed",
                    "warmup":3,"samplesPerSeries":31,"runs":[]}
            with sync_playwright() as pw:
                browser=pw.chromium.launch()
                report["chromium"]=browser.version
                for width,height in [(320,568),(390,844),(1440,900)]:
                    for count in [120,1000]:
                        page=browser.new_page(viewport={"width":width,"height":height})
                        errors=[]
                        page.on("pageerror",lambda error:errors.append(str(error)))
                        page.on("console",lambda msg:errors.append(msg.text) if msg.type=="error" else None)
                        page.goto(base,wait_until="networkidle")
                        assert not errors, errors
                        page.wait_for_function("typeof window.measure==='function'")
                        modes=("old","new") if width!=390 else ("new","old")
                        data={mode:page.evaluate("window.measure",{"kind":mode,"count":count,
                            "iterations":31,"warmup":3}) for mode in modes}
                        report["runs"].append({"width":width,"count":count,**data})
                        page.close()
                browser.close()
            server.shutdown()
    print(json.dumps(report,indent=2))

if __name__=="__main__": check()
