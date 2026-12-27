import test from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { beacons } from "../src/beacons.ts";
import { storms } from "../src/storm.ts";
import { returns } from "../src/return-trip.ts";
import { stormLog } from "../src/storm-log.ts";
import { signals } from "../src/signal-band.ts";
import { referenceVoyages } from "../qa/reference-voyages.mjs";

test("a letter moves from its deadline to its actual arrival once on every chart", t => {
  let ships = 0, ahead = 0;
  const rows = referenceVoyages();
  assert.equal(rows.length, 1104);
  for (const [level, plan] of rows) {
    const draft = simulate(level, empty(level)), win = simulate(level, plan);
    const timeline = signals(level, win), initial = signals(level, draft);
    assert.equal(timeline.length, level.horizon + 1);
    for (const [i, boat] of level.boats.entries()) {
      const arrival = win.frames.at(-1).hulls[i].arrived;
      assert.equal(initial[boat.due].mark, "due");
      assert.ok(initial[boat.due].ships.includes(boat.id));
      assert.equal(timeline[arrival].mark, "landed");
      assert.ok(timeline[arrival].ships.includes(boat.id));
      assert.ok(timeline[arrival].details.includes(level.ports.find(p => p.id === boat.goal).name));
      assert.equal(timeline.filter(s => s.ships.includes(boat.id)).length, 1);
      if (arrival < boat.due) ahead++;
      ships++;
    }
  }
  assert.ok(ahead > 0);
  t.diagnostic(JSON.stringify({ ships, ahead }));
});

test("a rejected order has no arrival, even if a later command would deliver", () => {
  const l = levels[1];
  const bad = { A: ["H", "D", "D"] };
  const row = signals(l, simulate(l, bad));
  assert.equal(row[1].mark, "stop");
  assert.equal(row[3].mark, "due");
  assert.equal(row[3].ships, "A");
  assert.ok(!row.some(r => r.mark === "landed"));
});

test("the journal retains detached, verified copies across all three extra services", () => {
  const entries = new Map();
  const store = { getItem: k => entries.get(k) ?? null, setItem: (k, v) => entries.set(k, v) };
  const log = stormLog(store), volatile = stormLog();
  const voyages = referenceVoyages().slice(levels.length);
  const tasks = [...storms, ...returns, ...beacons];
  assert.equal(tasks.length, 104);
  for (const [index, task] of tasks.entries()) {
    const [level, plan] = voyages[index], copy = structuredClone(plan);
    assert.equal(log.replay(task), null);
    assert.equal(log.award(task, copy), true);
    assert.equal(volatile.award(task, copy), false);
    for (const row of Object.values(copy)) row.fill("");
    assert.deepEqual(volatile.replay(task), plan);
    assert.deepEqual(log.replay(task), plan);
    assert.ok(log.open(task).save(empty(level)));
    const saved = new Map(entries);
    const reopened = stormLog(store);
    for (const row of Object.values(reopened.replay(task))) row.fill("");
    assert.deepEqual(reopened.replay(task), plan);
    assert.deepEqual(reopened.open(task).plan, empty(level));
    assert.deepEqual(entries, saved);
  }
});
