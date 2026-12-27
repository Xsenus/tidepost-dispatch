"""Check coastal wildlife without sleeping through a step."""
import argparse
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler, open_contract


def check_page(page):
    open_contract(page, "TP-0001")
    for mode in ("reduce", "no-preference"):
        page.emulate_media(reduced_motion=mode)
        for speed in (1, 2):
            species = page.evaluate("""([speed,motion]) => {
                const get = id => document.getElementById(id);
                if (!get("speed").textContent.startsWith(String(speed))) get("speed").click();
                const picker = get("chapters"), animals = new Set();
                for (let i = 8; i; i--) {
                    picker.value = String(i).padStart(2, "0");
                    picker.dispatchEvent(new Event("change", {bubbles: true}));
                    const levels = get("levels");
                    levels.value = "TP-" + String((i - 1) * 8 + 1).padStart(4, "0");
                    levels.dispatchEvent(new Event("change", {bubbles: true}));
                    const animal = get("map").querySelector("[data-fauna]");
                    const name = animal.dataset.fauna;
                    animals.add(name);
                    const animations = () => animal.getAnimations({subtree:true});
                    if (animal.getAttribute("opacity") !== "1" || !animal.querySelector("use").getBBox().width)
                        throw Error("no animal " + name);
                    if (animations().length !== (motion ? 3 : 0)) throw Error("intro " + name + animations().length);
                    get("step").click();
                    const effects = animations();
                    if (!animal.isConnected || effects.length !== (motion ? speed === 1 ? 3 : 1 : 0))
                        throw Error("step " + name + " " + speed + "x " + effects.length);
                    for (const effect of effects) {
                        const timing = effect.effect.getTiming();
                        if (timing.iterations !== 1 || timing.duration !== 400 / speed) throw Error("timing " + name);
                        effect.pause();
                        effect.currentTime = timing.duration / 2;
                        if (getComputedStyle(effect.effect.target).transform === "none" && Number(getComputedStyle(effect.effect.target).opacity) === 1) throw Error("static " + name);
                    }
                    get("rewind").click();
                    if (animations().length) throw Error("rewind " + name);
                }
                return animals.size;
            }""", [speed, mode != "reduce"])
            assert species == 8


def check(dist):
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
                check_page(page)
                assert not errors, errors
                print(f"PASS {width}×{height} 8 marine scenes, rewind, reduced motion, 1× and 2×")
                page.close()
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    check(parser.parse_args().dist.resolve())
