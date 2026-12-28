"""Edit a two-boat sailing via the shared timetable, including a final-tick undo."""
import argparse
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


def check(page, url):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    get = page.locator

    def cell(boat, tick):
        return get(f'#all-orders button[data-boat="{boat}"][data-tick="{tick}"]')

    open_contract(page, "TP-0004")
    toggle = get("#show-orders")
    toggle.click()
    expect(toggle).to_have_attribute("aria-expanded", "true")
    cell("A", 0).click()
    cell("A", 0).press("ArrowRight")
    cell("B", 0).press("ArrowDown")
    expect(cell("B", 1)).to_be_focused()
    expect(cell("B", 1)).to_have_attribute("aria-pressed", "true")
    expect(get('#all-orders button[tabindex="0"]')).to_have_count(1)
    command = get("#grid-command")
    for boat, row in (("A", "HCD"), ("B", " HCE")):
        for tick, port in enumerate(row):
            if port == " ":
                continue
            target = cell(boat, tick)
            target.click()
            command.select_option(port)
            expect(get(f"#move-{tick}")).to_have_value(port)
            expect(target).to_have_attribute("data-kind", "order")
    expect(cell("A", 3)).to_have_attribute("data-kind", "done")
    expect(get("#all-orders [data-error]")).to_have_count(0)
    get("#seek").press("End")
    expect(command).to_have_value("E")
    expect(get("#progress")).to_have_text("0 / 1000")
    get("#erase-order").click()
    expect(command).to_be_focused()
    expect(get("#move-3")).to_have_value("")
    get("#undo").click()
    expect(command).to_have_value("E")
    expect(get("#move-3")).to_have_value("E")
    get("#step").click()
    expect(command).to_be_disabled()
    cell("B", 1).click()
    expect(command).to_be_enabled()
    expect(command).to_have_value("H")
    for _ in range(4):
        get("#step").click()
    expect(get("#result")).to_have_class("win")
    page.reload()
    expect(get("#levels")).to_have_value("TP-0004")
    expect(get("#progress")).to_have_text("1 / 1000")
    toggle.click()
    cell("B", 3).click()
    expect(command).to_have_value("E")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    print("PASS", page.viewport_size, "shared orders, keyboard, forecast, erase, undo, step and reload")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (base, browser, _):
        for width, height in [(320, 568), (1440, 900)]:
            with browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce") as ctx:
                check(ctx.new_page(), base)
