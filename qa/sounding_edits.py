"""Exercise the compiled sounding editor with real pointer, touch and keyboard input."""
import argparse
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


def storage(page):
    return page.evaluate("Object.fromEntries(Object.entries(localStorage))")


def open_pilot(page, control="#sounding-open"):
    page.locator(control).press("Enter")
    expect(page.locator("#soundings")).to_be_visible()
    expect(page.locator("#sound-close")).to_be_focused()
    expect(page.locator("#sound-map svg")).to_have_count(1)
    expect(page.locator("#map svg, #storm-map svg")).to_have_count(0)
    assert page.locator("#soundings").evaluate("el => el.scrollWidth <= el.clientWidth")


def close_pilot(page, target="#map"):
    before = storage(page)
    page.keyboard.press("Escape")
    expect(page.locator("#soundings")).to_be_hidden()
    expect(page.locator("#sound-map svg")).to_have_count(0)
    expect(page.locator(target + " svg")).to_have_count(1)
    assert storage(page) == before, "closing the preview wrote to a save"


def visible_controls(page):
    # Playwright normally scrolls before a tap. Check actual hit testing first
    # to catch clipped controls and text behind the confirmation button.
    clipped = page.locator("""
        #sound-map, #soundings button:visible, #sound-seek, #sound-goal,
        #sound-course, #sound-summary, #sound-reason
    """).evaluate_all("""els => els.flatMap(el => {
        const r = el.getBoundingClientRect();
        const small = el.matches('button,input') && (r.width < 44 || r.height < 44);
        const hidden = [r.left + 5, r.right - 5].some(x =>
            [r.top + 5, r.bottom - 5].some(y => !el.contains(document.elementFromPoint(x, y))));
        return small || hidden ? [el.id || el.textContent] : [];
    })""")
    assert not clipped, (page.viewport_size, clipped)
    assert page.locator("#soundings").evaluate("el => !el.scrollTop && el.scrollWidth <= el.clientWidth")


def phone_rotation(page):
    get = page.locator
    open_contract(page, "TP-0014")
    original = storage(page)
    open_pilot(page)
    visible_controls(page)
    get('#sound-map [data-open][data-port="S"] text').tap()
    for width, height in [(568, 320), (390, 844), (844, 390), (480, 320), (320, 568)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(get('#sound-options [data-port="S"]')).to_have_attribute("aria-pressed", "true")
        expect(get("#sound-apply")).to_be_disabled()
        visible_controls(page)
    assert storage(page) == original
    get('#sound-options [data-port="K"]').tap()
    get("#sound-apply").tap()
    expect(get("#sound-time")).to_contain_text("Такт 1")
    visible_controls(page)
    get("#sound-undo").tap()
    expect(get("#move-0")).to_have_value("")
    visible_controls(page)
    close_pilot(page)

    for contract, count in [("TP-0266", 5), ("TP-0328", 3)]:
        open_contract(page, contract)
        open_pilot(page)
        expect(get("#sound-options button")).to_have_count(count)
        for width, height in [(568, 320), (320, 568)]:
            page.set_viewport_size({"width": width, "height": height})
            visible_controls(page)
        close_pilot(page)
    print("PASS touch rotation, chart, choice, confirmation, undo and dense forecasts")


def compare_and_repair(page, touch):
    get = page.locator
    open_contract(page, "TP-0014")
    original = storage(page)
    open_pilot(page)
    expect(get('#sound-options [data-port="K"]')).to_have_attribute("data-safe", "true")
    # A real open channel can still lose the relay. Choose it on the actual chart.
    risk = get('#sound-map [data-open][data-port="S"] text')
    if touch:
        risk.tap()
    else:
        risk.click()
    expect(get('#sound-options [data-port="S"]')).to_have_attribute("aria-pressed", "true")
    expect(get("#sound-summary")).to_contain_text("Нет пути")
    expect(get("#sound-apply")).to_be_disabled()
    get('#sound-options [data-port="K"]').press("Enter")
    expect(get("#sound-summary")).to_contain_text("1 вариант")
    expect(get("#sound-reason")).to_contain_text("такт 4")
    expect(get("#sound-apply")).to_be_enabled()
    get('#sound-options [data-port=""]').press("Space")
    expect(get("#sound-apply")).to_be_disabled()
    get("#sound-help summary").press("Enter")
    expect(get("#sound-help p").first).to_be_visible()
    get("#sound-seek").press("ArrowRight")
    expect(get("#sound-time")).to_contain_text("Такт 1")
    get("#sound-seek").press("Home")
    expect(get("#sound-prev")).to_be_disabled()
    get("#sound-fleet button").nth(1).press("Enter")
    expect(get("#sound-goal")).to_contain_text("Крачка")
    expect(get("#sound-fleet button").nth(1)).to_have_attribute("aria-pressed", "true")
    close_pilot(page)
    assert storage(page) == original
    expect(get("#move-0")).to_have_value("")

    # Now actually place that bad order in the ordinary editor. Seek to the
    # failure, edit the earlier decision and reuse the ordinary undo stack.
    page.select_option("#move-0", "S")
    open_pilot(page)
    get("#sound-seek").press("End")
    expect(get("#sound-summary")).to_contain_text("Вернитесь на такт 0")
    expect(get("#sound-next")).to_be_disabled()
    get("#sound-apply").press("Enter")
    expect(get("#move-0")).to_have_value("K")
    get("#sound-undo").press("Space")
    expect(get("#move-0")).to_have_value("S")
    close_pilot(page)
    expect(get("#redo")).to_be_enabled()
    get("#redo").click()
    expect(get("#move-0")).to_have_value("K")
    page.reload()
    expect(get("#levels")).to_have_value("TP-0014")
    expect(get("#move-0")).to_have_value("K")
    expect(get("#progress")).to_have_text("0 / 1000")


def relay(page):
    get = page.locator
    open_contract(page, "TP-0005")
    open_pilot(page)
    get("#sound-fleet button").nth(1).click()
    get("#sound-next").click()
    expect(get("#sound-apply")).to_contain_text("Чайка")
    expect(get("#sound-summary")).to_contain_text("такт 0")
    get("#sound-apply").click()
    expect(get("#sound-goal")).to_contain_text("Крачка")
    expect(get("#sound-time")).to_contain_text("Такт 2")
    get("#sound-apply").press("Enter")
    expect(get("#sound-run")).to_be_visible()
    close_pilot(page)
    # Reopening the finished draft must not award a stamp.
    page.reload()
    expect(get("#progress")).to_have_text("0 / 1000")
    open_pilot(page)
    expect(get("#sound-run")).to_be_visible()
    close_pilot(page)


def stray_order(page):
    get = page.locator
    # A move during a two-tick crossing, then a move from an already
    # delivered boat while the other boat still needs the letter.
    for contract, first, message in [
        ("TP-0003", "S", "во время перехода"),
        ("TP-0005", "H", "после доставки"),
    ]:
        open_contract(page, contract)
        page.select_option("#move-0", first)
        page.select_option("#move-1", "D")
        open_pilot(page)
        get("#sound-seek").press("End")
        expect(get("#sound-summary")).to_contain_text(message)
        expect(get("#sound-apply")).to_have_text("Убрать приказ")
        get("#sound-apply").click()
        expect(get("#move-1")).to_have_value("")
        if contract == "TP-0003":
            expect(get("#sound-time")).to_contain_text("Такт 2")
            get("#sound-apply").click()
        expect(get("#sound-run")).to_be_visible()
        close_pilot(page)


def bridge(page):
    get = page.locator
    open_contract(page, "TP-0001")
    get("#bridge-toggle").click()
    open_pilot(page, "#bridge #sounding-open")
    get("#sound-next").press("Enter")
    expect(get("#sound-apply")).to_contain_text("Исправить")
    get("#sound-apply").press("Enter")
    expect(get("#sound-apply")).to_be_focused()
    page.keyboard.press("Enter")
    expect(get("#sound-run")).to_be_focused()
    expect(get("#progress")).to_have_text("0 / 1000")
    page.keyboard.press("Enter")
    expect(get("#soundings")).to_be_hidden()
    expect(get("#bridge #map svg")).to_have_count(1)
    expect(get("#bridge-result")).to_be_visible(timeout=10000)
    expect(get("#progress")).to_have_text("1 / 1000")
    get("#bridge-review").click()
    expect(get("#sounding-open")).to_be_hidden()
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    expect(get("#bridge")).to_be_hidden()
    expect(get("#chart-panel #map svg")).to_have_count(1)
    page.reload()
    expect(get("#progress")).to_have_text("1 / 1000")


def extra_series(page, homeward):
    get = page.locator
    entry = "#return-open" if homeward else "#storm-open"
    tally = "#return-total" if homeward else "#watch-total"
    prefix = "tidepost.home." if homeward else "tidepost.watch."
    original = storage(page)
    get(entry).click()
    open_pilot(page, "#storm-sounding")
    expect(get("#sound-label")).to_contain_text("Обратная почта" if homeward else "Вахта")
    expect(get("#sound-map [data-barrier]")).to_have_count(0 if homeward else 1)
    close_pilot(page, "#storm-map")
    expect(get("#storm-room")).to_be_visible()
    assert storage(page) == original
    open_pilot(page, "#storm-sounding")
    for _ in range(5):
        if get("#sound-run").is_visible():
            break
        get("#sound-apply").click()
    expect(get("#sound-run")).to_be_visible()
    expect(get(tally)).to_have_text("0 / 32")
    get("#sound-undo").click()
    expect(get("#sound-run")).to_be_hidden()
    close_pilot(page, "#storm-map")
    get("#storm-redo").click()
    open_pilot(page, "#storm-sounding")
    expect(get("#sound-run")).to_be_visible()
    get("#sound-run").click()
    expect(get("#storm-result")).to_have_class("win", timeout=12000)
    expect(get("#storm-map svg")).to_have_count(1)
    expect(get(tally)).to_have_text("1 / 32")
    get("#storm-close").click()
    assert {k: v for k, v in storage(page).items() if not k.startswith(prefix)} == original
    page.reload()
    expect(get(tally)).to_have_text("1 / 32")
    expect(get("#progress")).to_have_text("1 / 1000")


def other_tab(page, url):
    get = page.locator
    open_contract(page, "TP-0008")
    open_pilot(page)
    # The two branches are both winning starts. The local stale edit must
    # not overwrite the newer one or offer to undo another tab's order.
    get('#sound-options [data-port="B"]').click()
    other = page.context.new_page()
    other.goto(url)
    expect(other.locator("#levels")).to_have_value("TP-0008")
    other.select_option("#move-0", "C")
    before = storage(other)
    page.bring_to_front()
    get("#sound-apply").click()
    expect(get("#sound-alert")).to_contain_text("вкладке")
    expect(get("#move-0")).to_have_value("C")
    expect(get("#sound-undo")).to_be_disabled()
    assert storage(page) == before
    close_pilot(page)
    expect(get("#undo")).to_be_disabled()
    expect(get("#redo")).to_be_disabled()
    page.reload()
    expect(get("#move-0")).to_have_value("C")
    other.close()


def check(directory, channel):
    with sandbox_resources(partial(Handler, directory=str(directory)), channel) as (url, browser, _):
        for width, height in [(320, 568), (1440, 900)]:
            touch = width == 320
            ctx = browser.new_context(viewport={"width": width, "height": height},
                                      has_touch=touch, reduced_motion="reduce")
            errors = []
            try:
                page = ctx.new_page()
                page.set_default_timeout(9000)
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(url)
                if touch:
                    phone_rotation(page)
                compare_and_repair(page, touch)
                relay(page)
                stray_order(page)
                print(f"PASS {width} preview, keyboard, dead ends, handoff, history and reload")
                bridge(page)
                extra_series(page, False)
                extra_series(page, True)
                print(f"PASS {width} launches from bridge, storm and return with isolated saves")
                other_tab(page, url)
                assert not errors, errors
                print(f"PASS {width} stale order preserved the other tab's edit")
            finally:
                ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel")
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel)
