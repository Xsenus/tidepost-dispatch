"""Check daylight continuity and the return-post sky without sleeping through a step."""
import argparse
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler, open_contract


def check_page(page):
    open_contract(page, "TP-0001")
    page.select_option("#move-0", "H")
    page.select_option("#move-1", "D")
    for mode in ("reduce", "no-preference"):
        page.emulate_media(reduced_motion=mode)
        motion = mode != "reduce"
        for speed in (1, 2):
            info = page.evaluate("""speed => {
                const get = id => document.getElementById(id);
                get("rewind").click();
                if (!get("speed").textContent.startsWith(String(speed))) get("speed").click();
                const svg = get("map").querySelector("svg");
                const sky = svg.querySelector("[data-daylight]");
                const layer = key => svg.querySelector('[data-light="' + key + '"]');
                const sun = layer("sun");
                const x = () => new DOMMatrix(getComputedStyle(sun).transform).e;
                const snapshot = () => [sky.dataset.daylight, x(), Number(layer("lamps").getAttribute("opacity"))];
                const start = snapshot();
                get("step").click();
                const arc = sun.getAnimations()[0];
                const duration = arc?.effect.getTiming().duration ?? 0;
                if (arc) { arc.pause(); arc.currentTime = duration * .5; }
                const middle = x();
                if (arc) arc.finish();
                const day = snapshot();
                get("step").click();
                const setting = sun.getAnimations()[0];
                if (setting) setting.finish();
                const end = snapshot();
                get("rewind").click();
                return {start, middle, day, end, duration, rewind: snapshot(),
                    stopped: !svg.getAnimations({subtree:true}).length, reused: sun === layer("sun") &&
                    svg === get("map").querySelector("svg") && sky === svg.querySelector("[data-daylight]")};
            }""", speed)
            assert info["duration"] == (320 // speed if motion else 0), info
            assert info["start"] == info["rewind"] and info["stopped"] and info["reused"], info
            a, b, c = [info[key] for key in ("start", "day", "end")]
            assert [a[0], b[0], c[0]] == ["рассвет", "день", "сумерки"], info
            assert a[1] < b[1] < c[1] and b[2] < a[2] < c[2], info
            if motion:
                assert a[1] < info["middle"] < b[1], info
            else:
                assert info["middle"] == b[1], info

        count = page.evaluate("""motion => {
            const get = id => document.getElementById(id);
            const light = () => get("storm-map").querySelector('[data-light="near"]');
            get("return-open").click();
            const picker = get("storm-picker");
            const total = picker.options.length;
            for (let i = 0; i < total; i++) {
                picker.value = String(i);
                picker.dispatchEvent(new Event("change", {bubbles:true}));
                const svg = get("storm-map").querySelector("svg[data-homeward]");
                const lanterns = light();
                if (!svg || !lanterns || !lanterns.children.length || svg.querySelector("[data-barrier]"))
                    throw Error("wrong return chart " + i);
                const begin = lanterns.getAttribute("transform");
                get("storm-step").click();
                if (light() !== lanterns || light().getAnimations().length !== Number(motion) ||
                    light().getAttribute("transform") === begin) throw Error("wrong lift " + i);
                get("storm-back").click();
                if (light().getAttribute("transform") !== begin || svg.getAnimations({subtree:true}).length)
                    throw Error("failed rewind " + i);
            }
            get("storm-close").click();
            get("storm-open").click();
            if (light() || !get("storm-map").querySelector("[data-barrier]")) throw Error("leaked lanterns");
            get("storm-close").click();
            if (get("map").querySelector("[data-lanterns]")) throw Error("leaked into campaign");
            return total;
        }""", motion)
        assert count == 32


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
                print(f"PASS {width}×{height} daylight, 32 lantern ascents, rewind, reduced motion, 1× and 2×")
                page.close()
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    check(parser.parse_args().dist.resolve())
