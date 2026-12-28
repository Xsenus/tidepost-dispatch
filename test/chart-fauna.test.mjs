import { levels } from "../src/levels.ts";
import { chartLayout } from "../src/chart-storm.ts";
import { dive, nearby } from "../src/chart-fauna.ts";
import { poses } from "../src/chart-layout.ts";
import { sender } from "../src/chart-mail.ts";
import { crossing } from "../src/chart-motion.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { replay as stormPlay } from "../qa/storms.mjs";
import { replay as returnPlay } from "../qa/returns.mjs";
import { simulate } from "../src/core.ts";
import qa from "../qa/catalog.json" with { type: "json" };
import assert from "node:assert/strict";
import test from "node:test";

test("Marine scenes stay clear of every chart and dive before a moving boat reaches them", t => {
  const rows = levels.map((level, i) => [level, qa.levels[i].replay]).concat(
    storms.map(s => [stormLevel(s), stormPlay(s).plan, { original: levels[s.index], lane: s.lane }]),
    returns.map(s => [returnLevel(s), returnPlay(s).plan]));
  assert.equal(rows.length, 1064);
  let swims = 0, dives = 0, arcs = 0;
  for (const [level, plan, storm] of rows) {
    const { id } = level;
    const map = chartLayout(level, storm);
    const pool = map.pool;
    assert.ok(pool && pool.scale >= .5, id);
    const { x, y, scale: k } = pool;
    const clear = (u, v, w, h) => Math.abs(u - x) >= w + 32 * k - .01 ||
      Math.abs(v - y) >= h + 22 * k - .01;
    assert.ok(x - 32 * k >= 11 && x + 32 * k <= 489 && y - 22 * k >= 64 && y + 22 * k <= 255, id);
    const s = Math.max(1, map.size);
    for (const l of map.labels) {
      assert.ok(clear(l.x, l.y, l.width / 2, l.font), id + " label");
      assert.ok(clear(l.x, l.center[1] - 9 * s, 52 * s, 31 * s), id + " island");
    }
    if (map.labels.length <= 3 && map.labels.every(l => l.center[1] < 137))
      assert.ok(clear(47, 221, 30, 34), id + " compass");
    if (map.barrier) assert.ok(clear(map.barrier.x, map.barrier.y, map.barrier.width, 14), id);
    for (const track of map.tracks) assert.ok(clear(...track.buoy, 12, 12), id + " tide");
    for (const track of map.barrier ? [...map.tracks, map.barrier.track] : map.tracks)
      for (let i = 0; i <= 100; i++) assert.ok(clear(...track.at(i / 100), 4, 4), id + " fairway");

    const frames = simulate(level, plan).frames;
    let last = poses(level, map, frames[0]);
    if (!last.some(p => nearby(pool, s, p))) swims++;
    for (const frame of frames.slice(1)) {
      const fleet = poses(level, map, frame, last);
      const start = p => last.find(b => b.hull.id === p.hull.id);
      const waiting = fleet.filter(b => b.hull.port && start(b).hull.port === b.hull.port);
      const previous = last.map(b => b.hull);
      const voyages = fleet.filter(b => !waiting.includes(b)).map(b =>
        crossing(level, map, start(b), b, frame.tick, waiting, !!sender(level, previous, b.hull, frame.tick)));
      const fade = dive(pool, s, voyages);
      if (fade) dives++;
      for (const { samples } of voyages) {
        arcs++;
        for (const p of samples) {
          if (!clear(p.x, p.y - 11 * s, 19 * s, 24 * s)) {
            assert.ok(fade && !fade[1].opacity && !fade[2].opacity, id + " dive");
            assert.ok(fade[1].offset <= p.offset && fade[2].offset >= p.offset, id + " timing");
          }
        }
      }
      last = fleet;
    }
  }
  t.diagnostic(`${rows.length} maps, ${swims} visible at start, ${arcs} arcs and ${dives} dives`);
  assert.equal(swims, rows.length);
  assert.ok(dives > 0);
});
