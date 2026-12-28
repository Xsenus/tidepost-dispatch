import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../qa/catalog.json" with { type: "json" };
import { layout, poses } from "../src/chart-layout.ts";
import { mailOffset } from "../src/chart-mail.ts";
import { itinerary } from "../src/chart-route.ts";
import { chart } from "../src/chart.ts";
import { chapter, levels } from "../src/levels.ts";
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
    const atmospheres = ["bay", "fjord", "shower", "moon", "lagoon", "aurora", "volcano", "reef"];
    const sky = atmospheres[(Number(chapter(level.id).number) - 1) % atmospheres.length];
    assert.equal(svg.match(/data-atmosphere="(\w+)"/)?.[1], sky, level.id);
    assert.equal(svg.includes("data-squall="), ["fjord", "shower"].includes(sky), level.id);
    assert.equal(svg.match(/href="#wash"/g)?.length, level.ports.length, level.id);
    assert.doesNotMatch(svg, /NaN|Infinity|<filter|<animate|<image/, level.id);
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
  // The problem takes precedence over a normal change of tide.
  assert.equal((chart(level, run.frames.at(-1)).match(/data-tide-turn=/g) ?? []).length,
    (chart(level, run.frames.at(-1), run.problem).match(/data-tide-turn=/g) ?? []).length + 1);
});

test("A tide ring appears only on the tick when a channel opens or closes", () => {
  const level = levels.find(l => l.id === "TP-0002");
  const { frames } = simulate(level, empty(level));
  const rings = frames.map(frame =>
    Array.from(chart(level, frame).matchAll(/data-tide-turn="(\w+)"/g), m => m[1]));
  assert.deepEqual(rings, [[], [], ["open"], ["closed"]]);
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
        // A vessel may be oriented towards either end during playback.
        for (const reverse of [true, false]) {
          const [dx, dy] = mailOffset({ ...fleet[i], reverse }, map);
          const mx = x + dx * scale, my = y + dy * scale;
          assert.ok(mx >= 9 * scale && mx <= 500 - 9 * scale && my >= 9 * scale, name);
          for (const label of map.labels)
            assert.ok(outside(label, mx, my, 9 * scale, 9 * scale), name + " mail");
        }
        for (const label of map.labels)
          assert.ok(outside(label, x, y - 11 * scale, 12 * scale, 13 * scale), name);
        for (const other of fleet.slice(i + 1))
          assert.ok(Math.abs(x - other.x) >= 30 * scale || Math.abs(y - other.y) >= 32 * scale, name);
      }
    }
  }
});

test("Planned arrows reflect actual, accepted departures for the selected boat", () => {
  const level = levels[1];
  const draft = { A: ["H", "D", ""] };
  const f = firstFrame(level);
  // The second order fails, so just the accepted first leg remains.
  const invalid = chart(level, f, undefined, "A", draft);
  assert.match(invalid, /data-course="0" data-from="A" data-to="H"/);
  assert.doesNotMatch(invalid, /data-course="1"/);
  draft.A = ["H", "", "D"];
  const valid = chart(level, f, undefined, "A", draft);
  assert.match(valid, /data-course="1" data-from="H" data-to="D"/);
  assert.match(valid, /Такт 2, из порта «Береста» в порт «Маяк»/);
  // The leg at tick 2 is valid, although the passage is closed right now.
  assert.match(valid, /data-lane="1" data-tide="closed"/);
  assert.doesNotMatch(chart(level, f, undefined, "A"), /data-course/);

  const convoy = levels[3];
  const conflict = empty(convoy);
  conflict.A[0] = "H";
  conflict.B[0] = "D"; // Invalid order aborts both departures.
  assert.deepEqual(itinerary(convoy, conflict, "A"), []);
  conflict.B[0] = "H";
  assert.equal(itinerary(convoy, conflict, "A")[0].from, "A");
  assert.equal(itinerary(convoy, conflict, "B")[0].from, "B");

  const returning = { A: ["H", "A"] };
  assert.deepEqual(itinerary(levels[0], returning, "A").map(l => l.to), ["H", "A"]);
  assert.equal(chart(levels[0], firstFrame(levels[0]), undefined, "A", returning)
    .match(/data-course=/g).length, 1, "one two-way sign on a repeated channel");
});

test("Every replay route traces the right hull to its goal without adding waiting ticks", () => {
  const replays = new Map(manifest.levels.map(({ id, replay }) => [id, replay]));
  for (const level of levels) {
    const plan = replays.get(level.id);
    const full = simulate(level, plan);
    for (const boat of level.boats) {
      const legs = itinerary(level, plan, boat.id);
      assert.deepEqual(itinerary(level, plan, boat.id, full), legs, level.id);
      assert.equal(legs.at(-1).to, boat.goal, level.id);
      assert.equal(legs.length, plan[boat.id].filter(Boolean).length, level.id);
      let port = boat.start;
      for (const leg of legs) {
        const lane = level.lanes[leg.lane];
        assert.equal(leg.from, port, level.id);
        assert.equal(leg.to, plan[boat.id][leg.tick], level.id);
        assert.equal(lane.a === port ? lane.b : lane.a, leg.to, level.id);
        port = leg.to;
      }
    }
  }
});

test("Tide changes match full crossing windows in every reference voyage", t => {
  const replays = new Map(manifest.levels.map(({ id, replay }) => [id, replay]));
  let frames = 0, opened = 0, closed = 0;
  for (const level of levels) {
    const windowOpen = (lane, tick) => {
      for (let i = 0; i < lane.length; i++)
        if (!lane.phases.includes((tick + i) % level.period)) return false;
      return true;
    };
    for (const frame of simulate(level, replays.get(level.id)).frames) {
      const { tick } = frame;
      const svg = chart(level, frame);
      const expected = [];
      for (const lane of level.lanes) {
        const open = windowOpen(lane, tick);
        if (!tick || windowOpen(lane, tick - 1) === open) continue;
        expected.push(open ? "open" : "closed");
        if (open) opened++;
        else closed++;
      }
      const rings = Array.from(svg.matchAll(/data-tide-turn="(\w+)"/g), m => m[1]);
      assert.deepEqual(rings, expected, level.id + " at " + tick);
      frames++;
    }
  }
  t.diagnostic(`${frames} chart frames, ${opened} channels opened and ${closed} closed`);
});
