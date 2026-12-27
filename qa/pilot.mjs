// Offline cross-check against the ordinary engine, independent of the pilot's
// search order, its stopping conditions and its backwards deadline analysis.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { pilot } from "../src/pilot.ts";
import { departures } from "../src/planning.ts";

const catalog = JSON.parse(readFileSync(new URL("./catalog.json", import.meta.url))).levels;
assert.equal(levels.length, 1000);
assert.equal(catalog.length, levels.length);
const stats = {
  contracts: 0, departures: 0, restored: 0, queries: 0, inactive: 0, passages: 0,
  trials: 0, now: 0, later: 0, unavailable: 0, warnings: 0, missedDeadlines: 0,
};
let elapsed = 0;

// For a warning about an unavoidable missed deadline, independently
// flood forward in time with no other traffic. Waiting is always possible.
function reachable(level, spec, port, start) {
  const at = Array.from({ length: spec.due + 1 }, () => new Set());
  at[start].add(port);
  for (let t = start; t < spec.due; t++) for (const from of at[t]) {
    at[t + 1].add(from);
    for (const { a, b, length, phases } of level.lanes) {
      const to = from === a ? b : from === b ? a : "";
      if (!to || t + length > spec.due) continue;
      if (Array.from({ length }, (_, j) => (t + j) % level.period).every(f => phases.includes(f)))
        at[t + length].add(to);
    }
  }
  return at[spec.due].has(spec.goal);
}

function freezePlan(plan) {
  for (const row of Object.values(plan)) Object.freeze(row);
  return Object.freeze(plan);
}

function verify(level, plan, full, tick, spec) {
  const { id } = spec;
  const tag = level.id + " " + id + " t" + tick;
  const start = performance.now();
  const result = pilot(level, plan, full, tick, id);
  elapsed += performance.now() - start;
  stats.queries++;
  const hull = full.frames[tick]?.hulls.find(h => h.id === id);
  assert.equal(result.origin, hull?.port ?? "", tag);
  const expired = full.problem?.code === "late" && full.problem.tick === tick;
  if (!hull?.port || hull.arrived !== null || expired) {
    assert.ok(result.note.trim() && !result.routes.length, tag);
    stats.inactive++;
    return result;
  }
  const neighbors = level.lanes.filter(l => l.a === hull.port || l.b === hull.port);
  assert.equal(result.routes.length, neighbors.length, tag);
  for (const { a, b, length } of neighbors) {
    const dest = a === hull.port ? b : a;
    const label = tag + " → " + dest;
    const route = result.routes.find(r => r.destination === dest);
    assert.equal(route?.length, length, label);
    stats.passages++;
    const valid = [];
    // Try all later turns even if there is an earlier valid departure.
    // Check the actual arrival frame, not just whether the order was accepted.
    for (let t = tick; t < level.horizon; t++) {
      if (t > tick && plan[id].slice(tick, t + 1).some(Boolean)) continue;
      const row = plan[id].slice();
      row[t] = dest;
      const run = simulate(level, { ...plan, [id]: row });
      stats.trials++;
      const landed = run.frames[t + length]?.hulls.find(h => h.id === id);
      if (landed?.port === dest && landed.eta === t + length && landed.eta <= spec.due)
        valid.push({ t, eta: landed.eta, run });
    }
    const first = valid[0];
    assert.equal(route.depart, first?.t ?? null, label);
    assert.equal(route.arrive, first?.eta ?? null, label);
    assert.equal(!!route.reason.trim(), first?.t !== tick, label);
    if (!first) {
      stats.unavailable++;
      continue;
    }
    assert.equal(departures(level, plan, full.frames[first.t], id).get(dest), first.eta, label);
    if (first.t === tick) stats.now++;
    else stats.later++;
    const fault = first.run.problem;
    const impossible = !reachable(level, spec, dest, first.eta);
    if (impossible) stats.missedDeadlines++;
    assert.equal(!!route.warning.trim(), (!!fault && fault.code !== "late") || impossible, label);
    if (route.warning) stats.warnings++;
  }
  return result;
}

for (const [i, level] of levels.entries()) {
  const { id, replay, deliveryTick } = catalog[i];
  assert.equal(level.id, id);
  freezePlan(replay);
  const blank = freezePlan(empty(level));
  const won = simulate(level, replay), start = simulate(level, blank);
  assert.equal(won.status, "won", id);
  assert.equal(won.frames.at(-1).tick, deliveryTick, id);
  assert.equal(start.status, "blocked", id);
  for (let t = 0; t <= level.horizon; t++) {
    const prefix = empty(level);
    for (const { id } of level.boats) prefix[id].splice(0, t, ...replay[id].slice(0, t));
    const partial = simulate(level, freezePlan(prefix));
    for (const spec of level.boats) {
      const reference = verify(level, replay, won, t, spec);
      verify(level, blank, start, t, spec);
      verify(level, prefix, partial, t, spec);
      const dest = replay[spec.id][t];
      if (!dest || t >= deliveryTick) continue;
      stats.departures++;
      assert.equal(reference.routes.find(r => r.destination === dest)?.depart, t, id);
      // Corrupt each real order, then verify it can be replaced at the stop
      // without changing any later order or the other boats' timetables.
      const damaged = { ...replay, [spec.id]: replay[spec.id].slice() };
      damaged[spec.id][t] = won.frames[t].hulls.find(h => h.id === spec.id).port;
      const bad = simulate(level, freezePlan(damaged));
      assert.equal(bad.problem?.code, "route", id);
      assert.equal(bad.problem.tick, t, id);
      const fixed = verify(level, damaged, bad, t, spec);
      assert.equal(fixed.routes.find(r => r.destination === dest)?.depart, t, id);
      verify(level, damaged, bad, t + 1, spec);
      stats.restored++;
    }
  }
  stats.contracts++;
}
assert.equal(stats.restored, stats.departures);
assert.ok(stats.later && stats.unavailable && stats.warnings && stats.missedDeadlines);
console.log(JSON.stringify(stats));
console.log("Mean pilot call on this run: " + (1000 * elapsed / stats.queries).toFixed(2) + " µs");
