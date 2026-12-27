"""Play both routes of TP-0145. Verify independently saved, replayable medals."""
import argparse
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import ROOT, Handler, open_contract
from yandex_preview_smoke import sandbox_resources


def check(page, base):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(base)
    get = page.locator
    page.locator("#open-log").click()
    page.select_option("#filter", "split")
    expect(get("#range")).to_have_text("1–8 из 141")
    get("#lookup").fill("145")
    get("#lookup").press("Enter")
    expect(get("#levels")).to_have_value("TP-0145")
    expect(get(".awards [data-earned]")).to_have_count(0)
    get("#award-fastest").click()
    expect(get("#goal-rule")).to_contain_text("два разных рейса")
    get("#coach").click()
    expect(get("#goal-tip")).to_contain_text("→ Коса")
    get("#coach").click()
    expect(get("#move-0")).to_be_focused()
    expect(get("#move-0")).to_have_value("")
    for i, port in enumerate(["H", "K", "D"]):
        page.select_option("#move-" + str(i), port)
    get("#seek").press("End")
    expect(get("#course-note")).to_contain_text("План готов")
    expect(get(".awards [data-earned]")).to_have_count(0)
    assert page.evaluate("Object.keys(localStorage).every(k=>!k.startsWith('tidepost.voyage.'))")
    for _ in range(3):
        get("#step").click()
    expect(get("#award-fastest[data-earned]")).to_have_count(1)
    expect(get("#award-fewest[data-earned]")).to_have_count(0)
    expect(get("#result")).to_contain_text("Экспресс!")
    expect(get("#personal")).to_contain_text("такт 3 · 3 перехода")
    get("#award-fewest").click()
    get("#coach").click()
    expect(get("#goal-tip")).to_contain_text("оставьте такт пустым")
    for i in range(3):
        page.select_option("#move-" + str(i), "")
    page.select_option("#move-4", "D")
    for _ in range(5):
        get("#step").click()
    expect(get(".awards [data-earned]")).to_have_count(2)
    expect(get("#personal")).to_contain_text("такт 5 · 1 переход")
    expect(get("#result")).to_contain_text("Точный курс!")
    # Editing the draft cannot replace either winning replay.
    page.select_option("#move-4", "")
    page.reload()
    expect(get(".awards [data-earned]")).to_have_count(2)
    get("#award-fewest").click()
    get("#show-best").click()
    expect(get("#record-route")).to_contain_text("4 → Маяк")
    get("#award-fastest").click()
    get("#show-best").click()
    expect(get("#record-route")).to_contain_text("0 → Коса, 1 → Амбар, 2 → Маяк")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    get("#open-log").click()
    page.select_option("#filter", "both")
    expect(get("#range")).to_have_text("1–1 из 1")
    expect(get("#fast-count")).to_contain_text("1 / 1000")
    expect(get("#short-count")).to_contain_text("1 / 1000")
    expect(get("#matches .collect")).to_contain_text("Точный курс")
    assert get("#logbook").evaluate("box=>box.scrollWidth<=box.clientWidth+1")
    page.select_option("#filter", "need-fastest")
    expect(get("#range")).to_have_text("1–8 из 999")
    get("#close-log").click()
    for i in range(5):
        expect(get("#move-" + str(i))).to_have_value("")
    # Switching the contract must close the old target and discard the hint.
    open_contract(page, "TP-0001")
    expect(get("#goal-panel")).to_be_hidden()
    expect(get(".awards [data-earned]")).to_have_count(0)
    assert not errors, errors
    print("PASS", page.viewport_size, "separate medals, coach, no forecast score, replay history, filters")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (base, browser, _):
        for w, h in [(320,568), (1440,900)]:
            page = browser.new_page(viewport={"width":w,"height":h}, reduced_motion="reduce")
            check(page, base)
            page.close()
