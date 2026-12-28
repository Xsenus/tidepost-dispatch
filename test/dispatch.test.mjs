import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { atTick } from "../src/planning.ts";
import { cells } from "../src/orders.ts";
import { rescues } from "../src/rescues.ts";
import { correct, dispatchLog, locate, radioKey, validCorrection } from "../src/radio-log.ts";

test("seeking inside a cached run matches the engine before and after each departure", () => {
  const catalog = JSON.parse(readFileSync(new URL("../qa/catalog.json", import.meta.url))).levels;
  function check(level, draft) {
    const run = simulate(level, draft);
    for (let t = 0; t <= level.horizon; t++)
      assert.deepEqual(atTick(run, t), simulate(level, draft, t), level.id + " tick " + t);
  }
  for (const [i, level] of levels.entries()) {
    check(level, catalog[i].replay);
    check(level, empty(level));
  }
  for (const { index, plan } of rescues) check(levels[index], plan);
});

test("SOS hints identify a cell without editing the draft or disclosing a destination", () => {
  const states = new Set();
  for (const {index, plan} of rescues) {
    const l = levels[index];
    const draft = structuredClone(plan);
    const run = simulate(l, draft);
    const rows = cells(l, draft, run);
    const problem = run.problem;
    for (const row of rows) for (const cell of row) {
      assert.equal(cell.error, cell.tick === problem.tick && problem.boats.includes(cell.boat));
      states.add(cell.state);
      if (cell.tick > problem.tick) assert.ok(["blank","order"].includes(cell.state));
    }
    const hint = locate(l, draft);
    assert.deepEqual(Object.keys(hint).sort(), ["boat", "tick"]);
    const options = ["", ...l.ports.map(p => p.id)].map(destination => ({ ...hint, destination }));
    const wins = options.filter(edit => validCorrection(l, draft, edit));
    assert.equal(wins.length, 1);
    const fixed = correct(draft, wins[0]);
    assert.equal(simulate(l, fixed).status, "won");
    assert.deepEqual(draft, plan);
    const log = dispatchLog();
    assert.equal(log.record(l, draft, wins[0]), false);
    assert.ok(log.solved(l, draft));
  }
  assert.deepEqual([...states].sort(), ["blank","done","moving","order","wait"]);
});

test("SOS saves are versioned, checked by replay, and preserve unknown data", () => {
  const {index, plan} = rescues[0];
  const l = levels[index], key = radioKey(l);
  const change = {boat:"A", tick:1, destination:""};
  const data = new Map();
  const store = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  for (const input of [null, [], {}, {...change, tick:0}, {...change,tick:-1}, {...change, tick:1.5},
    {...change,boat:"B"}, {...change,destination:"?"}, {...change,tick:l.horizon}]) {
    assert.equal(dispatchLog(store).record(l, plan, input), false);
    assert.equal(data.size, 0);
  }
  assert.ok(dispatchLog(store).record(l, plan, change));
  assert.equal(data.size, 1);
  assert.deepEqual(JSON.parse(data.get(key)), change);
  assert.ok(dispatchLog(store).solved(l, plan));
  assert.equal(dispatchLog(store).solved({...l,version:l.version+1}, plan), false);
  for (const raw of ["{", "[]", "null", "x".repeat(513), JSON.stringify({...change,tick:0})]) {
    data.set(key, raw);
    const log = dispatchLog(store);
    assert.equal(log.solved(l, plan), false);
    assert.equal(log.record(l, plan, change), false);
    assert.ok(log.solved(l, plan));
    assert.equal(data.get(key), raw);
  }
});
