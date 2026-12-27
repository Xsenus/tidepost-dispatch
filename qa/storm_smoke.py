"""Play each storm detour in the compiled game. No seeded drafts or stamps."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources


REPLAY = """rows => {
  const e = id => document.getElementById("storm-" + id);
  const click = id => e(id).click();
  const set = (id, value) => {
    const field = e(id);
    if (field.disabled) throw Error("Disabled " + id);
    field.value = value;
    if (field.value !== String(value)) throw Error("Missing " + value);
    field.dispatchEvent(new Event("change", {bubbles: true}));
  };
  let orders = 0, steps = 0;
  for (const [index, {id, plan, arrival}] of rows.entries()) {
    set("picker", index);
    const svg = e("map").querySelector("svg");
    if (svg.querySelectorAll("[data-barrier]").length !== 1 ||
        e("lights").querySelectorAll("button[aria-current]").length !== 1) throw Error(id);
    if (document.querySelector("#map svg")) throw Error("duplicate campaign chart");
    const commands = Object.entries(plan).flatMap(([boat, row]) =>
      row.map((port, tick) => ({boat, port, tick}))).filter(c => c.port).sort((a,b) => a.tick-b.tick);
    for (const {boat, port, tick} of commands) {
      e("orders").querySelector('[data-boat="'+boat+'"][data-tick="'+tick+'"]').click();
      const goal = svg.querySelector('[data-port="'+port+'"][data-open]');
      if (!goal) throw Error([id, boat, port, tick].join(" "));
      if (orders++ % 2) set("command", port);
      else goal.dispatchEvent(new MouseEvent("click", {bubbles: true}));
    }
    if (e("score").textContent !== index + " / 32") throw Error("premature award " + id);
    for (let n = 0; n < 12 && !e("step").disabled; n++) {
      click("step");
      steps++;
      if (svg.parentNode !== e("map")) throw Error("chart rebuilt during playback");
    }
    if (!e("time").textContent.startsWith("Такт " + arrival + " из ")) throw Error(id + " wrong finish");
    if (!e("result").matches(".win") || e("score").textContent !== (index+1) + " / 32")
      throw Error(id + " " + e("result").textContent);
    if (!e("lights").querySelector("[aria-current][data-lit]")) throw Error("missing light " + id);
  }
  return {orders, steps};
}"""


def check(directory, channel):
    rows = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "qa/storms.mjs"], cwd=ROOT))
    assert len(rows) == 32
    with sandbox_resources(partial(Handler, directory=str(directory)), channel) as (url, browser, _):
        errors = []
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(60000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(url)
        page.select_option("#move-0", "H")
        campaign = page.evaluate("Object.fromEntries(Object.entries(localStorage))")
        page.click("#storm-open")
        result = page.evaluate(REPLAY, rows)
        assert result == {"orders": 148, "steps": sum(r["arrival"] for r in rows)}, result
        expect(page.locator("#storm-next")).to_have_text("В кампанию")
        page.click("#storm-next")
        expect(page.locator("#storm-open")).to_be_focused()
        expect(page.locator("#map svg")).to_have_count(1)
        expect(page.locator(".mast .mix")).to_have_count(1)
        expect(page.locator("#move-0")).to_have_value("H")
        assert campaign == page.evaluate("""Object.fromEntries(Object.entries(localStorage)
            .filter(([k])=>!k.startsWith('tidepost.watch.')))""")
        page.reload()
        expect(page.locator("#watch-total")).to_have_text("32 / 32")
        expect(page.locator("#progress")).to_have_text("0 / 1000")
        page.click("#storm-open")
        page.locator('#storm-orders [data-tick="1"]').click()
        expect(page.locator("#storm-command")).to_have_value("H")
        page.select_option("#storm-command", "")
        page.reload()
        expect(page.locator("#watch-total")).to_have_text("32 / 32")
        page.close()
        print("PASS 32 storm replays, 148 orders, per-route finish times, persistent awards and isolated saves")

        page = browser.new_page(has_touch=True, reduced_motion="reduce",
                                viewport={"width": 390, "height": 844})
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.set_default_timeout(60000)
        page.goto(url)
        page.tap("#storm-open")
        page.tap("#mix-toggle")
        page.keyboard.press("Escape")
        expect(page.locator("#mixer")).to_be_hidden()
        expect(page.locator("#storm-room")).to_be_visible()
        page.tap("#storm-zoom")
        assert page.eval_on_selector("#storm-map", "m => m.scrollWidth > m.clientWidth")
        page.tap("#storm-zoom")
        page.tap("#storm-tides summary")
        page.locator("#storm-windows button").first.tap()
        expect(page.locator("#storm-command")).to_be_focused()
        page.tap("#storm-back")
        page.tap("#storm-tip")
        page.tap("#storm-help")
        expect(page.locator("#storm-command")).to_be_focused()
        page.tap("#storm-back")
        page.locator('#storm-orders button').first.focus()
        page.keyboard.press("ArrowDown")
        expect(page.locator('#storm-orders [data-tick="1"]')).to_be_focused()
        page.tap("#storm-back")
        page.tap("#storm-wait")
        for dest in ("H", "D"):
            page.tap(f'#storm-map [data-open][data-port="{dest}"] text')
        expect(page.locator("#storm-result")).to_contain_text("План готов")
        page.tap("#storm-undo")
        page.tap("#storm-redo")
        page.tap("#storm-speed")
        page.tap("#storm-run")
        expect(page.locator("#storm-result")).to_have_class("win", timeout=15000)
        page.tap("#storm-next")
        expect(page.locator("#storm-picker")).to_have_value("1")
        page.tap("#storm-run")
        expect(page.locator("#storm-result")).to_have_class("bad", timeout=15000)
        page.tap("#storm-fix")
        expect(page.locator("#storm-advice")).to_be_visible()
        expect(page.locator("#storm-command")).to_be_focused()
        page.select_option("#storm-picker", "25")
        for w, h in [(320, 568), (568, 320), (390, 844), (844, 390), (1024, 768), (1440, 900)]:
            page.set_viewport_size({"width": w, "height": h})
            assert page.eval_on_selector("#storm-room", "r => r.scrollWidth <= r.clientWidth"), (w, h)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (w, h)
            assert page.evaluate("document.getAnimations().length") == 0
        page.keyboard.press("Escape")
        expect(page.locator("#storm-room")).to_be_hidden()
        assert not errors, errors
        print("PASS storm touch, keyboard, zoom, tides, hints, history, speed, recovery and reduced motion")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel")
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel)
