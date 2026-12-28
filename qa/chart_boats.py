"""Check the moving rig, wash and mooring lines in Chromium without wall-clock waits."""
import argparse
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler, open_contract


def check_page(page, capture=None):
    open_contract(page, "TP-0017")
    page.select_option("#move-0", "H")
    page.locator("#boats button").nth(2).click()
    page.select_option("#move-0", "H")
    for motion, speed in [("reduce", 1), ("no-preference", 1), ("no-preference", 2)]:
        page.emulate_media(reduced_motion=motion)
        page.click("#rewind")
        if not page.locator("#speed").text_content().startswith(str(speed)):
            page.click("#speed")
        info = page.evaluate("""() => {
            const svg = document.querySelector("#map svg");
            const symbol = svg.querySelector("#fleet-C-body");
            document.querySelector("#step").click();
            if (!symbol || symbol !== svg.querySelector("#fleet-C-body")) throw Error("rebuilt rig");
            const details = {};
            for (const hull of svg.querySelectorAll("[data-boat]")) {
                const id = hull.dataset.boat;
                const duration = hull.getAnimations()[0]?.effect.getTiming().duration ?? 0;
                const animations = hull.getAnimations({subtree:true});
                const seek = u => animations.forEach(a => {
                    a.pause(); a.currentTime = u * duration;
                });
                const part = name => hull.querySelector("[data-" + name + "]");
                const opacity = name => Number(getComputedStyle(part(name)).opacity);
                const motion = name => part(name).getAnimations().length;
                seek(.51);
                const sails = new DOMMatrix(getComputedStyle(part("sails")).transform).a;
                const mid = [opacity("wake"), opacity("spray"), opacity("moor")];
                const cloth = ["sails", "burgee", "spray"].map(motion);
                seek(1.13);
                const end = [opacity("wake"), opacity("spray"), opacity("moor")];
                seek(.51);
                details[id] = {duration, mid, cloth, sails, end};
            }
            return details;
        }""")
        assert sorted(info) == ["A", "B", "C"]
        for boat, data in info.items():
            moving = boat != "B" and motion != "reduce"
            full = moving and speed == 1
            assert data["duration"] == (320 // speed if moving else 0), info
            assert data["cloth"] == [int(full)] * 3, info
            assert (data["sails"] > 1) == full, info
            wake, spray, line = data["mid"]
            assert (wake > .3) == moving and (spray > .7) == full, info
            assert line == int(not moving), info
            assert data["end"][:2] == [0, 0] and data["end"][2] > .95, info
        if capture and motion != "reduce" and speed == 1:
            page.locator("#map svg").screenshot(path=capture)
        page.click("#rewind")
        assert not page.locator("#map svg").evaluate("el => el.getAnimations({subtree:true}).length")


def check(dist, captures=None):
    if captures:
        captures.mkdir(parents=True, exist_ok=True)
    assert (dist / "index.html").exists()
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for width, height in ((320, 568), (1440, 900)):
                page = browser.new_page(viewport={"width": width, "height": height})
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.goto(f"http://127.0.0.1:{server.server_port}", wait_until="networkidle")
                check_page(page, captures / f"sailing-{width}.png" if captures else None)
                assert not errors, errors
                print(f"PASS {width}×{height} rigging, wash, landing, rewind, reduced motion, 1× and 2×")
                page.close()
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--captures", type=Path)
    args = parser.parse_args()
    check(args.dist.resolve(), args.captures)
