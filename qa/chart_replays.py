"""Replay the complete catalog with chart input, without preloading save data.

The fast sweep sends DOM events and inspects Web Animation keyframes. It
doesn't wait for each animation to end. Separate touch tests use hit testing.
"""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources

PLAY = """({batch, bridge}) => {
  const byId = id => document.getElementById(id);
  const change = (id, value) => {
    const el = byId(id);
    if (el.value === value) return;
    el.value = value;
    if (el.value !== value) throw Error("Missing " + value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  let frames = 0, motions = 0, departures = 0, transfers = 0, deliveries = 0;
  for (const { id, replay, deliveryTick, tier, expected } of batch) {
    const chapter = Math.ceil(Number(id.slice(3)) / 8);
    change("chapters", String(chapter).padStart(2, "0"));
    change("levels", id);
    if (byId("tier").textContent !== tier + " из 5") throw Error(id + " tier");
    if (bridge) byId("bridge-toggle").click();
    const svg = document.querySelector("#map svg");
    if (bridge && (!byId("bridge").open || !byId("bridge").contains(svg)))
      throw Error(id + " bridge missing");
    const strip = byId("relays");
    const receivers = Object.entries(expected).filter(([, boat]) => boat.from);
    if (strip.hidden !== !receivers.length || strip.childElementCount !== receivers.length ||
        (bridge && !byId("bridge-relays").contains(strip))) throw Error(id + " relay setup");
    const positions = Array.from(byId("positions").children);
    const boats = Array.from(document.querySelectorAll("#boats button"));
    for (let t = 0; t < deliveryTick; t++) {
      for (const [boat, orders] of Object.entries(replay)) {
        if (!orders[t]) continue;
        const control = boats.findIndex(b => b.textContent.startsWith(boat + " ·"));
        if (bridge) {
          byId("bridge-fleet").children[control].click();
          byId("seek").value = String(t);
          byId("seek").dispatchEvent(new Event("input"));
        } else {
          byId("boats").children[control].click();
          byId("row-" + t).querySelector("button").click();
        }
        const port = svg.querySelector('[data-open][data-port="' + orders[t] + '"] text');
        if (!port) throw Error([id, t, boat, orders[t], "missing port"].join(" "));
        port.dispatchEvent(new MouseEvent("click", {bubbles:true}));
        if (byId("move-" + t).value !== orders[t]) throw Error(id + " input");
        departures++;
      }
    }
    if (byId("levels").selectedOptions[0].textContent.endsWith("✓"))
      throw Error(id + " preview earned a stamp");
    byId(bridge ? "bridge-back" : "rewind").click();
    for (let t = 1; t <= deliveryTick; t++) {
      const previous = new Map(Array.from(svg.querySelectorAll("[data-boat]"), b =>
        [b.dataset.boat, b.firstElementChild.getAttribute("transform")]));
      byId(bridge ? "bridge-step" : "step").click();
      if (document.querySelector("#map svg") !== svg || !byId("clock").textContent.startsWith("Такт " + t + " ·"))
        throw Error(id + " wrong scene or tick " + t);
      const current = byId("rows").querySelector(".current");
      if (current !== byId("row-" + t) || current && current.querySelector("button").getAttribute("aria-pressed") !== "true")
        throw Error(id + " cursor mismatch");
      if (positions.length !== boats.length || positions.some((p, i) =>
          byId("positions").children[i] !== p || !p.textContent.startsWith(boats[i].textContent[0] + " ·") ||
          p.textContent.includes("доставлено") !== (expected[p.textContent[0]].arrival <= t)))
        throw Error(id + " text positions");
      if (svg.querySelectorAll("[data-boat]").length !== boats.length)
        throw Error(id + " missing hull");
      for (const [i, [name, boat]] of receivers.entries()) {
        const source = expected[boat.from].arrival;
        const wanted = t >= boat.arrival ? "done" : t >= boat.pickup ? "aboard" :
          t > source ? "ready" : t === source ? "landing" : "waiting";
        const ticket = strip.children[i];
        if (!ticket.disabled || ticket.dataset.relay !== wanted ||
            !ticket.textContent.startsWith(boat.from + " → " + name))
          throw Error([id, name, t, "relay status", ticket.dataset.relay, wanted].join(" "));
      }
      for (const hull of svg.querySelectorAll("[data-boat]")) {
        const animations = hull.getAnimations();
        const boat = hull.dataset.boat;
        const moved = previous.get(boat) !== hull.firstElementChild.getAttribute("transform");
        if (animations.length !== Number(moved)) throw Error(id + " missing or duplicated motion");
        const expectedBoat = expected[boat];
        const sender = expectedBoat.pickup === t ? expectedBoat.from : undefined;
        const transfer = hull.querySelector("[data-transfer]");
        const badge = hull.querySelector("[data-delivered]");
        const arrived = expectedBoat.arrival === t;
        if (transfer?.dataset.transfer !== sender || !!badge !== (expectedBoat.arrival <= t))
          throw Error([id,boat,t,"incorrect mail status"].join(" "));
        if (sender) transfers++;
        if (arrived) deliveries++;
        const letters = hull.querySelector("[data-letter]")?.getAnimations() ?? [];
        const stamps = badge?.getAnimations() ?? [];
        if (letters.length !== Number(!!sender || arrived) || stamps.length !== Number(arrived))
          throw Error([id,boat,t,"missing or duplicated mail animation"].join(" "));
        for (const effect of [...letters,...stamps]) {
          const keys = effect.effect.getKeyframes();
          if (keys.length < 2 || keys.some(k => /NaN|Infinity/.test(k.transform)) ||
              effect.effect.getTiming().duration <= 0)
            throw Error(id + " invalid letter or stamp keyframe");
        }
        for (const animation of animations) {
          const keys = animation.effect.getKeyframes();
          if (animation.effect.getTiming().duration !== 320 || keys.length < 2 ||
              keys.some(k => !k.transform || /NaN|Infinity/.test(k.transform)) ||
              !new DOMMatrix(keys.at(-1).transform).isIdentity)
            throw Error(id + " invalid motion");
          motions++;
        }
      }
      frames++;
    }
    if (!byId("result").matches(".win") || !byId("result").querySelector(".challenge")?.textContent ||
        !byId("levels").selectedOptions[0].textContent.endsWith("✓"))
      throw Error(id + " no victory");
    if (bridge) {
      const summary = byId("progress").textContent;
      byId("bridge-review").click();
      for (let t = deliveryTick; t >= 0; t--) {
        const events = byId("review-events").children;
        if (byId("review-report").hidden || !byId("review-problem").hidden ||
            events.length !== boats.length || byId("review-seek").valueAsNumber !== t ||
            !byId("clock").textContent.startsWith("Такт " + t + " ·") ||
            svg.querySelector("[data-open]")) throw Error(id + " review state " + t);
        for (const event of events) {
          const boat = expected[event.querySelector("b").textContent[0]];
          if ((event.dataset.event === "delivery") !== (boat.arrival === t) ||
              (event.dataset.event === "transfer") !== (boat.pickup === t + 1))
            throw Error(id + " review mail " + t);
        }
        if (t) byId("review-prev").click();
      }
      byId("review-return").click();
      if (byId("progress").textContent !== summary || !byId("clock").textContent.startsWith("Такт " + deliveryTick + " ·"))
        throw Error(id + " review restore");
      if (byId("bridge").scrollWidth > innerWidth || byId("helm").scrollWidth > byId("helm").clientWidth)
        throw Error(id + " bridge overflow");
      byId("bridge-close").click();
    }
    if (document.documentElement.scrollWidth > innerWidth) throw Error(id + " overflow");
  }
  return [frames, motions, departures, transfers, deliveries];
}"""


def touches(page, base):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(base)
    click = lambda port: page.locator(f'[data-port="{port}"][data-open] text').tap()
    click('H')
    page.locator('#undo').tap()
    expect(page.locator('#move-0')).to_have_value('')
    expect(page.locator('#undo')).to_be_disabled()
    page.locator('#wait').tap()
    expect(page.locator('#clock')).to_contain_text('Такт 1')
    page.locator('#undo').tap()
    expect(page.locator('#clock')).to_contain_text('Такт 0')
    click('H')
    click('D')
    expect(page.locator('#progress')).to_have_text('0 / 1000')
    page.locator('#map-run').tap()
    expect(page.locator('#map-run')).to_have_text('Итог')
    expect(page.locator('.challenge')).to_contain_text('Минимум')
    page.locator('#map-run').tap()
    expect(page.locator('#next-contract')).to_be_focused()
    page.locator('#next-contract').tap()
    click('H')
    expect(page.locator('[data-open][data-port="D"]')).to_have_count(0)
    page.locator('#wait').tap()
    click('D')
    page.locator('#speed').tap()
    expect(page.locator('#speed')).to_have_text('2×')
    page.locator('#map-run').tap()
    expect(page.locator('#result')).to_have_class('win')
    open_contract(page, 'TP-0003')
    click('S')
    expect(page.locator('#clock')).to_contain_text('Такт 2')
    page.locator('#hint').tap()
    page.locator('#more-clue').tap()
    expect(page.locator('#move-clue')).to_contain_text('→ Маяк')
    page.locator('#more-clue').tap()
    expect(page.locator('#move-2')).to_be_focused()
    expect(page.locator('#move-2')).to_have_value('')
    assert not errors, errors
    open_contract(page, "TP-0005")
    ticket = page.locator("#relays button")
    expect(ticket).to_be_disabled()
    click("H")
    expect(ticket).to_be_enabled()
    page.locator("#bridge-toggle").tap()
    page.locator("#bridge-relays button").tap()
    expect(page.locator("#clock")).to_contain_text("Такт 2")
    page.locator("#bridge-close").tap()
    expect(page.locator("#move-2")).to_have_value("")
    page.select_option("#move-1", "D")
    expect(ticket).to_have_attribute("data-relay", "error")
    ticket.tap()
    expect(page.locator("#clock")).to_contain_text("Такт 1")
    expect(page.locator("#move-1")).to_have_value("D")
    page.locator("#undo").tap()
    ticket.tap()
    click("D")
    expect(page.locator("#move-2")).to_have_value("D")
    assert not errors, errors
    print('PASS touch, undo, wait, manual dispatch, speed, tide, adaptive hint and transfer correction')


def check(dist, channel, bridge=False):
    rows = json.loads((ROOT / 'qa/catalog.json').read_bytes())['levels']
    assert len(rows) == 1000
    # Derive expected mail events from simulation, independently of SVG and CSS.
    events = json.loads(subprocess.check_output([
        'node', '--experimental-strip-types', '--input-type=module', '-e', """
        import {readFileSync} from "node:fs";
        import {levels} from "./src/levels.ts";
        import {simulate} from "./src/core.ts";
        const records = JSON.parse(readFileSync("qa/catalog.json")).levels;
        console.log(JSON.stringify(levels.map((level, i) => {
          const {replay, id} = records[i];
          if (id !== level.id) throw Error(id);
          const end = simulate(level, replay).frames.at(-1);
          return Object.fromEntries(level.boats.map((b, j) => [b.id, {
            arrival:end.hulls[j].arrived, from:b.from,
            pickup:b.from ? replay[b.id].findIndex(Boolean) + 1 : null
          }]));
        })));
        """
    ], cwd=ROOT))
    for row, expected in zip(rows, events, strict=True):
        row["expected"] = expected
    with sandbox_resources(partial(Handler, directory=dist), channel) as (base, browser, _):
        touch = browser.new_page(viewport={'width': 320, 'height': 568}, has_touch=True, reduced_motion='reduce')
        touches(touch, base)
        touch.close()
        page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='no-preference')
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(base)
        totals = [0] * 5
        for start in range(0, len(rows), 10):
            measured = page.evaluate(PLAY, {"batch": rows[start:start+10], "bridge": bridge})
            totals = [a+b for a, b in zip(totals, measured)]
            assert not errors, errors
            if (start+10) % 100 == 0:
                print(start+10, 'contracts checked', flush=True)
        assert totals[0] == sum(row['deliveryTick'] for row in rows)
        assert totals[1] >= totals[2] > 0, totals
        page.reload()
        expect(page.locator('#progress')).to_have_text('1000 / 1000')
        assert not errors, errors
        assert totals[3] == sum(bool(b.get("from")) for entry in events for b in entry.values())
        assert totals[4] == sum(map(len, events))
        print('PASS %d ticks, %d motions, %d departures, %d handoffs, %d seals, 1000 stamps after reload' % tuple(totals))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--channel')
    parser.add_argument('--bridge', action='store_true', help='Use the bridge and step back through every review frame')
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel, args.bridge)
