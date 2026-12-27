"""Play every pennant through the atlas and check the difference between plan and replay."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from album_smoke import EDIT
from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources

PLAY = """({row, i}) => {
""" + EDIT + """
  const check = (ok, text) => {if (!ok) throw Error(row.id + " " + text)};
  const tap = id => el(id).click();
  const count = () => Object.keys(localStorage).filter(k => k.startsWith("tidepost.unison.v1.")).length;
  const collected = () => el("race-brief").hasAttribute("data-earned");
  const forecast = () => {
    el("seek").value = el("seek").max;
    el("seek").dispatchEvent(new Event("input"));
    check(el("course-note").textContent.includes("План готов"), "forecast");
  };
  const play = () => {
    const ticks = el("seek").valueAsNumber;
    for (let t=0; t<ticks; ++t) tap("step");
    check(el("result").className === "win", "expected a win");
  };
  check(el("levels").value === row.id && !el("race-brief").hidden, "selection");
  check(!collected() && count() === i, "wrong starting score");
  orders(row.alternate);
  forecast();
  check(!el("race-coach").hidden, "missing hint");
  play();
  check(!collected() && count() === i, "earned on staggered finish");
  tap("race-coach");
  check(!el("race-tip").hidden && el("race-tip").textContent.length > 20, "missing strategy");
  tap("race-coach");
  check(el("race-tip").textContent.includes("такт"), "missing instruction");
  tap("race-coach");
  check(document.activeElement.id.startsWith("move-"), "hint did not jump to command");
  orders(row.win);
  forecast();
  check(el("race-coach").hidden && !collected() && count() === i, "earned in forecast");
  play();
  check(collected() && count() === i+1 && !el("race-next").hidden, "no pennant");
  check(el("race-times").textContent.includes("Одновременный"), "arrival times");
  orders(row.alternate);
  forecast();
  play();
  check(collected() && count() === i+1, "replay lost pennant");
  tap("race-next");
}"""


def check(page, base, rows):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(30000)
    page.goto(base)
    page.locator("#open-log").click()
    page.locator("#unison").press("Enter")
    expect(page.locator("#race-score")).to_contain_text("0 из 32")
    for width, height in [(320, 568), (390, 844), (568, 320), (768, 768), (1440, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        for i in range(4):
            page.locator("#race-tabs button").nth(i).click()
            expect(page.locator("#race-cards button")).to_have_count(8)
            assert page.evaluate("""() => [...document.querySelectorAll(
                "#race-page, #race-cards, #race-cards button, #race-tabs, #logbook, .race-hero, .log-tabs"
            )].every(el=>el.scrollWidth <= el.clientWidth + 1)"""), (width, i)
            page.locator("#race-cards button").last.scroll_into_view_if_needed()
            expect(page.locator("#race-cards button").last).to_be_in_viewport()
    page.locator("#race-tabs button").first.click()
    page.locator("#race-cards button").first.press("Enter")
    for i, row in enumerate(rows):
        if i % 8 == 0:
            page.set_viewport_size({"width": (320, 390, 768, 1440)[i // 8], "height": 844})
        page.evaluate(PLAY, {"row": row, "i": i})
        if i % 8 == 7:
            print("PASS", i + 1, "pennants")
    expect(page.locator("#race-score")).to_contain_text("32 из 32")
    page.reload()
    expect(page.locator("#progress")).to_have_text("32 / 1000")
    page.locator("#race-list").click()
    expect(page.locator("#race-score")).to_contain_text("32 из 32")
    for i in range(4):
        page.locator("#race-tabs button").nth(i).click()
        expect(page.locator("#race-cards [data-collected]")).to_have_count(8)
    page.keyboard.press("Escape")
    expect(page.locator("#race-list")).to_be_focused()
    assert not errors, errors
    print("PASS 96 runs, hints, forecast, 32 pennants after reload, 5 viewport sizes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    data = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "qa/unison-plans.mjs"], cwd=ROOT
    ))
    assert len(data) == 32
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, browser, ctx):
        check(ctx.new_page(), url, data)
