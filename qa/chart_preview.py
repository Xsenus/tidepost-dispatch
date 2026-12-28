"""Check reversible course previews through both the chart and the pilot."""
import argparse
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler, open_contract


def check_page(page):
    def preview_count():
        return page.locator("#map [data-arrival]").count()

    def verify_preview(port, eta):
        assert page.locator(f'#map [data-pointed][data-port="{port}"]').count() == 1
        assert page.locator("#map [data-arrival]").text_content().strip() == "Такт " + str(eta)
        assert "на такте " + str(eta) in page.locator("#map svg").get_attribute("aria-label")
        assert not page.locator("#map [data-transfer]").count()
        assert not page.locator("#map [data-delivered]").count()
        assert not page.locator("#map [data-course]").count()

    open_contract(page, "TP-0001")
    assert page.locator('#map [data-goal][data-port="D"] [data-pennant] path').count() > 0
    initial = page.locator("#map svg").get_attribute("aria-label")
    for motion in ("reduce", "no-preference"):
        page.emulate_media(reduced_motion=motion)
        page.locator('#map [data-open][data-port="H"] text').hover()
        verify_preview("H", 1)
        page.locator("#clock").hover()
        assert not preview_count()
        assert page.locator("#map svg").get_attribute("aria-label") == initial
        counts = page.evaluate("""() => {
            const svg = document.querySelector('#map svg');
            const port = svg.querySelector('[data-port="H"]');
            const event = type => port.dispatchEvent(new PointerEvent(type,
                {bubbles:true, pointerType:'mouse'}));
            event('pointerover');
            const animations = [...svg.querySelectorAll('[data-approach], [data-time], [data-guide]')]
                .flatMap(layer => layer.getAnimations({subtree:true}));
            if (animations.some(a => a.effect.getComputedTiming().endTime > 400))
                throw Error('non-finite pointer animation');
            event('pointerout');
            return [animations.length, animations.filter(a => a.playState !== 'idle').length];
        }""")
        assert counts == ([0, 0] if motion == "reduce" else [3, 0]), counts
        assert page.locator("#move-0").input_value() == ""

    page.click("#pilot-toggle")
    page.locator('#pilot-routes [data-port="H"]').focus()
    verify_preview("H", 1)
    page.keyboard.press("Escape")
    assert not preview_count() and page.locator("#move-0").input_value() == ""
    page.locator('#map [data-port="H"] text').click()
    assert page.locator("#move-0").input_value() == "H"
    assert not preview_count()
    page.locator('#map [data-port="D"] text').hover()
    assert page.locator('#map [data-arrival="2"]').count() == 1
    assert not page.locator("#map [data-delivered]").count()
    page.locator("#rewind").click()
    assert not preview_count()

    open_contract(page, "TP-0002")
    page.select_option("#move-0", "H")
    page.locator("#row-1 button").first.click()
    page.locator('#map [data-port="D"] text').hover()
    assert not preview_count()
    open_contract(page, "TP-1000")
    page.locator("#map [data-open] text").first.hover()
    assert page.locator('#map [data-arrival="2"]').count() == 1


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
                print(f"PASS {width}×{height} hover, focus, rewind, arrival clock and reduced motion")
                page.close()
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    check(parser.parse_args().dist.resolve())
