"""Run after npm run build; isolated Chromium, temporary loopback, synthetic saves."""
import json
import os
import re
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from browser_smoke import Handler, ROOT, open_contract


def saved(page):
    return page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")


def capture_viewport_corrections(page):
    return page.evaluate_handle(
        """() => {
            const scrollBy = window.scrollBy;
            const calls = [];
            window.scrollBy = (options, ...rest) => {
                const before = window.scrollY;
                scrollBy.call(window, options, ...rest);
                calls.push({
                    delta: options.top, behavior: options.behavior,
                    actual: window.scrollY - before,
                });
            };
            return async () => {
                await new Promise(resolve =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)));
                window.scrollBy = scrollBy;
                return calls;
            };
        }"""
    )


def check_viewport_corrections(probe, direction):
    calls = probe.evaluate("finish => finish()")
    probe.dispose()
    if not calls and not direction:
        return
    assert len(calls) == 1, calls
    call = calls[0]
    delta, behavior, actual = call["delta"], call["behavior"], call["actual"]
    # Scroll anchoring can leave a one-pixel fractional correction at high DPI.
    assert (delta * direction > 0 if direction else abs(delta) == 1), calls
    assert delta % 1 == 0 and actual == delta, calls
    assert behavior == "instant", calls


def focused_with_clearance(page, target):
    element = page.locator(target)
    expect(element).to_be_focused()
    expect(element).to_have_class(re.compile(r"\bresult-focus\b"))
    assert element.evaluate(
        """el => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return r.top >= 12.5 && r.left >= 12.5 &&
              r.right <= innerWidth - 12.5 && r.bottom <= innerHeight - 12.5 &&
              parseFloat(s.outlineWidth) >= 3 && s.outlineStyle === 'solid' &&
              parseFloat(s.scrollMarginTop) >= 13;
        }"""
    ), (target, element.bounding_box())


def replay(page, record, *, through_keyboard=False):
    for boat, moves in record["replay"].items():
        page.locator("#boats button").filter(has_text=f"{boat} ·").click()
        for tick, dest in enumerate(moves):
            if dest:
                page.locator(f"#move-{tick}").select_option(dest)
    for _ in range(record["deliveryTick"]):
        button = page.locator("#step")
        if through_keyboard:
            button.press("Enter")
        else:
            button.click()
    expect(page.locator("#result")).to_have_class(re.compile(r"\bwin\b"))


def check_view(browser, base, records, width, height):
    with browser.new_context(
        viewport={"width": width, "height": height},
        has_touch=width < 600,
        reduced_motion="reduce",
    ) as context:
        page = context.new_page()
        issues, requests = [], []
        page.on("pageerror", lambda value: issues.append(str(value)))
        page.on("request", lambda request: requests.append(request.url))
        page.goto(base + "/index.html", wait_until="domcontentloaded")
        expect(page.locator("#levels")).to_have_value("TP-0001")
        assert page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
        win_scroll = capture_viewport_corrections(page)
        replay(page, records["TP-0001"], through_keyboard=True)
        focused_with_clearance(page, "#next-contract")
        check_viewport_corrections(win_scroll, 1 if width == 320 else 0)
        before = json.loads(saved(page))["entries"]["TP-0001"]
        assert before["completed"]
        title_scroll = capture_viewport_corrections(page)
        page.keyboard.press("Enter")
        expect(page.locator("#levels")).to_have_value("TP-0002")
        focused_with_clearance(page, "#title")
        check_viewport_corrections(title_scroll, -1 if width < 600 else 0)
        assert json.loads(saved(page))["entries"]["TP-0001"] == before

        page.locator("#move-0").select_option(label="→ Береста")
        page.locator("#move-1").select_option(label="→ Маяк")
        page.locator("#step").press("Enter")
        page.locator("#step").press("Enter")
        expect(page.locator("#result")).to_have_class("bad")
        focused_with_clearance(page, "#review-error")
        expect(page.locator("#review-error")).to_have_text("К такту ошибки")
        before = saved(page)
        phase = page.locator("#result").inner_text()
        page.keyboard.press("Enter")
        focused_with_clearance(page, "#move-1")
        assert saved(page) == before
        assert page.locator("#result").inner_text() == phase
        page.locator("#move-1").select_option("")
        page.locator("#move-2").select_option(label="→ Маяк")
        for _ in range(3):
            page.locator("#step").press("Enter")
        expect(page.locator("#result")).to_have_class(re.compile(r"\bwin\b"))
        before = saved(page)
        page.reload(wait_until="domcontentloaded")
        expect(page.locator("#levels")).to_have_value("TP-0002")
        expect(page.locator("#levels option:checked")).to_contain_text("✓")
        expect(page.locator("#result-actions")).to_be_hidden()
        assert saved(page) == before

        open_contract(page, "TP-0001")
        page.locator("#move-0").select_option("")
        page.locator("#move-1").select_option("")
        page.locator("#step").press("Enter")
        page.locator("#step").press("Enter")
        expect(page.locator("#result")).to_contain_text("не прибыло к указанному сроку")
        focused_with_clearance(page, "#review-error")
        expect(page.locator("#review-error")).to_have_text("Проверить расписание до срока")
        before = saved(page)
        page.keyboard.press("Enter")
        focused_with_clearance(page, "#move-0")
        assert saved(page) == before

        open_contract(page, "TP-0005")
        page.locator("#move-0").select_option(label="→ Береста")
        page.locator("#boats button").filter(has_text="B ·").click()
        page.locator("#move-1").select_option(label="→ Маяк")
        page.locator("#boats button").filter(has_text="A ·").click()
        page.locator("#step").press("Enter")
        page.locator("#step").press("Enter")
        expect(page.locator("#result")).to_contain_text("не готово к пересадке")
        before = saved(page)
        focused_with_clearance(page, "#review-error")
        page.keyboard.press("Enter")
        expect(page.locator("#boats button[aria-pressed=true]")).to_contain_text("B ·")
        focused_with_clearance(page, "#move-1")
        assert saved(page) == before

        open_contract(page, "TP-0003")
        page.locator("#move-0").select_option(label="→ Южная")
        page.locator("#move-2").select_option(label="→ Маяк")
        page.locator("#run").click()
        page.locator("#hint").focus()
        expect(page.locator("#result")).to_have_class(re.compile(r"\bwin\b"))
        expect(page.locator("#next-contract")).to_be_visible()
        expect(page.locator("#hint")).to_be_focused()

        open_contract(page, "TP-0008")
        # Browsing chapter 03 is not an open; the progression button tracks the active contract.
        page.locator("#chapters").select_option("03")
        replay(page, records["TP-0008"])
        expect(page.locator("#catalog-note")).to_contain_text("Открыт контракт 0008")
        focused_with_clearance(page, "#next-contract")
        if width < 600:
            page.locator("#next-contract").tap()
        else:
            page.keyboard.press("Enter")
        expect(page.locator("#chapters")).to_have_value("02")
        expect(page.locator("#levels")).to_have_value("TP-0009")
        focused_with_clearance(page, "#title")

        last = list(records)[-1]
        open_contract(page, last)
        replay(page, records[last], through_keyboard=True)
        expect(page.locator("#next-contract")).to_be_hidden()
        focused_with_clearance(page, "#result")
        before = saved(page)
        page.reload(wait_until="domcontentloaded")
        expect(page.locator("#levels")).to_have_value(last)
        expect(page.locator("#next-contract")).to_be_hidden()
        assert saved(page) == before
        assert all(urlsplit(x).netloc == urlsplit(base).netloc for x in requests)
        assert not issues, issues
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        print(f"PASS {width}×{height}: next, controls focus, error recovery, V2, chapter boundary, last contract")


def check():
    records = {
        x["id"]: x
        for x in json.loads((ROOT / "qa" / "catalog.json").read_bytes())["levels"]
    }
    with ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Handler, directory=ROOT / "dist")
    ) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            base = f"http://127.0.0.1:{server.server_port}"
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel=os.getenv("PLAYWRIGHT_CHANNEL"), args=["--no-proxy-server"])
                try:
                    for width, height in [(320, 568), (390, 844), (1440, 900)]:
                        check_view(browser, base, records, width, height)
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    check()
