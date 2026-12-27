"""Drive the Navigator panel in Chromium. --all places all 4,427 real orders through its buttons."""
import argparse
import json
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


# For each boat keep the orders in chronological order. A long passage may
# depend on a different boat's shorter, simultaneous delivery, so retry the
# other boat first. Never write the timetable or localStorage directly.
BATCH = """rows => {
  const el = id => document.getElementById(id);
  const change = (node, value, type="change") => {
    node.value = value;
    node.dispatchEvent(new Event(type, {bubbles:true}));
  };
  let orders = 0;
  for (const {id, replay, deliveryTick} of rows) {
    const chapter = String(Math.ceil(Number(id.slice(3)) / 8)).padStart(2, "0");
    if (el("chapters").value !== chapter) change(el("chapters"), chapter);
    if (el("levels").value !== id) change(el("levels"), id);
    if (el("levels").value !== id) throw Error(id + " load");
    const pending = Object.entries(replay).map(([boat, row]) => ({
      control: Array.from(el("boats").children).find(b => b.textContent.startsWith(boat + " ·")),
      moves: row.map((port,t) => ({boat,t,port})).filter(step => step.port),
    }));
    while (pending.some(b => b.moves.length)) {
      let progress = false;
      for (const {control, moves} of pending) {
        if (!moves.length) continue;
        const {boat, t, port} = moves[0];
        if (control.getAttribute("aria-pressed") !== "true") control.click();
        if (el("seek").valueAsNumber !== t) change(el("seek"), t, "input");
        const button = el("pilot-routes").querySelector(
          'button.sail-now[data-port="'+port+'"][data-depart="'+t+'"]'
        );
        if (!button) continue;
        const cell = el("move-" + t);
        if (cell.value) throw Error(id + " overwrote " + boat + t);
        button.click();
        if (cell.value !== port) throw Error(id + " rejected " + boat + t + " -> " + port);
        moves.shift();
        progress = true;
        orders++;
      }
      if (!progress) throw Error(id + " blocked " + JSON.stringify(pending.map(b => b.moves)));
    }
    // The final inserted command can belong to an earlier-finishing boat.
    if (el("seek").valueAsNumber !== deliveryTick) change(el("seek"), deliveryTick, "input");
    if (!el("course-note").textContent.includes("План готов") ||
        el("levels").selectedOptions[0].textContent.endsWith("✓"))
      throw Error(id + " forecast");
    for (let t = 0; t < deliveryTick; t++) el("step").click();
    if (!el("result").classList.contains("win") || !el("levels").selectedOptions[0].textContent.endsWith("✓"))
      throw Error(id + " delivery");
  }
  return orders;
}"""


def all_contracts(page, base):
    rows = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
    assert len(rows) == 1000
    page.goto(base)
    page.locator("#pilot-toggle").click()
    count = 0
    for start in range(0, len(rows), 10):
        count += page.evaluate(BATCH, rows[start:start + 10])
        if (start + 10) % 100 == 0:
            print(f"PASS {start + 10} contracts · {count} pilot orders", flush=True)
    assert count == 4427
    page.reload()
    expect(page.locator("#progress")).to_have_text("1000 / 1000")
    print("PASS all 1000 deliveries via the Navigator and progress after reload", flush=True)


def fit(page):
    selectors = "#pilot, #pilot-toggle, #pilot-panel, #pilot-routes, #pilot-routes > div, #pilot button"
    overflow = page.locator(selectors).evaluate_all("""nodes => nodes
        .filter(n => n.scrollWidth > n.clientWidth + 1)
        .map(n => [n.id || n.textContent, n.scrollWidth, n.clientWidth])""")
    assert not overflow, overflow


def inspect(page, base):
    get = page.locator
    toggle = get("#pilot-toggle")
    rows = get("#pilot-routes")

    def route(port):
        return rows.locator(f'button[data-port="{port}"]')

    def select_boat(code):
        get("#boats button").filter(has_text=f"{code} ·").click()

    def seek(t):
        get(f"#row-{t} button").click()
        expect(get("#seek")).to_have_value(str(t))

    def finish(ticks, score):
        expect(get("#progress")).to_have_text(f"{score - 1} / 1000")
        expect(get("#course-note")).to_contain_text("План готов")
        for _ in range(ticks):
            get("#step").click()
            expect(rows.locator("[data-port]")).to_have_count(0)
        expect(get("#result.win")).to_be_visible()
        expect(get("#progress")).to_have_text(f"{score} / 1000")

    page.goto(base)
    open_contract(page, "TP-0002")
    expect(get("#pilot-panel")).to_be_hidden()
    toggle.press("Enter")
    expect(toggle).to_have_attribute("aria-expanded", "true")
    toggle.press("ArrowDown")
    expect(route("H")).to_be_focused()
    expect(get("#map [data-approach] path").first).to_be_visible()
    page.keyboard.press("Escape")
    expect(toggle).to_be_focused()
    expect(get("#map [data-approach] path")).to_have_count(0)
    toggle.press("Enter")
    route("H").click()
    expect(get("#move-0")).to_have_value("H")
    expect(get("#seek")).to_have_value("1")
    expect(rows).to_contain_text("фаза 1")
    expect(rows.locator("small").first).to_contain_text("не успеть")
    expect(route("D")).to_have_attribute("data-depart", "2")
    fit(page)
    toggle.press("End")
    expect(route("D")).to_be_focused()
    page.keyboard.press("Home")
    expect(toggle).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(route("D")).to_be_focused()
    before = page.evaluate("JSON.stringify(localStorage)")
    page.keyboard.down("Enter")
    page.keyboard.down("Enter")  # auto-repeat must not confirm a forecast jump
    page.keyboard.up("Enter")
    expect(get("#seek")).to_have_value("2")
    expect(route("D")).to_be_focused()
    expect(get("#move-2")).to_have_value("")
    assert page.evaluate("JSON.stringify(localStorage)") == before
    page.keyboard.press("Enter")
    expect(get("#move-2")).to_have_value("D")
    finish(3, 1)
    rows.locator("button").first.click()
    expect(get("#seek")).to_have_value("0")
    expect(route("H")).to_contain_text("По плану")
    print("PASS 320 px · keyboard, preview, tides, forecast and delivery", flush=True)

    page.set_viewport_size({"width": 1440, "height": 900})
    open_contract(page, "TP-0003")
    route("S").hover()
    expect(get("#map [data-arrival='2']")).to_be_visible()
    get("#move-0").select_option("H")
    # The original order is invalid on turn zero. Seeking past the stop
    # must show a way back, not a button that edits a different cell.
    get("#row-2 button").click()
    expect(get("#pilot-title")).to_have_text("Прогноз остановлен")
    expect(rows.locator("[data-port]")).to_have_count(0)
    expect(rows.locator("button")).to_have_text("К такту 0")
    rows.locator("button").click()
    expect(get("#move-0")).to_have_value("H")
    expect(get("#move-2")).to_have_value("")
    expect(route("S")).to_have_text("Заменить")
    route("S").click()
    expect(get("#seek")).to_have_value("2")
    expect(get("#move-0")).to_have_value("S")
    get("#undo").click()
    expect(get("#move-0")).to_have_value("H")
    route("S").click()
    seek(1)
    expect(get("#pilot-note")).to_contain_text("в пути", ignore_case=True)
    rows.locator("button").first.click()
    expect(get("#seek")).to_have_value("2")
    route("D").click()
    finish(3, 2)

    open_contract(page, "TP-0004")
    for target in "HCD":
        route(target).click()
    select_boat("B")
    route("H").click()
    expect(rows).to_contain_text("Проход занят")
    expect(route("C")).to_have_attribute("data-depart", "2")
    get("#move-2").select_option("C")
    seek(1)
    expect(route("C")).to_have_count(0)
    expect(rows).to_contain_text("приказ")
    get("#move-2").select_option("")
    seek(1)
    route("C").click()
    expect(get("#move-2")).to_have_value("")
    route("C").click()
    route("E").click()
    finish(4, 3)
    print("PASS 1440 px · hover, replacement, undo, long leg, lane occupancy and queue", flush=True)

    page.set_viewport_size({"width": 320, "height": 568})
    open_contract(page, "TP-0005")
    select_boat("B")
    expect(rows).to_contain_text("ждёт письмо")
    expect(rows.locator("button")).to_have_count(0)
    fit(page)
    select_boat("A")
    route("H").click()
    select_boat("B")
    seek(1)
    expect(rows).to_contain_text("с такта 2")
    route("D").click()
    expect(get("#seek")).to_have_value("2")
    route("D").click()
    finish(3, 4)
    open_contract(page, "TP-1000")
    for boat in "ABC":
        select_boat(boat)
        fit(page)
    page.reload()
    expect(get("#progress")).to_have_text("4 / 1000")
    print("PASS 320 px · handoff timing, crowded harbour and reload", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--all", action="store_true")
    args = parser.parse_args()
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, _, ctx):
        tab = ctx.new_page()
        size = (1440, 900) if args.all else (320, 568)
        tab.set_viewport_size({"width": size[0], "height": size[1]})
        failures = []
        tab.on("pageerror", lambda e: failures.append(str(e)))
        (all_contracts if args.all else inspect)(tab, url)
        assert not failures, failures
