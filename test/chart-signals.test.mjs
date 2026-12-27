import test from "node:test";
import assert from "node:assert/strict";
import { referenceVoyages } from "../qa/reference-voyages.mjs";
import { raceProof } from "../qa/unison-plans.mjs";
import { levels } from "../src/levels.ts";
import { races } from "../src/unison.ts";
import { simulate } from "../src/core.ts";
import { chart } from "../src/chart.ts";
import { salute, lightSignals } from "../src/chart-signals.ts";
import { chartLayout } from "../src/chart-storm.ts";
import { poses } from "../src/chart-layout.ts";
import { placeMail } from "../src/chart-mail.ts";

test("Simultaneous deliveries launch one beam per port and one star per letter, only on arrival", t => {
  const rows = [...referenceVoyages(), ...races.map(r => [levels[r.index], raceProof(r).win])];
  const triples = new Set();
  let pairs = 0, three = 0, shared = 0;
  for (const [level, plan, storm, homeward] of rows) {
    const map = chartLayout(level, storm), s = Math.max(1, map.size);
    const run = simulate(level, plan);
    let fleet = [];
    for (const frame of run.frames) {
      const previous = fleet;
      fleet = poses(level, map, frame, previous);
      for (const p of fleet) {
        const last = previous.find(q => q.hull.id === p.hull.id);
        if (last) p.reverse = Math.abs(last.x - p.x) > 3 ? p.x < last.x : last.reverse;
      }
      placeMail(level, frame, fleet, map);
      const at = level.id + "/" + frame.tick;
      const ink = salute(frame, map, fleet);
      const arrivals = frame.hulls.filter(h => h.arrived === frame.tick);
      if (arrivals.length < 2) {
        assert.equal(ink, "", at);
        continue;
      }
      const ports = new Set(arrivals.map(h => h.port));
      const count = arrivals.length;
      if (count === 2) pairs++;
      else { three++; triples.add(ports.size); }
      if (count > ports.size) shared++;
      const svg = chart(level, frame, undefined, undefined, undefined, storm, homeward);
      for (const result of [ink, svg]) {
        assert.ok(result.includes(`data-salute="${count}"`), at);
        assert.deepEqual([...result.matchAll(/data-ray="(\w+)"/g)].map(m => m[1]).sort(), [...ports].sort(), at);
        assert.deepEqual([...result.matchAll(/data-star="(\w+)"/g)].map(m => m[1]).sort(),
          arrivals.map(h => h.id).sort(), at);
        assert.doesNotMatch(result, /NaN|Infinity/, at);
      }
      assert.ok(svg.indexOf("data-salute") < svg.indexOf("data-routes"), at);
      const points = Array.from(ink.matchAll(/translate\(([\d.]+),([\d.]+)\)">\s*<g data-star=/g),
        ([, x, y]) => [Number(x), Number(y)]);
      assert.equal(points.length, count, at);
      for (const [i, [x, y]] of points.entries()) {
        assert.ok(y >= 12 && y <= 25 && x >= 12 && x <= 488, at);
        if (i) assert.ok(x - points[i - 1][0] >= 22, at);
        if (map.title !== undefined) assert.ok(x < map.title - 22 || x > map.title + 153, at);
        for (const p of fleet) {
          const [u, v] = p.mail;
          assert.ok(Math.abs(x - p.x - u * s) >= 11 + 9 * s || Math.abs(y - p.y - v * s) >= 11 + 9 * s, at);
        }
      }
    }
  }
  assert.deepEqual([...triples].sort(), [1, 2, 3]);
  assert.ok(pairs && shared);
  t.diagnostic(`${rows.length} voyages, ${pairs} pairs, ${three} triples, ${shared} shared destinations`);
});

test("Rays lead stars at both speeds and all effects join the chart cancellation list", () => {
  for (const duration of [160, 320]) {
    const targets = [false, true, true].map(star => ({
      hasAttribute: name => name === "data-star" && star,
      animate: (keys, time) => ({ keys, time }),
    }));
    const active = [];
    lightSignals({ querySelectorAll: () => targets }, duration, active);
    assert.equal(active.length, 3);
    assert.ok(active[0].keys[1].offset < active[1].keys[1].offset);
    for (const { keys, time } of active) {
      assert.ok(time > duration && time < duration * 1.5);
      assert.equal(keys[0].opacity, 0);
      assert.equal(keys.at(-1).transform, "none");
      assert.ok(keys.at(-1).opacity > 0);
    }
  }
});
