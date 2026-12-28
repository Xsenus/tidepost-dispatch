import test from "node:test";
import assert from "node:assert/strict";
import { panorama } from "../src/panorama.ts";
import { chart } from "../src/chart.ts";
import { itinerary } from "../src/chart-route.ts";
import { shoreEffects } from "../src/chart-weather.ts";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";

test("Each coast has a distinct skyline and current, on the same chart geometry", () => {
  const level = levels[0];
  const frame = simulate(level, empty(level)).frames[0];
  const climates = [undefined, undefined, undefined, undefined, "terns", "silk", "embers", "plankton"];
  const palettes = new Set(), drifts = new Set(), lanes = new Set();
  for (let i = 0; i < climates.length; i++) {
    const id = levels[i * 8].id;
    const svg = chart({ ...level, id }, frame);
    assert.equal(svg.match(/data-climate="(\w+)"/)?.[1], climates[i], id);
    palettes.add(svg.match(/<radialGradient id="depth"[^]*?<\/radialGradient>/)?.[0]);
    drifts.add(svg.match(/<g id="drift">([^]*?)<\/defs>/)?.[1]);
    lanes.add(svg.match(/<g data-routes=""[^]*?<\/g>/)?.[0]);
    assert.doesNotMatch(svg, /undefined|NaN|Infinity|<filter|<animate|<image/, id);
    const ids = Array.from(svg.matchAll(/ id="([^"]+)"/g), m => m[1]);
    assert.equal(ids.length, new Set(ids).size, id);
    for (const [, ref] of svg.matchAll(/(?:href="#|url\(#)([\w-]+)/g))
      assert.ok(ids.includes(ref), id + " missing " + ref);
  }
  assert.equal(palettes.size, 8);
  assert.equal(drifts.size, 8);
  assert.equal(lanes.size, 1);
});

test("A supplied full projection avoids a second simulation, including blocked ticks", () => {
  const level = levels[3], draft = empty(level);
  draft.A[0] = "H";
  draft.B[0] = "D"; // invalid simultaneous order
  const full = simulate(level, draft);
  assert.equal(full.status, "blocked");
  const onlyActive = { A: draft.A, get B() { throw Error("unexpected second simulation"); } };
  assert.deepEqual(itinerary(level, onlyActive, "A", full), []);
});

test("A motion-enabled chart reuses its effects across speed changes", () => {
  let builds = 0;
  const target = {
    animate(frames, { duration }) {
      builds++;
      const handle = {
        duration, plays: 1,
        play() { this.plays++; },
        effect: { updateTiming: ({ duration }) => { handle.duration = duration; } },
      };
      return handle;
    },
  };
  const effects = shoreEffects({
    querySelectorAll: selector => selector === "[data-foam]" ? [target] : [],
    querySelector: () => null,
  });
  const active = [];
  for (const duration of [1250, 400, 200, 400]) effects(duration, active);
  assert.equal(builds, 1);
  assert.equal(active[0].plays, 4);
  assert.equal(active[0].duration, 400);
  assert.equal(new Set(active).size, 1);
});

test("Expedition coast illustrations never share paint references with a live chart", () => {
  const stamps = [true, false, true, false, false];
  for (let i = 4; i < 8; i++) {
    const level = levels[i * 8];
    const svg = chart(level, simulate(level, empty(level)).frames[0]) + panorama(i, stamps);
    const ids = Array.from(svg.matchAll(/ id="([^"]+)"/g), m => m[1]);
    assert.equal(ids.length, new Set(ids).size, level.id);
    assert.equal(svg.match(/class="finish-mark"/g).length, 2);
    for (const [, ref] of svg.matchAll(/(?:href="#|url\(#)([\w-]+)/g))
      assert.ok(ids.includes(ref), level.id + " missing " + ref);
  }
});
