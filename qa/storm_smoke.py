"""Play 32 storm detours and 32 return trips. No seeded drafts or stamps."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources


REPLAY = """({rows, homeward}) => {
  const e = id => document.getElementById("storm-" + id);
  const click = id => e(id).click();
  const set = (id, value) => {
    const field = e(id);
    if (field.disabled) throw Error("Disabled " + id);
    field.value = value;
    if (field.value !== String(value)) throw Error("Missing " + value);
    field.dispatchEvent(new Event("change", {bubbles: true}));
  };
  if (e("room").hasAttribute("data-homeward") !== homeward) throw Error("wrong voyage");
  const total = document.getElementById(homeward ? "return-total" : "watch-total");
  const other = document.getElementById(homeward ? "watch-total" : "return-total");
  const prior = other.textContent;
  let orders = 0, steps = 0;
  for (const [index, {id, plan, arrival}] of rows.entries()) {
    if (index && index % 8) click("next");
    else set("picker", index);
    if (e("picker").value !== String(index)) throw Error("wrong route " + id);
    const svg = e("map").querySelector("svg");
    if (svg.querySelectorAll("[data-barrier]").length !== (homeward ? 0 : 1) ||
        e("lights").querySelectorAll("button[aria-current]").length !== 1) throw Error(id);
    if (homeward && !e("pass").textContent.endsWith("№ " + Number(id.slice(3))))
      throw Error("wrong return contract " + id);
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
    if (!e("result").matches(".win") || e("score").textContent !== (index+1) + " / 32" ||
        other.textContent !== prior || total.textContent !== e("score").textContent)
      throw Error(id + " " + e("result").textContent);
    if (!e("lights").querySelector("[aria-current][data-lit]")) throw Error("missing light " + id);
  }
  return {orders, steps};
}"""


def play_series(page, homeward):
    name = "returns" if homeward else "storms"
    entry = "#return-open" if homeward else "#storm-open"
    rows = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", f"qa/{name}.mjs"], cwd=ROOT))
    assert len(rows) == 32
    previous = page.evaluate("Object.fromEntries(Object.entries(localStorage))")
    page.click(entry)
    expect(page.locator("#storm-title")).to_have_text("Обратная почта" if homeward else "Штормовая вахта")
    result = page.evaluate(REPLAY, {"rows": rows, "homeward": homeward})
    assert result == {"orders": 147 if homeward else 148, "steps": sum(r["arrival"] for r in rows)}, result
    expect(page.locator("#storm-next")).to_have_text("В кампанию")
    page.click("#storm-next")
    expect(page.locator(entry)).to_be_focused()
    expect(page.locator("#map svg")).to_have_count(1)
    expect(page.locator(".mast .mix")).to_have_count(1)
    expect(page.locator("#move-0")).to_have_value("H")
    # Nothing outside this series, even the other series' drafts, may change.
    prefix = "tidepost.home." if homeward else "tidepost.watch."
    current = page.evaluate("Object.fromEntries(Object.entries(localStorage))")
    assert {k: v for k, v in current.items() if not k.startswith(prefix)} == previous
    saved = {k: json.loads(v) for k, v in current.items() if k.startswith(prefix)}
    assert len(saved) == 64
    for row in rows:
        assert [v for k, v in saved.items() if f".{row['id']}." in k] == [row["plan"]] * 2
    print(f"PASS {len(rows)} {name}, {result['orders']} orders, {result['steps']} steps and isolated saves")


def check_touch(page, entry, route):
    page.set_viewport_size({"width": 390, "height": 844})
    page.tap(entry)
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
    for dest in route:
        if dest:
            page.tap(f'#storm-map [data-open][data-port="{dest}"] text')
        else:
            page.tap("#storm-wait")
    expect(page.locator("#storm-result")).to_contain_text("План готов")
    page.tap("#storm-undo")
    page.tap("#storm-redo")
    if page.locator("#storm-speed").inner_text() != "2×":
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


def check(directory, channel):
    with sandbox_resources(partial(Handler, directory=str(directory)), channel) as (url, browser, _):
        errors = []
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(60000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(url)
        page.select_option("#move-0", "H")
        play_series(page, False)
        expect(page.locator("#return-total")).to_have_text("0 / 32")
        play_series(page, True)
        page.reload()
        expect(page.locator("#watch-total")).to_have_text("32 / 32")
        expect(page.locator("#return-total")).to_have_text("32 / 32")
        expect(page.locator("#progress")).to_have_text("0 / 1000")
        for expected in (True, False):
            for entry, tick, port in [("#storm-open", 1, "H"), ("#return-open", 0, "S")]:
                page.click(entry)
                page.locator(f'#storm-orders [data-tick="{tick}"]').click()
                expect(page.locator("#storm-command")).to_have_value(port if expected else "")
                if expected:
                    page.select_option("#storm-command", "")
                page.click("#storm-close")
            page.reload()
            expect(page.locator("#watch-total")).to_have_text("32 / 32")
            expect(page.locator("#return-total")).to_have_text("32 / 32")
            expect(page.locator("#move-0")).to_have_value("H")
            expect(page.locator("#progress")).to_have_text("0 / 1000")
        page.close()
        print("PASS 64 proofs persist across changed drafts and reloads, campaign draft unchanged")

        page = browser.new_page(has_touch=True, reduced_motion="reduce",
                                viewport={"width": 390, "height": 844})
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.set_default_timeout(60000)
        page.goto(url)
        check_touch(page, "#storm-open", ("", "H", "D"))
        expect(page.locator("#return-total")).to_have_text("0 / 32")
        check_touch(page, "#return-open", ("S", "", "A"))
        expect(page.locator("#watch-total")).to_have_text("1 / 32")
        expect(page.locator("#return-total")).to_have_text("1 / 32")
        expect(page.locator("#progress")).to_have_text("0 / 1000")
        assert not errors, errors
        print("PASS storm and return touch, keyboard, zoom, tides, hints, history, speed, recovery and reduced motion")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel")
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel)
