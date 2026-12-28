"""Play all 24 SOS transmissions through the shipped UI in Chromium."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import ROOT, Handler, install_game_clock
from yandex_preview_smoke import sandbox_resources


SERIES = ["Одинокий маяк", "На встречных курсах", "Тревога на рейде"]
SIZES = [(320, 568), (1440, 900)]
TURN_MS = 430


def campaign(page):
    return page.evaluate("""() => Object.fromEntries(Object.entries(localStorage)
        .filter(([k]) => !k.startsWith('tidepost.sos.')))""")


def open_radio(page, count):
    get = page.locator
    get("#sos").click()
    expect(get("#radio-room")).to_be_visible()
    expect(get("#rescued")).to_have_text(f"{count} / 24")
    expect(get("#radio-list option")).to_have_count(24)
    assert get("#radio-list optgroup").evaluate_all("gs => gs.map(g => g.label)") == SERIES
    assert sum(s.endswith("✓") for s in get("#radio-list option").all_text_contents()) == count
    expect(get("#radio-map svg").first).to_be_visible()
    expect(get("#map svg")).to_have_count(0)


def check_width(page):
    selectors = ("#radio-room, .radio-mast, #radio-inside, .telegram, #radio-letter, "
                 "#radio-missions, .radio-desk, #radio-orders, #radio-orders button, "
                 ".radio-edit, .radio-actions, #radio-feedback, #radio-next:visible")
    overflow = page.locator(selectors).evaluate_all("""nodes => nodes
        .filter(n => n.scrollWidth > n.clientWidth + 1)
        .map(n => [n.id || n.textContent, n.scrollWidth, n.clientWidth])""")
    assert not overflow, overflow


def visible_action(button):
    button.scroll_into_view_if_needed()
    expect(button).to_be_visible()
    expect(button).to_be_in_viewport(ratio=0.95)
    expect(button).to_be_enabled()


def selected(page, edit):
    return page.locator(
        f'#radio-orders button[data-boat="{edit["boat"]}"][data-tick="{edit["tick"]}"]'
    )


def start_run(page):
    get = page.locator
    get("#radio-run").click()
    follow = get("#radio-follow")
    if page.viewport_size["width"] == 320:
        expect(follow).to_have_text("Пауза")
        expect(follow).to_be_focused()
        expect(follow).to_be_in_viewport(ratio=0.95)
        expect(get("#radio-map")).to_be_in_viewport(ratio=0.95)
    else:
        expect(follow).to_be_hidden()


def follow_result(page, success):
    if page.viewport_size["width"] != 320:
        return
    get = page.locator
    follow = get("#radio-follow")
    expect(follow).to_contain_text("К итогу" if success else "К ошибке")
    expect(follow).to_be_in_viewport(ratio=0.95)
    follow.click()
    expect(get("#radio-feedback")).to_be_in_viewport(ratio=0.95)
    action = get("#radio-next" if success else "#radio-run")
    expect(action).to_be_in_viewport(ratio=0.95)
    expect(action).to_be_focused()


def solve(page, answer, use_hint=True):
    get = page.locator
    cell = selected(page, answer)
    if use_hint:
        get("#radio-tip").click()
        expect(get("#radio-command")).to_be_focused()
        expect(get("#radio-orders [data-fixed]")).to_have_count(0)
        expect(get("#radio-reset")).to_be_disabled()
    else:
        cell.click()
    expect(cell).to_have_attribute("aria-pressed", "true")
    expect(get("#radio-command")).not_to_have_value(answer["destination"])
    get("#radio-command").select_option(answer["destination"])
    expect(get("#radio-orders [data-fixed]")).to_have_count(1)
    expect(cell).to_have_attribute("data-fixed", "")
    expect(get("#radio-reset")).to_be_enabled()
    visible_action(get("#radio-run"))
    start_run(page)
    page.clock.run_for(TURN_MS * answer["deliveryTick"])
    expect(get("#radio-time")).to_contain_text(f'Такт {answer["deliveryTick"]} ·')
    expect(get("#radio-feedback")).to_have_class("win")
    follow_result(page, True)
    visible_action(get("#radio-next"))


def exercise_editor(page):
    get = page.locator
    first = get("#radio-orders button").first
    before = first.inner_text()
    first.click()
    get("#radio-command").select_option("")
    expect(first).to_have_attribute("data-fixed", "")
    start_run(page)
    page.clock.run_for(TURN_MS)
    get("#radio-follow").click()
    expect(get("#radio-follow")).to_have_text("Продолжить")
    expect(get("#radio-run")).to_have_text("Продолжить")
    page.clock.run_for(TURN_MS * 5)
    expect(get("#radio-time")).to_contain_text("Такт 1 ·")
    get("#radio-follow").click()
    page.clock.run_for(TURN_MS * 3)
    follow_result(page, False)
    expect(get("#radio-feedback")).to_have_class("bad")
    expect(get("#radio-next")).to_be_hidden()
    expect(get("#rescued")).to_have_text("0 / 24")

    first.press("ArrowDown")
    get("#radio-command").select_option("")
    expect(first).to_have_text(before)
    expect(get("#radio-orders [data-fixed]")).to_have_count(1)
    get("#radio-reset").click()
    expect(get("#radio-orders [data-fixed]")).to_have_count(0)
    expect(get("#radio-command")).to_be_focused()


def check(page, base, answers):
    get = page.locator
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    install_game_clock(page)
    page.goto(base)
    # Earn a real stamp, then leave an unfinished draft on another contract.
    get("#move-0").select_option("H")
    get("#move-1").select_option("D")
    for _ in range(2):
        get("#step").click()
    expect(get("#progress")).to_have_text("1 / 1000")
    get("#levels").select_option("TP-0002")
    get("#move-0").select_option(index=1)
    draft = get("#move-0").input_value()
    saved = campaign(page)
    assert draft and saved

    open_radio(page, 0)
    get("#radio-prev").click()
    expect(get("#radio-list")).to_have_value("23")
    get("#radio-forward").click()
    expect(get("#radio-list")).to_have_value("0")
    get("#radio-list").select_option("15")
    page.keyboard.press("Escape")
    expect(get("#radio-room")).to_be_hidden()
    expect(get("#map svg").first).to_be_visible()
    open_radio(page, 0)
    expect(get("#radio-list")).to_have_value("15")
    get("#radio-list").select_option("0")
    page.set_viewport_size({"width": 320, "height": 568})
    exercise_editor(page)

    for i, answer in enumerate(answers):
        width, height = SIZES[i % 2]
        page.set_viewport_size({"width": width, "height": height})
        expect(get("#radio-list")).to_have_value(str(i))
        expect(get("#radio-series")).to_have_text(f"SOS {i + 1:02} · {SERIES[i // 8]}")
        expect(get("#radio-weather")).to_contain_text(f'№ {answer["index"] + 1:04}')
        expect(get("#radio-missions p")).to_have_count(i // 8 + 1)
        expect(get("#radio-orders [data-fixed]")).to_have_count(0)
        expect(get("#radio-next")).to_be_hidden()
        check_width(page)
        visible_action(get("#radio-tip"))
        start_run(page)
        page.clock.run_for(TURN_MS * 12)
        follow_result(page, False)
        expect(get("#radio-feedback")).to_have_class("bad")
        expect(get("#radio-next")).to_be_hidden()
        expect(get("#rescued")).to_have_text(f"{i} / 24")
        solve(page, answer, use_hint=i % 2 == 0)
        expect(get("#rescued")).to_have_text(f"{i + 1} / 24")
        expect(get("#radio-list option:checked")).to_contain_text("✓")
        check_width(page)
        assert campaign(page) == saved
        if i == 23:
            expect(get("#radio-next")).to_have_text("Вернуться в кампанию")
            expect(get("#radio-feedback")).to_contain_text("Спасены все 24")
        else:
            expect(get("#radio-next")).to_have_text("Следующая радиограмма")
        get("#radio-next").click()
        if i in (7, 15):
            get("#radio-close").click()
            open_radio(page, i + 1)
        if i % 8 == 7:
            print(f"PASS {SERIES[i // 8]} · {i + 1} / 24", flush=True)
        assert not errors, errors

    expect(get("#radio-room")).to_be_hidden()
    expect(get("#map svg").first).to_be_visible()
    open_radio(page, 24)
    get("#radio-list").select_option("0")
    solve(page, answers[0])
    expect(get("#rescued")).to_have_text("24 / 24")
    page.reload()
    open_radio(page, 24)
    get("#radio-close").click()
    expect(get("#levels")).to_have_value("TP-0002")
    expect(get("#move-0")).to_have_value(draft)
    expect(get("#progress")).to_have_text("1 / 1000")
    assert campaign(page) == saved
    assert not errors, errors
    print("PASS 24 failures and rescues, hints, pause, undo, reload, replay, campaign isolation")


def full_storage(page, base, answer):
    # Fill a separate, disposable Chromium profile to its real origin quota.
    install_game_clock(page)
    page.goto(base)
    page.evaluate("""() => {
        for (let size = 1024 * 1024; size >= 1; size /= 2) {
            try {
                while (true) localStorage.setItem('padding' + localStorage.length, 'x'.repeat(size));
            } catch (e) {
                if (e.name !== 'QuotaExceededError') throw e;
            }
        }
    }""")
    open_radio(page, 0)
    solve(page, answer)
    expect(page.locator("#radio-feedback")).to_contain_text("только в этой вкладке")
    page.locator("#radio-close").click()
    open_radio(page, 1)
    page.reload()
    open_radio(page, 0)
    print("PASS full localStorage · progress survives reopening only within the page")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    solutions = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "qa/rescue-plans.mjs"], cwd=ROOT
    ))
    assert len(solutions) == 24
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, browser, ctx):
        check(ctx.new_page(), url, solutions)
        with browser.new_context(reduced_motion="reduce") as fresh:
            full_storage(fresh.new_page(), url, solutions[0])
