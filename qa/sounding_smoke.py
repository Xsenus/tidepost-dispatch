"""Plan every voyage through the sounding dialog in Chromium, starting with no saves."""
import argparse
from functools import partial
from pathlib import Path

from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources


PLAN = """({start, end, mode}) => {
  const el=id=>document.getElementById(id);
  const set=(id,value)=>{
    const field=el(id);
    if (field.value === value) return;
    field.value=value;
    if (field.value !== value) throw Error("Missing " + id + " " + value);
    field.dispatchEvent(new Event("change",{bubbles:true}));
  };
  const tap=id=>el(id).click();
  const results=[];
  for (let i=start;i<end;i++) {
    if (mode) set("storm-picker",String(i));
    else {
      set("chapters",String(Math.floor(i / 8)+1).padStart(2,"0"));
      set("levels","TP-"+String(i+1).padStart(4,"0"));
    }
    const host=el(mode?"storm-map":"map");
    const original=host.querySelector("svg");
    const counter=el(mode?"storm-score":"progress");
    const key=(mode||"campaign")+" "+(i+1);
    const value=n=>n+" / "+(mode==="beacon"?40:mode?32:1000);
    if (counter.textContent!==value(i)) throw Error(key+" pre-existing score");
    tap(mode?"storm-sounding":"sounding-open");
    const map=el("sound-map").querySelector("svg");
    if (!map || host.firstChild || !el("soundings").open ||
        !!map.querySelector("[data-barrier]") !== (mode==="storm"))
      throw Error(key+" missing chart");
    let n=0;
    while (el("sound-run").hidden) {
      const picked=document.querySelector("#sound-options [aria-pressed=true]");
      if (picked?.dataset.safe!=="true" || el("sound-apply").disabled || el("sound-apply").hidden || ++n>36)
        throw Error([key,"no progress",el("sound-time").textContent,el("sound-course").textContent,el("sound-summary").textContent].join(" "));
      tap("sound-apply");
      if (map.parentNode!==el("sound-map") || counter.textContent!==value(i))
        throw Error(key+" preview changed scene or score");
    }
    tap("sound-close");
    if (host.querySelector("svg")!==original || el("sound-map").firstChild) throw Error(key+" restore");
    const step=mode?"storm-step":"step";
    let t=0;
    while (!el(step).disabled && t<12) {tap(step);t++}
    if (counter.textContent!==value(i+1) || !el(mode?"storm-result":"result").classList.contains("win"))
      throw Error(key+" missing delivery");
    results.push([n,t]);
  }
  return results;
}"""


def check(dist, channel):
    with sandbox_resources(partial(Handler, directory=dist), channel) as (url, browser, context):
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url, timeout=90000)
        for mode, entry, length in [("beacon", "beacon-open", 40), ("storm", "storm-open", 32),
                                    ("home", "return-open", 32), ("", "", 1000)]:
            if entry:
                page.locator("#" + entry).click()
            counts = []
            for start in range(0, length, 10):
                end = min(start+10, length)
                counts.extend(page.evaluate(PLAN, {"start": start, "end": end, "mode": mode}))
                if end % 100 == 0 or end == length:
                    print(mode or "campaign", end, "voyages", sum(c[0] for c in counts), "orders",
                          sum(c[1] for c in counts), "steps", flush=True)
                assert not errors, errors
            assert len(counts) == length
            if entry:
                page.locator("#storm-close").click()
        page.reload()
        for key, total in [("progress", 1000), ("watch-total", 32), ("return-total", 32), ("beacon-total", 40)]:
            assert page.locator("#" + key).inner_text() == f"{total} / {total}"
        assert not errors, errors
        print("PASS 1104 independently planned and played voyages, stamps intact after reload")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel")
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel)
