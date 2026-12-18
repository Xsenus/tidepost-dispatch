"""Check the latest fixed campaign contracts at 320 CSS pixels after npm run build.

This is a layout-only smoke, independent of the 390/1440 full campaign replay.
Use --first/--last to pin a particular subset and --dist for a prior build.
"""

import argparse
import json
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

from browser_smoke import ROOT, Handler, open_contract


def check(dist, first, last):
    assert (dist / "index.html").is_file(), dist
    entries = json.loads((ROOT / "qa/catalog.json").read_text(encoding="utf-8"))["levels"]
    ids = [e["id"] for e in entries][first - 1:last]
    assert ids == [f"TP-{n:04}" for n in range(first, last + 1)], ids
    selector = (
        "#title,#chapters,#levels,#boats button,#rows select,"
        "#run,#step,#rewind,#hint,#sound"
    )
    layout = """selector => {
      const between = (r,a,b) => r.left>=a-.5 && r.right<=b+.5;
      const bad = [];
      for (const el of document.querySelectorAll(selector)) {
        const r = el.getBoundingClientRect();
        let fit = r.width>0 && r.height>0 && between(r,0,innerWidth);
        for (let node=el.parentElement; fit && node && node!==document.body; node=node.parentElement) {
          if (getComputedStyle(node).overflowX==="visible") continue;
          const x=node.getBoundingClientRect().left+node.clientLeft;
          fit=between(r,x,x+node.clientWidth);
        }
        if (!fit) bad.push({id:el.id, tag:el.tagName, left:r.left, right:r.right});
      }
      return {viewport:innerWidth, page:document.documentElement.scrollWidth, bad};
    }"""
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        failures = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": 320, "height": 568}, reduced_motion="reduce")
            page.goto(f"http://127.0.0.1:{server.server_port}", wait_until="networkidle")
            page.evaluate("document.fonts.ready")
            for cid in ids:
                open_contract(page, cid)
                expect(page.locator("#title")).to_be_visible()
                for step in ("initial", "hint"):
                    if step == "hint":
                        page.locator("#hint").click()
                        expect(page.locator("#advice")).to_be_visible()
                    proof = page.evaluate(layout, selector)
                    if proof["page"] > 320 or proof["viewport"] != 320 or proof["bad"]:
                        failures.append((cid, step, proof))
            browser.close()
        server.shutdown()
        assert not failures, failures
        print(f"PASS 320×568: {len(ids)} contracts (TP-{first:04}–{last:04}), unclipped title, controls and hints")


if __name__ == "__main__":
    manifest = json.loads((ROOT / "qa/catalog.json").read_text(encoding="utf-8"))
    count = len(manifest["levels"])
    parser = argparse.ArgumentParser()
    parser.add_argument("--first", type=int, default=max(1, count - 23))
    parser.add_argument("--last", type=int, default=count)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    if not 1 <= args.first <= args.last <= count:
        parser.error("contract range is outside the fixed catalog")
    check(args.dist.resolve(), args.first, args.last)
