import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../qa/catalog.json" with { type: "json" };
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { chart } from "../src/chart.ts";
import { boatMiniature, rigging, wakeFrames } from "../src/chart-boats.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { crossing } from "../src/chart-motion.ts";
import { sender } from "../src/chart-mail.ts";

test("Three independent silhouettes share their drawings with the chart and keep the original palette", () => {
  const level = levels.find(l => l.boats.length === 3);
  const svg = chart(level, simulate(level, empty(level)).frames[0]);
  const shapes = { mast: new Set(), flag: new Set(), sails: new Set(), body: new Set(), bow: new Set() };
  for (const [id, color] of Object.entries({ A: "#e04a2e", B: "#ec9b28", C: "#5588cc" })) {
    const icon = boatMiniature(id);
    assert.ok(icon.includes(color));
    assert.match(icon, /aria-hidden="true"/);
    assert.doesNotMatch(icon, /\bid=|href=|data-|<image|<filter|<animate|<text|<script/);
    const hull = svg.split('data-boat="' + id + '"')[1].split('data-boat=')[0];
    assert.ok(hull.includes(">" + id + "</text>"));
    for (const part of Object.keys(shapes)) {
      const symbol = "fleet-" + id + "-" + part;
      assert.ok(hull.includes('href="#' + symbol + '"'));
      const drawing = svg.split('id="' + symbol + '">')[1].split("</g>")[0];
      if (part !== "bow") assert.ok(icon.includes(drawing));
      shapes[part].add(Array.from(drawing.matchAll(/ d="([^"]+)"/g), m => m[1]).join(" "));
    }
  }
  for (const [part, set] of Object.entries(shapes)) assert.equal(set.size, 3, part);
  assert.equal(boatMiniature('"><image/>'), boatMiniature("A"));
});

test("Every wake follows the hull tangent through bends and remains still throughout the handoff", t => {
  const plans = new Map(manifest.levels.map(({ id, replay }) => [id, replay]));
  let reaches = 0, tangents = 0, handoffs = 0, west = 0;
  for (const level of levels) {
    const { frames } = simulate(level, plans.get(level.id));
    const map = layout(level), scale = Math.max(1, map.size);
    let previous = poses(level, map, frames[0]);
    for (const frame of frames.slice(1)) {
      const fleet = poses(level, map, frame, previous);
      const waiting = fleet.filter(b => b.hull.port && previous.some(p =>
        p.hull.id === b.hull.id && p.hull.port === b.hull.port));
      for (const end of fleet) {
        if (waiting.includes(end)) continue;
        const start = previous.find(b => b.hull.id === end.hull.id);
        end.reverse = Math.abs(start.x - end.x) > 3 ? start.x > end.x : start.reverse;
        const pickup = !!sender(level, frames[frame.tick - 1].hulls, end.hull, frame.tick);
        const { samples } = crossing(level, map, start, end, frame.tick, waiting, pickup);
        const wake = wakeFrames(samples, scale);
        const { sails, flag, spray } = rigging(start, end, pickup);
        for (const keys of [wake, sails, flag, spray]) {
          let before = -1;
          for (const key of keys) {
            assert.ok(key.offset > before && key.offset <= 1, level.id);
            assert.doesNotMatch(key.transform, /NaN|Infinity/);
            before = key.offset;
          }
        }
        assert.equal(wake[0].opacity, 0);
        assert.equal(wake.at(-1).opacity, 0);
        if (pickup) {
          for (const keys of [sails, flag]) {
            assert.equal(keys[1].transform, keys[0].transform);
            assert.equal(keys[1].offset, .34);
          }
          assert.equal(wake[1].opacity, 0);
          assert.ok(spray[0].offset >= .34);
          handoffs++;
        }
        let previousHeading;
        for (let i = pickup ? 2 : 1; i < samples.length - 1; i++) {
          const a = samples[i - 1], b = samples[i + 1], key = wake[i];
          assert.ok(key.opacity > 0 && key.opacity <= 1);
          assert.equal(key.offset, samples[i].offset);
          const angle = Number(key.transform.match(/rotate\(([-.\d]+)deg\)/)[1]);
          if (previousHeading !== undefined)
            assert.ok(Math.abs(angle - previousHeading) < 180, level.id);
          previousHeading = angle;
          const bearing = (angle + samples[i].roll) * Math.PI / 180;
          const dx = b.x - a.x, dy = b.y - a.y;
          const alignment = (dx * Math.cos(bearing) + dy * Math.sin(bearing)) / Math.hypot(dx, dy);
          assert.ok(alignment > .999999, level.id);
          if (Math.abs(angle) > 180) west++;
          tangents++;
        }
        reaches++;
      }
      previous = fleet;
    }
  }
  assert.ok(west && handoffs);
  t.diagnostic(`${levels.length} contracts, ${reaches} reaches, ${handoffs} pickups, ${tangents} headings (${west} unwrapped)`);
});
