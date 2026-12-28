"""Check seeking on a draft and on the read-only copy of the first win."""
import argparse
import json
from functools import partial
from pathlib import Path
import subprocess

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT, install_game_clock
from yandex_preview_smoke import sandbox_resources


FIXTURES = """
import { referenceVoyages } from "./qa/reference-voyages.mjs";
import { stormLog } from "./src/storm-log.ts";
import { storms } from "./src/storm.ts";
import { returns } from "./src/return-trip.ts";
import { beacons } from "./src/beacons.ts";
import { levels } from "./src/levels.ts";
import { empty, simulate } from "./src/core.ts";

const entries = {};
const log = stormLog({ getItem: k => entries[k] ?? null, setItem: (k, v) => entries[k] = v });
const tasks = [...storms, ...returns, ...beacons];
const rows = referenceVoyages().slice(levels.length).map(([l,plan],i) => {
  const task = tasks[i];
  if (!log.award(task, plan) || !log.open(task).save(empty(l))) throw Error(l.id);
  const run = simulate(l, plan);
  return [l.id, run.frames.at(-1).tick, Object.values(plan).flat().filter(Boolean).length];
});
console.log(JSON.stringify({ entries, rows }));
"""

REPLAY = """rows => {
  const get = id => document.getElementById("storm-"+id);
  const pick = get("picker"), record = get("record"), bar = get("seek");
  const orders = () => get("orders").querySelectorAll('[data-kind=order]').length;
  const scrub = t => {
    bar.value = t;
    bar.dispatchEvent(new Event("input"));
  };
  for (const [i,[id,end,count]] of rows.entries()) {
    const check = (x, why) => { if (!x) throw Error([id,i,why].join(" ")); };
    pick.value = i;
    pick.dispatchEvent(new Event("change"));
    check(!record.hidden && !orders(), "first win missing or draft overwritten");
    const svg = get("map").firstChild;
    record.click();
    check(get("room").hasAttribute("data-record") && orders() === count, "wrong plan");
    check(get("command").disabled && get("sounding").disabled, "editing unlocked");
    scrub(end);
    check(get("step").disabled && +bar.value === end && get("next").hidden, "award on seek");
    check(get("fleet").querySelectorAll("[data-delivered]").length ===
          get("fleet").childElementCount, "missing delivery");
    check(!svg.querySelector('[data-star]')?.getAnimations().length, "moving while seeking");
    scrub(end - 1);
    get("step").click();
    check(+bar.value === end && svg === get("map").firstChild, "chart or time");
    record.click();
    check(!orders() && !get("room").hasAttribute("data-record") && get("undo").disabled,
          "draft or history changed");
  }
}"""


def run(browser, url, fixtures, width, captures):
    reduced = width == 320
    page = browser.new_page(viewport={"width": width, "height": 830}, has_touch=True,
                            reduced_motion="reduce" if reduced else "no-preference")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    install_game_clock(page)
    page.goto(url)
    get = page.locator
    page.evaluate("entries => Object.assign(localStorage, entries)", fixtures["entries"])
    page.reload()
    get("#seek").press("End")
    expect(get("#seek")).to_have_value("2")
    expect(get("#progress")).to_have_text("0 / 1000")
    get("#seek").press("Home")
    page.tap("#beacon-open")
    page.select_option("#storm-picker", "32")
    page.tap('#storm-map [data-port="H"] text')
    expect(get("#storm-undo")).to_be_enabled()
    before = page.evaluate("JSON.stringify(localStorage)")
    page.tap("#storm-record")
    page.clock.run_for(500)
    expect(get("#storm-seek")).to_have_value("1")
    page.tap("#storm-run")
    page.clock.run_for(1200)
    expect(get("#storm-seek")).to_have_value("1")
    get("#storm-seek").press("End")
    expect(get("#storm-map [data-star]")).to_have_count(3)
    expect(get("#storm-map [data-ray]")).to_have_count(3)
    expect(get("#storm-seek")).to_have_attribute("aria-label", "Такт первой победы")
    assert not get("#storm-map").evaluate("e => e.getAnimations({subtree:true}).length")
    if captures:
        page.mouse.move(0, 0)
        page.evaluate("document.activeElement.blur(); document.querySelector('#storm-room').scrollTop=0")
        page.screenshot(path=captures / f"first-win-{width}.png")
    marker = get("#beacon-band span").nth(2).bounding_box()
    page.touchscreen.tap(marker["x"] + marker["width"] / 2, marker["y"] + 10)
    expect(get("#storm-seek")).to_have_value("2")
    expect(get("#storm-map [data-salute]")).to_have_count(0)
    get("#storm-seek").press("Home")
    page.tap("#storm-speed")
    page.tap("#storm-run")
    page.clock.run_for(1400)
    expect(get("#storm-record")).to_contain_text("Конец записи")
    page.tap("#storm-record")
    expect(get("#storm-orders [data-kind=order]")).to_have_count(1)
    expect(get("#storm-seek")).to_have_value("1")
    assert page.evaluate("JSON.stringify(localStorage)") == before
    page.tap("#storm-undo")
    expect(get("#storm-orders [data-kind=order]")).to_have_count(0)
    page.tap("#storm-record")
    page.select_option("#storm-picker", "39")
    page.clock.run_for(1500)
    expect(get("#storm-seek")).to_have_value("0")
    expect(get("#storm-record")).to_have_attribute("aria-pressed", "false")
    page.tap("#storm-record")
    page.tap("#storm-close")
    page.clock.run_for(1300)
    expect(get("#beacon-total")).to_have_text("40 / 40")
    assert not errors, errors
    print("PASS", width, "touch, keyboard, pause, 2x finish, draft, undo and switching during replay")
    if not reduced:
        before = page.evaluate("JSON.stringify(localStorage)")
        rows = fixtures["rows"]
        for opener, group in [("storm", rows[:32]), ("return", rows[32:64]), ("beacon", rows[64:])]:
            page.click("#" + opener + "-open")
            page.evaluate(REPLAY, group)
            page.click("#storm-close")
            assert not errors, errors
        assert page.evaluate("JSON.stringify(localStorage)") == before
        print("PASS all", len(rows), "archived wins replayed without writing to localStorage")
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--captures", type=Path)
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    fixtures = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", FIXTURES], cwd=ROOT))
    assert len(fixtures["rows"]) == 104
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, browser, _):
        for width in [320, 1440]:
            run(browser, url, fixtures, width, args.captures)
