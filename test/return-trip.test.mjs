import { test } from "node:test";
import assert from "node:assert/strict";
import catalog from "../qa/catalog.json" with { type: "json" };
import { voyages } from "../qa/commission-plans.mjs";
import { replay } from "../qa/returns.mjs";
import { layout, poses } from "../src/chart-layout.ts";
import { empty, simulate, validate } from "../src/core.ts";
import { debrief } from "../src/debrief.ts";
import { guide } from "../src/guide.ts";
import { chapter, levels } from "../src/levels.ts";
import { departures } from "../src/planning.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { commissions } from "../src/commissions.ts";
import { expeditions } from "../src/expeditions.ts";
import { rescues } from "../src/rescues.ts";
import { storms } from "../src/storm.ts";
import { lessons } from "../src/training.ts";
import { races } from "../src/unison.ts";

test("each return series revisits the eight coasts with new names and distinct maps", () => {
  const reserved = new Set([
    ...lessons, ...races, ...commissions, ...rescues, ...storms, ...expeditions.flatMap(e => e.stops),
  ].map(s => s.index));
  assert.equal(returns.length, 32);
  for (const field of ["title", "cause", "hint"])
    assert.equal(new Set(returns.map(s => s[field])).size, returns.length);
  for (let start = 0; start < returns.length; start += 8) {
    const shores = new Set();
    for (const task of returns.slice(start, start + 8)) {
      const { index, title, cause, hint } = task;
      const { id } = levels[index];
      assert.ok(!reserved.has(index), id);
      reserved.add(index);
      shores.add((Number(chapter(id).number) - 1) % 8);
      assert.ok(title.trim() && title.length <= 24, id);
      for (const line of [cause, hint]) assert.ok(line.trim() && line.length <= 110, id);
    }
    assert.equal(shores.size, 8);
  }
});

test("reverse every sender, port and goal, rotate all tide windows, preserve campaign geometry", () => {
  for (const task of returns) {
    const base = levels[task.index], before = structuredClone(base);
    const level = returnLevel(task);
    validate(level);
    assert.equal(level.id, base.id);
    assert.equal(level.version, base.version);
    assert.equal(level.title, task.title);
    assert.equal(level.brief, task.cause);
    assert.equal(level.hint, task.hint);
    assert.equal(level.horizon, Math.max(...task.due));
    assert.deepEqual(level.boats.map(b => b.due), task.due);
    assert.notDeepEqual(task.due, base.boats.map(b => b.due));
    assert.equal(level.boats.length, base.boats.length);
    for (const [i, old] of base.boats.entries()) {
      const boat = level.boats[i];
      assert.deepEqual([boat.id, boat.start, boat.goal], [old.id, old.goal, old.start]);
      const senders = base.boats.filter(q => q.from === old.id);
      assert.ok(senders.length <= 1, base.id);
      assert.equal(boat.from, senders[0]?.id, base.id);
    }
    assert.equal(level.period, base.period);
    assert.ok(Number.isInteger(task.shift) && task.shift > 0 && task.shift < level.period);
    assert.deepEqual(level.ports, base.ports);
    assert.equal(level.lanes.length, base.lanes.length);
    for (const [i, { a, b, length, phases }] of level.lanes.entries()) {
      const lane = base.lanes[i];
      assert.deepEqual([a, b, length], [lane.a, lane.b, lane.length]);
      for (let p = 0; p < base.period; p++)
        assert.equal(phases.includes(p), lane.phases.includes((p + task.shift) % base.period));
    }
    assert.notDeepEqual(level.lanes, base.lanes);
    const chart = l => layout(l).tracks.map(({ path, buoy }) => [path, buoy]);
    assert.deepEqual(chart(level), chart(base), base.id);
    assert.deepEqual(base, before);
  }
});

const count = plan => Object.values(plan).flat().filter(Boolean).length;
const route = (level, plan) => level.boats.map(b => [b.start, ...plan[b.id].filter(Boolean)]);

test("all winning schedules need new routes, and no deadline can be tightened", t => {
  const regions = Array.from({ length: 4 }, () => ({ boats: 0, transfers: 0, wins: 0, unique: 0, moves: 0, finish: 0 }));
  let affected = 0;
  for (const [i, task] of returns.entries()) {
    const base = levels[task.index], level = returnLevel(task);
    const { id, plan, arrival } = replay(task);
    const forward = catalog.levels.find(l => l.id === id).replay;
    assert.equal(simulate(base, forward).status, "won", id);
    const reverse = route(base, forward).map(ports => ports.reverse());
    // voyages includes return visits and all possible waits before delivery.
    const wins = [...voyages(level)];
    assert.ok(wins.some(w => JSON.stringify(w.plan) === JSON.stringify(plan)), id);
    assert.equal(Math.min(...wins.map(w => count(w.plan))), count(plan), id);
    assert.equal(arrival, level.horizon, id);
    for (const w of wins) {
      assert.notDeepEqual(route(level, w.plan), reverse, id);
      assert.deepEqual(w.run.frames.at(-1).hulls.map(h => h.arrived), task.due, id);
      if (simulate({ ...level, lanes: base.lanes }, w.plan).problem?.code === "phase") affected++;
    }
    const r = regions[Math.floor(i / 8)];
    r.boats += level.boats.length;
    r.transfers += level.boats.filter(b => b.from).length;
    r.wins += wins.length;
    if (wins.length === 1) r.unique++;
    r.moves += count(plan);
    r.finish += arrival;
  }
  t.diagnostic(JSON.stringify({ regions, affected }));
  assert.deepEqual(regions, [
    { boats: 8, transfers: 0, wins: 11, unique: 7, moves: 19, finish: 40 },
    { boats: 16, transfers: 0, wins: 12, unique: 6, moves: 38, finish: 38 },
    { boats: 21, transfers: 8, wins: 16, unique: 5, moves: 34, finish: 53 },
    { boats: 24, transfers: 9, wins: 30, unique: 2, moves: 56, finish: 75 },
  ]);
  assert.equal(affected, 68);
});

test("all return voyages are playable on the chart with legible labels and separate boats", t => {
  let frames = 0, positions = 0;
  for (const task of returns) {
    const l = returnLevel(task), map = layout(l), scale = Math.max(1, map.size);
    for (const { plan, run } of voyages(l)) {
      let fleet = [];
      for (const frame of run.frames) {
        frames++;
        fleet = poses(l, map, frame, fleet);
        assert.equal(fleet.length, l.boats.length);
        for (const [i, { hull, x, y }] of fleet.entries()) {
          positions++;
          const key = [l.id, frame.tick, hull.id].join(" ");
          const order = plan[hull.id][frame.tick];
          if (order) assert.ok(departures(l, plan, frame, hull.id).has(order), key);
          assert.ok(x >= 17 * scale && x <= 500 - 17 * scale && y >= 32 * scale && y <= 265 - 11 * scale, key);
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
  assert.deepEqual([frames, positions], [574, 1479]);
});

test("hints build valid new schedules and debrief repairs each omitted departure", t => {
  let missing = 0;
  for (const task of returns) {
    const l = returnLevel(task);
    const { id, plan } = replay(task);
    const draft = empty(l);
    for (let edits = 0; ; edits++) {
      const { target } = guide(l, draft, l.boats[0].id);
      if (!target) break;
      assert.ok(edits < l.boats.length * l.horizon, id);
      draft[target.boat][target.tick] = target.destination;
    }
    assert.equal(simulate(l, draft).status, "won", id);
    const review = debrief(l, plan, simulate(l, plan));
    assert.equal(review.issue, undefined);
    assert.equal(review.frames.length, l.horizon + 1);
    for (const boat of l.boats) {
      for (const [tick, dest] of plan[boat.id].entries()) {
        if (!dest) continue;
        missing++;
        const damaged = structuredClone(plan);
        damaged[boat.id][tick] = "";
        const fault = simulate(l, damaged);
        assert.equal(fault.status, "blocked", id);
        const { issue } = debrief(l, damaged, fault);
        assert.ok(issue?.reason && issue.advice && issue.destination, id);
        damaged[issue.boat][issue.tick] = issue.destination;
        assert.equal(simulate(l, damaged).status, "won", id);
      }
    }
  }
  t.diagnostic(JSON.stringify({ missing }));
  assert.equal(missing, 147);
});
