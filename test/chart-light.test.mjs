import test from "node:test";
import assert from "node:assert/strict";
import { chapter, levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { lighting, lightCycle } from "../src/chart-light.ts";
import { layout } from "../src/chart-layout.ts";
import { ocean } from "../src/chart-art.ts";
import { chart } from "../src/chart.ts";

test("Solar positions, shadows, reflections and windows follow every campaign clock", t => {
  let ticks = 0;
  const stages = new Set();
  for (const level of levels) {
    const map = layout(level);
    const series = Number(chapter(level.id).number);
    const at = tick => lighting(map, series, level.horizon, tick, false);
    let previous;
    for (let tick = 0; tick <= level.horizon; tick++) {
      const light = at(tick), { sun, shadow, reflection, lamps } = light.layers;
      if (previous) {
        assert.ok(sun.x > previous.sun.x, level.id);
        assert.ok(shadow.x < previous.shadow.x, level.id);
      }
      assert.equal(sun.x, reflection.x);
      assert.equal(reflection.y, light.height);
      assert.ok(sun.y > 0 && sun.y < light.height);
      assert.ok(lamps.opacity >= 0 && lamps.opacity <= 1);
      if (map.title !== undefined)
        assert.ok(sun.x < map.title - 14 || sun.x > map.title + 150, level.id);
      stages.add(light.period);
      previous = light.layers;
      ticks++;
    }
    assert.equal(at(0).period, "рассвет");
    assert.equal(at(level.horizon).period, "сумерки");
    assert.ok(at(0).layers.lamps.opacity < at(level.horizon).layers.lamps.opacity);
  }
  assert.deepEqual([...stages].sort(), ["рассвет", "день", "закат", "сумерки"].sort());
  t.diagnostic(`${levels.length} charts and ${ticks} integer clock positions`);
});

test("Amber return skies leave all fairways and islands in place, including night coasts", t => {
  const ink = value => Array.from(value.matchAll(/data-lane=".*?\/>/g), m => m[0]);
  const areas = new Set();
  let count = 0;
  for (const trip of returns) {
    const level = returnLevel(trip);
    const frame = simulate(level, empty(level)).frames[0];
    const normal = chart(level, frame);
    const back = chart(level, frame, undefined, undefined, undefined, undefined, true);
    const end = chart(level, { ...frame, tick: level.horizon }, undefined, undefined, undefined, undefined, true);
    assert.equal(normal.includes("data-homeward="), false);
    assert.match(back, /data-homeward=""/);
    assert.match(back, /data-daylight="закат"/);
    assert.match(end, /data-daylight="сумерки"/);
    assert.match(back, /data-lanterns=""/);
    assert.doesNotMatch(back, /data-barrier=|data-storm=|<animate|<image|<filter|undefined|NaN|Infinity/);
    const region = back.match(/data-atmosphere="(\w+)"/)[1];
    assert.equal(region, normal.match(/data-atmosphere="(\w+)"/)[1]);
    areas.add(region);
    assert.deepEqual(ink(back), ink(normal));
    assert.equal(ink(back).length, level.lanes.length);
    assert.equal(back.match(/data-windows="/g).length, level.ports.length);
    assert.ok(back.match(/href="#flying-lamp"/g).length >= 2, level.id);
    assert.ok(back.includes('href="#sky-ember"'));
    const ids = Array.from(back.matchAll(/ id="([^"]+)"/g), m => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    for (const [, id] of back.matchAll(/(?:href="#|url\(#)([\w-]+)/g))
      assert.ok(ids.includes(id), level.id + " missing " + id);
    count += back.match(/href="#flying-lamp"/g).length;
  }
  t.diagnostic(`${returns.length} return journeys, ${areas.size} regions, ${count} paper lanterns`);
});

test("Only advancing ticks move the sky. Reduced motion and rewind commit the final state immediately", () => {
  const level = levels[0], map = layout(level);
  const at = tick => lighting(map, 1, 4, tick, true);
  const calls = [];
  const attrs = {};
  function element(name) {
    return {
      getAttribute: () => name,
      setAttribute: (k, v) => { attrs[name + k] = v; },
      animate: (frames, timing) => {
        calls.push({ name, frames, timing });
        return { name };
      },
    };
  }
  const apply = lightCycle({
    querySelector: () => element("sky"),
    querySelectorAll: () => Object.keys(at(0).layers).map(element),
  }, at(0));
  const active = [];
  apply(at(1), 320, active);
  assert.equal(calls.length, active.length);
  assert.ok(calls.some(a => a.name === "near" && a.timing.duration === 320));
  const handles = calls.length;
  apply(at(1), 320, active);
  assert.equal(calls.length, handles);
  apply(at(2), 160, active);
  assert.ok(calls.length - handles < handles);
  const last = calls.length;
  apply(at(4), 0, active);
  assert.equal(attrs["skydata-daylight"], "сумерки");
  assert.equal(attrs.neartransform, "translate(-9,-18)");
  apply(at(0), 0, active);
  assert.equal(attrs.neartransform, "translate(0,0)");
  assert.equal(calls.length, last);

  const poster = ocean(1, false, map);
  assert.match(poster, /data-daylight="день"/);
  assert.doesNotMatch(poster, /data-lanterns=|gale-sky/);
});
