import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../qa/catalog.json" with { type: "json" };
import { levels } from "../src/levels.ts";
import { simulate } from "../src/core.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { crossing, underway } from "../src/chart-motion.ts";
import { sender, mailOffset } from "../src/chart-mail.ts";

test("Every accepted leg follows a continuous bounded arc and waiting boats keep their berth", t => {
  const plans = new Map(manifest.levels.map(({ id, replay }) => [id, replay]));
  let crossings = 0, holds = 0, checks = 0, turns = 0;
  for (const level of levels) {
    const map = layout(level), s = Math.max(1, map.size);
    const { frames } = simulate(level, plans.get(level.id));
    let before = poses(level, map, frames[0]);
    for (const frame of frames.slice(1)) {
      const fleet = poses(level, map, frame, before);
      const berthed = fleet.filter(p => p.hull.port && before.some(old =>
        old.hull.id === p.hull.id && old.hull.port === p.hull.port));
      for (const end of fleet) {
        const start = before.find(old => old.hull.id === end.hull.id);
        const name = level.id + "/" + frame.tick + "/" + end.hull.id;
        const dx = end.x - start.x, dy = end.y - start.y;
        if (Math.abs(dx) > 3) end.reverse = dx < 0;
        else end.reverse = start.reverse;
        const [mx, my] = mailOffset(end, map);
        for (const label of map.labels) {
          const safe = (u, v, w, h) => Math.abs(u - label.x) >= label.width / 2 + w * s ||
            Math.abs(v - label.y) >= label.font * .76 + h * s;
          assert.ok(safe(end.x, end.y - 11 * s, 12, 13), name + " hull");
          assert.ok(safe(end.x + mx * s, end.y + my * s, 9, 9), name + " mail");
        }
        for (const p of fleet) {
          if (p === end) continue;
          assert.ok(Math.abs(p.x - end.x) >= 30 * s || Math.abs(p.y - end.y) >= 32 * s, name);
        }
        if (berthed.includes(end)) {
          assert.equal(Math.hypot(dx, dy), 0, name);
          holds++;
          continue;
        }
        if (start.reverse !== end.reverse) turns++;
        const pickup = !!sender(level, frames[frame.tick - 1].hulls, end.hull, frame.tick);
        const { lane, samples } = crossing(level, map, start, end, frame.tick, berthed, pickup);
        assert.ok(lane >= 0, name);
        assert.deepEqual(underway(samples, 0), [start.x, start.y], name);
        assert.deepEqual(underway(samples, 1), [end.x, end.y], name);
        if (pickup) assert.deepEqual(underway(samples, .34), [start.x, start.y], name);
        const distance = Math.hypot(dx, dy);
        let previous = 0;
        for (let i = 1; i <= 48; i++) {
          const [x, y] = underway(samples, i / 48);
          const u = ((x - start.x) * dx + (y - start.y) * dy) / (distance * distance);
          assert.ok(u >= previous - 1e-8 && u - previous < .085 && u <= 1 + 1e-8, name);
          assert.ok(x >= 17 * s && x <= 500 - 17 * s && y >= 32 * s && y <= 265 - 11 * s, name);
          previous = u;
          checks++;
        }
        crossings++;
      }
      before = fleet;
    }
  }
  t.diagnostic(`${crossings} arcs, ${turns} turns, ${holds} berth holds, ${checks} samples`);
});
