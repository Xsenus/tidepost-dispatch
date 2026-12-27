"""Exercise the shipping atlas, course, forecast, map magnification and stamps in Chromium."""
import argparse
import json
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import ROOT, Handler
from yandex_preview_smoke import sandbox_resources


LESSONS = [1, 2, 745, 145, 31, 4, 9, 709, 499, 595, 988, 1000]
REPLAY = """({id, replay, deliveryTick}) => {
  const el = name => document.getElementById(name);
  const q = sel => document.querySelector(sel);
  const input = (node, value, type) => {
    node.value = value;
    node.dispatchEvent(new Event(type, {bubbles:true}));
  };
  if (el("levels").value !== id) throw Error(id + " wrong contract");
  const first = el("move-0");
  for (const [boat, orders] of Object.entries(replay)) {
    Array.from(el("boats").children).find(b => b.textContent.startsWith(boat + " ·")).click();
    if (el("move-0") !== first) throw Error(id + " rebuilt the table");
    orders.forEach((target, tick) => {
      if (target) input(el("move-"+tick), target, "change");
    });
  }
  if (Object.keys(replay).length > 1) {
    if (q("#fleet button:not([data-ready])") || el("fleet").hidden)
      throw Error(id + " incomplete delivery forecast");
  } else if (!el("fleet").hidden) throw Error(id + " unnecessary fleet");
  input(el("seek"), deliveryTick, "input");
  if (el("levels").selectedOptions[0].textContent.endsWith("✓") ||
      el("seek").valueAsNumber !== deliveryTick || !el("course-note").textContent.includes("План готов"))
    throw Error(id + " cursor awarded a stamp or forecast failed");
  for (let t=0; t<deliveryTick; t++) el("step").click();
  if (!q("#result.win .challenge") || !el("levels").selectedOptions[0].textContent.endsWith("✓"))
    throw Error(id + " stamp missing");
}"""


def check_cards(page):
    assert page.evaluate("""() => {
      const list = document.querySelector("#matches");
      return document.documentElement.scrollWidth <= innerWidth &&
        list.scrollWidth <= list.clientWidth + 1 &&
        Array.from(list.children).every(b => b.scrollHeight <= b.clientHeight + 1 &&
          b.scrollWidth <= b.clientWidth + 1);
    }""")


def inspect(page, base, rows):
    page.goto(base)
    page.select_option("#move-0", "H")
    before = page.evaluate("JSON.stringify(localStorage)")
    page.locator("#open-log").click()
    page.locator("#forward-page").click()
    expect(page.locator("#range")).to_have_text("9–16 из 1000")
    page.locator("#lookup").fill("TP-1000")
    expect(page.locator("#matches button")).to_have_count(1)
    page.select_option("#filter", "1")
    expect(page.locator("#empty-log")).to_be_visible()
    page.locator("#reset-filter").click()
    expect(page.locator("#matches button")).to_have_count(8)
    page.locator("#school").click()
    expect(page.locator("#matches button")).to_have_count(12)
    check_cards(page)
    page.keyboard.press("Escape")
    expect(page.locator("#open-log")).to_be_focused()
    assert page.evaluate("JSON.stringify(localStorage)") == before
    page.locator("#open-log").click()
    page.locator("#lookup").fill("TP-1000")
    page.locator("#lookup").press("Enter")
    expect(page.locator("#levels")).to_have_value("TP-1000")
    page.locator("#open-log").click()
    check_cards(page)
    page.locator("#close-log").click()
    page.locator("#zoom").tap()
    assert page.locator("#map").evaluate("m => m.scrollWidth > m.clientWidth")
    page.locator("#map").press("End")
    page.locator("#zoom").tap()
    assert page.locator("#map").evaluate("m => m.scrollWidth === m.clientWidth")
    page.locator("#open-log").click()
    page.locator("#lookup").fill("5")
    page.locator("#matches button").tap()
    page.locator('[data-open][data-port="H"] text').tap()
    page.locator("#fleet button").last.tap()
    expect(page.locator("#seek")).to_have_value("2")
    expect(page.locator("#boats button").last).to_have_attribute("aria-pressed", "true")
    page.locator('[data-open][data-port="D"] text').tap()
    expect(page.locator("#course-note")).to_contain_text("План готов")
    expect(page.locator("#progress")).to_have_text("0 / 1000")
    page.locator("#open-log").click()
    page.locator("#school").click()
    page.locator("#matches button").first.click()
    expect(page.locator("#move-0")).to_have_value("H")
    for i, number in enumerate(LESSONS):
        expect(page.locator("#lesson-title")).to_contain_text(f"Урок {i+1} из 12")
        page.evaluate(REPLAY, rows[number-1])
        if number != LESSONS[-1]:
            expect(page.locator("#next-contract")).to_have_text("Следующий урок")
            page.locator("#next-contract").press("Enter")
    expect(page.locator("#result")).to_contain_text("Школа штурмана пройдена!")
    page.locator("#lesson-list").click()
    expect(page.locator("#lesson-count")).to_have_text("12 из 12")
    page.locator("#close-log").click()
    page.locator("#leave-school").click()
    expect(page.locator("#lesson")).to_be_hidden()
    page.reload()
    expect(page.locator("#progress")).to_have_text("12 / 1000")
    page.locator("#open-log").click()
    page.locator("#pending").check()
    expect(page.locator("#range")).to_have_text("1–8 из 988")
    print("PASS school, all 12 stamps, forecast, handoff, zoom, navigation, reload", flush=True)


def all_contracts(page, base, rows):
    page.goto(base)
    run = """batch => {
      const replay = """ + REPLAY + """;
      for (const record of batch) {
        document.getElementById("open-log").click();
        const lookup = document.getElementById("lookup");
        lookup.value = record.id;
        lookup.dispatchEvent(new Event("input"));
        const buttons = document.querySelectorAll("#matches button");
        if (buttons.length !== 1) throw Error("search " + record.id);
        buttons[0].click();
        replay(record);
        if (document.documentElement.scrollWidth > innerWidth) throw Error("overflow " + record.id);
      }
    }"""
    for start in range(0, len(rows), 10):
        page.evaluate(run, rows[start:start+10])
        if (start + 10) % 100 == 0:
            print(start + 10, "atlas contracts checked", flush=True)
    page.reload()
    expect(page.locator("#progress")).to_have_text("1000 / 1000")
    print("PASS all 1000 deliveries and stamps through desktop atlas and timetable", flush=True)


def check(dist, sweep):
    rows = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
    with sandbox_resources(partial(Handler, directory=dist), None) as (base, browser, _):
        errors = []
        screen = {"width": 1440, "height": 900} if sweep else {"width": 320, "height": 568}
        page = browser.new_page(viewport=screen, has_touch=not sweep, reduced_motion="reduce")
        page.on("pageerror", lambda e: errors.append(str(e)))
        (all_contracts if sweep else inspect)(page, base, rows)
        assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--all", action="store_true")
    args = parser.parse_args()
    check(args.dist.resolve(), args.all)
