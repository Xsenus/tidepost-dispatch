"""Replay the complete catalog with chart input, without preloading save data.

The fast sweep sends DOM events and inspects Web Animation keyframes. It
doesn't wait for each animation to end. Separate touch tests use hit testing.
"""
import argparse
import json
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources

PLAY = """batch => {
  const byId = id => document.getElementById(id);
  const change = (id, value) => {
    const el = byId(id);
    if (el.value === value) return;
    el.value = value;
    if (el.value !== value) throw Error("Missing " + value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  let frames = 0, motions = 0, departures = 0;
  for (const { id, replay, deliveryTick, tier } of batch) {
    const chapter = Math.ceil(Number(id.slice(3)) / 8);
    change("chapters", String(chapter).padStart(2, "0"));
    change("levels", id);
    if (byId("tier").textContent !== tier + " из 5") throw Error(id + " tier");
    const svg = document.querySelector("#map svg");
    const boats = Array.from(document.querySelectorAll("#boats button"));
    for (let t = 0; t < deliveryTick; t++) {
      for (const [boat, orders] of Object.entries(replay)) {
        if (!orders[t]) continue;
        const control = boats.findIndex(b => b.textContent.startsWith(boat + " ·"));
        byId("boats").children[control].click();
        byId("row-" + t).querySelector("button").click();
        const port = svg.querySelector('[data-open][data-port="' + orders[t] + '"] text');
        if (!port) throw Error([id, t, boat, orders[t], "missing port"].join(" "));
        port.dispatchEvent(new MouseEvent("click", {bubbles:true}));
        if (byId("move-" + t).value !== orders[t]) throw Error(id + " input");
        departures++;
      }
    }
    if (byId("levels").selectedOptions[0].textContent.endsWith("✓"))
      throw Error(id + " preview earned a stamp");
    byId("rewind").click();
    for (let t = 1; t <= deliveryTick; t++) {
      byId("step").click();
      if (document.querySelector("#map svg") !== svg || !byId("clock").textContent.startsWith("Такт " + t + " ·"))
        throw Error(id + " wrong scene or tick " + t);
      if (svg.querySelectorAll("[data-boat]").length !== boats.length)
        throw Error(id + " missing hull");
      for (const hull of svg.querySelectorAll("[data-boat]")) {
        const animations = hull.getAnimations();
        if (animations.length > 1) throw Error(id + " duplicated motion");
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
    if (document.documentElement.scrollWidth > innerWidth) throw Error(id + " overflow");
  }
  return [frames, motions, departures];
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
    print('PASS touch, undo, wait, manual dispatch, speed, tide and adaptive hint')


def check(dist, channel):
    rows = json.loads((ROOT / 'qa/catalog.json').read_bytes())['levels']
    assert len(rows) == 1000
    with sandbox_resources(partial(Handler, directory=dist), channel) as (base, browser, _):
        touch = browser.new_page(viewport={'width': 320, 'height': 568}, has_touch=True, reduced_motion='reduce')
        touches(touch, base)
        touch.close()
        page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='no-preference')
        errors = []
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(base)
        totals = [0, 0, 0]
        for start in range(0, len(rows), 10):
            measured = page.evaluate(PLAY, rows[start:start+10])
            totals = [a+b for a, b in zip(totals, measured)]
            assert not errors, errors
            if (start+10) % 100 == 0:
                print(start+10, 'contracts checked', flush=True)
        assert totals[0] == sum(row['deliveryTick'] for row in rows)
        assert totals[1] >= totals[2] > 0, totals
        page.reload()
        expect(page.locator('#progress')).to_have_text('1000 / 1000')
        assert not errors, errors
        print('PASS %d ticks, %d animations, %d departures, 1000 stamps after reload' % tuple(totals))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--channel')
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel)
