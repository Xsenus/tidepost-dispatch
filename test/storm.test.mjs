import { test } from "node:test";
import assert from "node:assert/strict";
import catalog from "../qa/catalog.json" with { type: "json" };
import { voyages } from "../qa/commission-plans.mjs";
import { replay } from "../qa/storms.mjs";
import { poses } from "../src/chart-layout.ts";
import { chartLayout } from "../src/chart-storm.ts";
import { empty, simulate, validate } from "../src/core.ts";
import { debrief } from "../src/debrief.ts";
import { guide } from "../src/guide.ts";
import { chapter, levels, study } from "../src/levels.ts";
import { departures } from "../src/planning.ts";
import { stormLevel, storms } from "../src/storm.ts";
import { commissions } from "../src/commissions.ts";
import { expeditions } from "../src/expeditions.ts";
import { rescues } from "../src/rescues.ts";
import { lessons } from "../src/training.ts";
import { races } from "../src/unison.ts";

test("four storm regions cover all eight coasts on distinct contracts", () => {
  const reserved = new Set([
    ...lessons, ...races, ...commissions, ...rescues, ...expeditions.flatMap(e => e.stops),
  ].map(s => s.index));
  const coasts = new Set(), tiers = [0, 0, 0, 0];
  assert.equal(storms.length, 32);
  for (const field of ["title", "cause", "hint"])
    assert.equal(new Set(storms.map(s => s[field])).size, storms.length);
  for (const [i, s] of storms.entries()) {
    const base = levels[s.index], region = Math.floor(i / 8);
    assert.ok(base && !reserved.has(s.index), base?.id);
    reserved.add(s.index);
    coasts.add((Number(chapter(base.id).number) - 1) % 8);
    tiers[region] += study.get(base.id).tier;
    assert.ok(base.lanes[s.lane], base.id);
    for (const line of [s.cause, s.hint]) assert.ok(line.trim() && line.length <= 96, base.id);
    const transfers = base.boats.filter(b => b.from).length;
    if (region < 2) {
      assert.equal(base.boats.length, region + 1, base.id);
      assert.equal(transfers, 0, base.id);
    } else if (region === 2) {
      assert.equal(base.boats.length, i % 8 < 3 ? 2 : 3, base.id);
      assert.equal(transfers, 1, base.id);
    } else {
      assert.equal(base.boats.length, 3, base.id);
      assert.equal(transfers, [2, 2, 2, 2, 2, 2, 1, 0][i % 8], base.id);
    }
    const original = structuredClone(base);
    const level = stormLevel(s);
    validate(level);
    assert.deepEqual(level, {
      ...original, title: s.title, brief: s.cause, hint: s.hint, lanes: original.lanes.filter((_, j) => j !== s.lane),
    });
    assert.deepEqual(base, original, base.id);
  }
  assert.equal(coasts.size, 8);
  assert.deepEqual(tiers, [21, 26, 33, 37]);
});

// Count only executed orders. Waiting creates a different schedule but keeps
// the route family. voyages() includes returns to previously visited ports.
function measure(wins) {
  const routes = new Set();
  let fastest = Infinity, fewest = Infinity;
  for (const { plan, run } of wins) {
    const paths = Object.values(plan).map(row => row.filter(Boolean));
    routes.add(JSON.stringify(paths));
    fewest = Math.min(fewest, paths.flat().length);
    fastest = Math.min(fastest, run.frames.at(-1).tick);
  }
  return [wins.length, routes.size, fewest, fastest];
}

test("every closure eliminates both original optima and at least half of all winning schedules", t => {
  const totals = Array(8).fill(0);
  let unique = 0;
  for (const s of storms) {
    const original = levels[s.index], level = stormLevel(s);
    const before = [...voyages(original)], after = [...voyages(level)];
    const a = measure(before), b = measure(after);
    for (const [i, value] of [...a, ...b].entries()) totals[i] += value;
    assert.ok(b[0] > 0 && b[0] * 2 <= a[0], level.id);
    assert.ok(b[1] < a[1] && b[2] > a[2] && b[3] > a[3], level.id);
    if (b[0] === 1) unique++;
    const { id, plan } = replay(s);
    assert.equal(id, level.id);
    assert.equal(Object.values(plan).flat().filter(Boolean).length, b[2], id);
    // The only changed rule is the inaccessible lane, independent of tide and direction.
    const possible = new Set(after.map(w => JSON.stringify(w.plan)));
    assert.ok(possible.has(JSON.stringify(plan)), id);
    for (const { plan } of before) {
      const run = simulate(level, plan);
      if (possible.delete(JSON.stringify(plan))) assert.equal(run.status, "won", id);
      else assert.equal(run.problem?.code, "route", id);
    }
    assert.equal(possible.size, 0, id);
  }
  t.diagnostic(JSON.stringify({ totals, unique }));
  assert.deepEqual(totals, [1119, 215, 101, 138, 115, 53, 148, 188]);
  assert.equal(unique, 13);
});

test("planner, hints and debrief use the storm map even with a shared campaign ID", () => {
  for (const s of storms) {
    const original = levels[s.index], level = stormLevel(s);
    const entry = catalog.levels.find(x => x.id === level.id);
    const broken = simulate(level, entry.replay);
    assert.equal(broken.problem?.code, "route", level.id);
    const last = broken.frames.at(-1), [id] = broken.problem.boats;
    const start = last.hulls.find(h => h.id === id).port;
    const end = entry.replay[id][last.tick];
    const { a, b } = original.lanes[s.lane];
    assert.deepEqual([start, end].sort(), [a, b].sort(), level.id);
    assert.equal(departures(level, entry.replay, last, id).has(end), false, level.id);
    for (const plan of [empty(level), structuredClone(entry.replay)]) {
      // Follow one edit at a time. A bad map, budget fallback or advice cycle
      // must not leave the player stranded with an unsolvable partial plan.
      for (let edits = 0; ; edits++) {
        const run = simulate(level, plan);
        const review = debrief(level, plan, run);
        const advice = guide(level, plan, id);
        assert.equal(review.frames.length, run.frames.length);
        if (run.status === "won") {
          assert.equal(review.issue, undefined);
          assert.equal(advice.target, undefined);
          break;
        }
        assert.ok(edits < level.horizon * level.boats.length, level.id);
        assert.ok(review.issue?.advice && review.issue.destination !== undefined, level.id);
        assert.ok(advice.target, level.id);
        const { boat, tick, destination } = advice.target;
        assert.notEqual(plan[boat][tick], destination, level.id);
        plan[boat][tick] = destination;
      }
    }
    assert.equal(simulate(original, entry.replay).status, "won", level.id);
  }
});

test("boats on every winning replay stay clear of the closed passage marker and port labels", t => {
  let frames = 0, positions = 0;
  for (const s of storms) {
    const level = stormLevel(s);
    const map = chartLayout(level, { original: levels[s.index], lane: s.lane });
    const scale = Math.max(1, map.size);
    const mark = map.barrier;
    assert.equal(map.tracks.length, level.lanes.length);
    for (const { run } of voyages(level)) {
      let fleet = [];
      for (const frame of run.frames) {
        frames++;
        fleet = poses(level, map, frame, fleet);
        assert.equal(fleet.length, level.boats.length);
        for (const [i, { x, y, hull }] of fleet.entries()) {
          positions++;
          const key = [level.id, frame.tick, hull.id].join(" ");
          assert.ok(x >= 17 * scale && x <= 500 - 17 * scale, key);
          assert.ok(y >= 32 * scale && y <= 265 - 11 * scale, key);
          assert.ok(Math.abs(x - mark.x) >= mark.width + 17 || Math.abs(y - 11 - mark.y) >= 34, key);
          for (const label of map.labels)
            assert.ok(Math.abs(x - label.x) >= label.width / 2 + 12 * scale ||
              Math.abs(y - 11 * scale - label.y) >= label.font * .76 + 13 * scale, key);
          for (const q of fleet.slice(i + 1))
            assert.ok(Math.abs(x - q.x) >= 30 * scale || Math.abs(y - q.y) >= 32 * scale, key);
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({ frames, positions }));
  assert.deepEqual([frames, positions], [904, 2144]);
});
