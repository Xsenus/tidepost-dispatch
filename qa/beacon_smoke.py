"""Verify timed harbour lights, early-arrival recovery and all five beacon circuits."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from browser_smoke import Handler, ROOT, install_game_clock
from playwright.sync_api import expect
from yandex_preview_smoke import sandbox_resources


REPLAY = """({rows, reduced}) => {
  const e = id => document.getElementById('storm-' + id);
  const strip = document.getElementById('beacon-band');
  const text = id => e(id).textContent;
  let orders = 0, signals = 0, steps = 0, waves = 0;
  for (const [i, {id, plan, arrival}] of rows.entries()) {
    if (i) e('next').click();
    const svg = e('map').firstElementChild;
    const ok = (condition, message) => { if (!condition) throw Error(id + ' ' + message); };
    ok(e('picker').value === String(i) && text('score') === i + ' / 40', 'score');
    ok(strip.children.length === arrival + 1 && strip.firstChild.hasAttribute('data-now'), 'timeline');
    for (const box of [e('room'), e('body'), e('orders'), strip.parentElement])
      ok(box.scrollWidth <= box.clientWidth+1, 'overflow ' + box.id);
    // The rail runs between thumb centres. Its endpoint labels use the
    // padding inside the enclosing slider, including a three-letter marker.
    const track = strip.parentElement.getBoundingClientRect();
    let edge = track.left;
    for (const lamp of strip.children) {
      const rect = lamp.getBoundingClientRect();
      ok(rect.left >= edge - .5 && rect.right <= track.right + .5, 'clipped or overlapping marker');
      edge = rect.right;
    }
    const calls = [];
    for (let t = 0; t < arrival; t++) {
      for (const [boat, row] of Object.entries(plan)) {
        if (!row[t]) continue;
        e('orders').querySelector('[data-boat="'+boat+'"][data-tick="'+t+'"]').click();
        const port = svg.querySelector('[data-port="'+row[t]+'"][data-open]');
        ok(port, 'missing ' + [boat, t, row[t]]);
        port.dispatchEvent(new MouseEvent('click', {bubbles:true}));
        orders++;
        if (!row.slice(t+1).some(Boolean)) calls.push([boat, row[t]]);
      }
    }
    ok(calls.length === Object.keys(plan).length, 'missing orders');
    for (const ticket of Array.from(e('relays').children)) {
      const boat = ticket.querySelector('b').textContent.split(' → ')[1][0];
      const first = plan[boat].findIndex(Boolean);
      ok(!ticket.disabled, 'missing receiver');
      ticket.click();
      ok(e('command').value === plan[boat][first] && text('caption').endsWith('такт ' + first),
         'jump to pickup');
    }
    ok(text('score') === i + ' / 40', 'draft earned a light');
    for (let t = 1; t <= arrival; t++) {
      e('step').click();
      steps++;
      ok(svg === e('map').firstElementChild, 'map rebuilt');
      ok(strip.querySelector('[data-now]') === strip.children[t], 'time ' + t);
      const expected = strip.children[t].dataset.ships || '';
      const actual = [...svg.querySelectorAll('[data-signal]')].map(p => p.dataset.port);
      const landed = [...e('fleet').querySelectorAll('[data-delivered] b')].map(b=>b.textContent[0]);
      const due = calls.filter(([boat]) => expected.includes(boat));
      ok(due.every(([boat, port]) => actual.includes(port) && landed.includes(boat)), 'wrong signal ' + t);
      ok(actual.length === new Set(due.map(c=>c[1])).size, 'extra light');
      signals += expected.length;
      for (const flare of svg.querySelectorAll('[data-flare]')) {
        const on = !!flare.closest('[data-signal]');
        ok((+getComputedStyle(flare).opacity > 0) === on, 'lens ' + t);
        const count = flare.getAnimations().length;
        ok(count === Number(on && !reduced), 'animation ' + t);
        waves += count;
      }
    }
    ok(e('result').classList.contains('win') && text('score') === (i+1) + ' / 40', 'award');
  }
  return {orders, signals, steps, waves};
}"""


def check(dist, captures):
    rows = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "qa/beacons.mjs"], cwd=ROOT))
    assert len(rows) == 40
    with sandbox_resources(partial(Handler, directory=dist), None) as (url, browser, _):
        for width, height in [(320, 640), (1440, 940)]:
            reduced = width == 320
            page = browser.new_page(viewport={"width": width, "height": height}, has_touch=True,
                                    reduced_motion="reduce" if reduced else "no-preference")
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            install_game_clock(page)
            page.goto(url)
            page.select_option("#move-0", "H")
            page.tap("#beacon-open")
            page.tap('#storm-map [data-port="H"] text')
            expect(page.locator('#storm-map [data-port="D"]')).not_to_have_attribute("data-open", "")
            page.select_option("#storm-command", "D")
            page.tap("#storm-step")
            expect(page.locator("#storm-result")).to_have_class("bad")
            expect(page.locator("#storm-result")).to_contain_text("на такте 2")
            expect(page.locator("#storm-score")).to_have_text("0 / 40")
            page.tap("#storm-fix")
            expect(page.locator("#storm-command")).to_be_focused()
            page.tap("#storm-undo")
            page.tap("#storm-wait")
            page.tap('#storm-map [data-port="D"] text')
            page.tap("#storm-speed")
            page.tap("#storm-run")
            page.clock.run_for(240)
            page.tap("#storm-run")
            page.clock.run_for(1400)
            expect(page.locator("#storm-time")).to_contain_text("Такт 1 из")
            page.tap("#storm-back")
            page.tap("#storm-close")
            page.reload()
            page.tap("#beacon-open")
            expect(page.locator('#storm-orders [data-kind="order"]')).to_have_count(2)
            page.tap("#storm-close")
            page.close()
            assert not errors, errors
            # A separate profile starts without the previous player's progress.
            page = browser.new_page(viewport={"width": width, "height": height},
                                    reduced_motion="reduce" if reduced else "no-preference")
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url)
            page.select_option("#move-0", "H")
            if captures and not reduced:
                page.evaluate("document.activeElement.blur()")
                page.screenshot(path=captures / "harbour.png", full_page=True)
            previous = page.evaluate("Object.fromEntries(Object.entries(localStorage))")
            page.click("#beacon-open")
            stats = page.evaluate(REPLAY, {"rows": rows, "reduced": reduced})
            assert stats["steps"] == sum(r["arrival"] for r in rows)
            assert stats["signals"] == sum(len(r["plan"]) for r in rows)
            assert not errors, errors
            if captures:
                page.evaluate("document.activeElement.blur(); document.getElementById('storm-room').scrollTop = 0")
                page.wait_for_timeout(800)
                page.screenshot(path=captures / f"beacons-{width}.png")
            page.click("#storm-next")
            expect(page.locator("#beacon-open")).to_be_focused()
            expect(page.locator("#move-0")).to_have_value("H")
            current = page.evaluate("Object.fromEntries(Object.entries(localStorage))")
            assert {k: v for k, v in current.items() if not k.startswith("tidepost.beacon.")} == previous
            assert len(current) - len(previous) == 80
            page.reload()
            expect(page.locator("#beacon-total")).to_have_text("40 / 40")
            for entry in ["#return-open", "#storm-open"]:
                page.click(entry)
                expect(page.locator("#storm-seek")).to_be_visible()
                expect(page.locator("#storm-score")).to_have_text("0 / 32")
                page.click("#storm-close")
            assert not errors, errors
            # Simulate updating a device with the complete previous four
            # circuits. Keep those exact proofs from the real UI replay.
            old = {k: v for k, v in current.items()
                   if any(k.startswith(f"tidepost.beacon.v1.{row['id']}.") for row in rows[:32])}
            assert len(old) == 64
            legacy = browser.new_page(viewport={"width": width, "height": height})
            legacy.on("pageerror", lambda error: errors.append(str(error)))
            legacy.goto(url)
            legacy.evaluate("entries => Object.assign(localStorage, entries)", old)
            legacy.reload()
            expect(legacy.locator("#beacon-total")).to_have_text("32 / 40")
            legacy.click("#beacon-open")
            expect(legacy.locator("#storm-picker")).to_have_value("32")
            expect(legacy.locator("#storm-series")).to_contain_text("Тройной сигнал")
            expect(legacy.locator("#beacon-band [data-ships]")).to_have_attribute("data-ships", "ABC")
            assert legacy.evaluate("keys => keys.every(([k,v]) => localStorage[k] === v)", list(old.items()))
            legacy.close()
            assert not errors, errors
            print("PASS", width, stats, "transfer jumps, early approach, pause, isolated and legacy saves")
            page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--captures", type=Path)
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    check(args.dist.resolve(), args.captures)
