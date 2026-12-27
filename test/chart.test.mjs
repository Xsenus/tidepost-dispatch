import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../qa/catalog.json" with { type: "json" };
import { layout, poses } from "../src/chart-layout.ts";
import { chart } from "../src/chart.ts";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";

function firstFrame(level) {
  return simulate(level, empty(level)).frames[0];
}

test("TP-0004 leaves the first boat label clear of the masthead at tick zero", () => {
  const level = levels.find((l) => l.id === "TP-0004");
  const svg = chart(level, firstFrame(level));
  assert.match(svg, />A<\/text>/);
  assert.doesNotMatch(svg, /<text x="21" y="29"[^>]*>ПОРТОВАЯ СЛУЖБА/);
  assert.match(svg, />ПОРТОВАЯ СЛУЖБА<\/text>/);
});

test("Map margins and decorative text stay clear of all possible docked boats", () => {
  for (const level of levels) {
    const frame = firstFrame(level);
    const svg = chart(level, frame);
    const title = Number(svg.match(/<text x="(\d+)" y="29"/)?.[1]);
    const stamp = Number(svg.match(/<text x="(\d+)" y="242"/)?.[1]);
    const positions = Array.from(svg.matchAll(/<g data-(?:port|boat)="\w+"><g transform="translate\(([\d.]+) ([\d.]+)\)">/g));
    assert.equal(positions.length, level.ports.length + level.boats.length, level.id);
    for (const [, a, b] of positions.slice(0, level.ports.length)) {
      const x = Number(a), y = Number(b);
      assert.ok(x >= 47.99 && x <= 452.01 && y >= 54.99 && y <= 219.01, level.id);
      if (y < 78 && Number.isFinite(title))
        assert.ok(x + 37 < title || x - 37 > title + 145, level.id);
      if (y > 196 && Number.isFinite(stamp))
        assert.ok(x + 40 < stamp - 44 || x - 40 > stamp, level.id);
    }
  }
});

test("Tide symbols check the full departure window and highlight a blocked crossing", () => {
  const level = levels.find(l => l.id === "TP-0217");
  const f = firstFrame(level);
  assert.match(chart(level, f), /data-lane="0" data-tide="open"/);
  // The first phase still permits sailing, but the second phase closes the lane.
  const plan = empty(level);
  plan.A[1] = "E";
  const run = simulate(level, plan);
  assert.equal(run.problem.code, "phase");
  assert.match(chart(level, run.frames.at(-1), run.problem), /data-lane="0" data-tide="closed"/);
  assert.match(chart(level, run.frames.at(-1), run.problem), /stroke="#ff8954"/);
});

test("Every chart keeps tides, unrelated lanes and replay boats clear of port names", () => {
  const replays = new Map(manifest.levels.map(({ id, replay }) => [id, replay]));
  for (const level of levels) {
    const map = layout(level);
    const scale = Math.max(1, map.size);
    const outside = (label, x, y, halfWidth, halfHeight) =>
      Math.abs(x - label.x) >= label.width / 2 + halfWidth ||
      Math.abs(y - label.y) >= label.font * .76 + halfHeight;
    for (const [i, { buoy, at }] of map.tracks.entries()) {
      const { a, b, phases } = level.lanes[i];
      for (const [j, label] of map.labels.entries()) {
        if (phases.length !== level.period)
          assert.ok(outside(label, ...buoy, 8, 8), level.id + ": tide " + i);
        const port = level.ports[j].id;
        if (port === a || port === b) continue;
        for (let step = 1; step < 100; step++) {
          const [x, y] = at(step / 100);
          assert.ok(outside(label, x, y, 0, 0), level.id + ": lane " + i);
        }
      }
    }
    for (const frame of simulate(level, replays.get(level.id)).frames) {
      const fleet = poses(level, map, frame);
      const name = level.id + " at " + frame.tick;
      assert.equal(fleet.length, level.boats.length, name);
      for (const [i, { x, y }] of fleet.entries()) {
        assert.ok(x >= 17 * scale && x <= 500 - 17 * scale, name);
        assert.ok(y >= 32 * scale && y <= 265 - 11 * scale, name);
        // The letter and body occupy the middle of the sail, below the flag.
        for (const label of map.labels)
          assert.ok(outside(label, x, y - 11 * scale, 12 * scale, 13 * scale), name);
        for (const other of fleet.slice(i + 1))
          assert.ok(Math.abs(x - other.x) >= 30 * scale || Math.abs(y - other.y) >= 32 * scale, name);
      }
    }
  }
});
