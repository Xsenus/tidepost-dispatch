import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { nextOrder, sounding } from "../src/sounding.ts";

test("past waits are binding, this boat and the future are editable", () => {
  const l = levels[1];
  const p = { A: ["D", "A", "D"] };
  const initial = sounding(l, p, 0, "A");
  assert.equal(initial.total, 2);
  assert.deepEqual(initial.choices.map(c => c.destination).sort(), ["", "H"]);
  assert.equal(nextOrder(l, p, 0, "A"), undefined);
  assert.deepEqual(sounding(l, p, 2, "A").repair,
    { tick: 0, boat: "A", destination: "", count: 1, also: [] });
  p.A[0] = "";
  assert.deepEqual(nextOrder(l, p, 0, "A"), { tick: 1, boat: "A", destination: "H" });
  p.A[1] = "H";
  assert.equal(nextOrder(l, p, 0, "A"), undefined);
  assert.deepEqual(sounding(l, p, 3, "A"), { total: 1, choices: [], finished: 3 });
});

test("current peers are free only when blank, a forced departure can be on a different boat", () => {
  const l = levels[4], p = empty(l);
  assert.deepEqual(sounding(l, p, 0, "B").choices,
    [{ destination: "", count: 1, fastest: 3, fewest: 2 }]);
  assert.deepEqual(nextOrder(l, p, 0, "B"), { boat: "A", tick: 0, destination: "H" });
  assert.equal(nextOrder(l, p, 0, "A"), undefined);
  assert.deepEqual(sounding(l, p, 1, "B").repair,
    { boat: "A", tick: 0, destination: "H", also: [], count: 1 });
  p.B[0] = "D";
  assert.deepEqual(sounding(l, p, 0, "A").repair,
    { boat: "B", tick: 0, destination: "", also: [], count: 1 });
  p.A[0] = "H";
  p.B[0] = "";
  assert.equal(sounding(l, p, 1, "B").choices[0].destination, "");
  assert.deepEqual(nextOrder(l, p, 1, "B"), { boat: "B", tick: 2, destination: "D" });
});

test("an unfinished last tick and simultaneous empty cells give a repair of the earliest doomed row", () => {
  const l = returnLevel(returns[8]), p = empty(l);
  const q = sounding(l, p, l.horizon, "B");
  assert.deepEqual(q.repair, { tick: 0, boat: "A", destination: "S", count: 1,
    also: [{ boat: "B", destination: "H" }] });
  p.A[0] = "S";
  p.B[0] = "H";
  assert.equal(sounding(l, p, 1, "A").choices[0].destination, "");
  assert.deepEqual(sounding(l, p, l.horizon, "B").repair,
    { tick: 2, boat: "A", destination: "A", count: 1, also: [] });
  p.A[2] = "A";
  assert.equal(simulate(l, p).status, "won");
});

test("options count repeated ports, waits and full-route minima even after a shared prefix", () => {
  const l = { ...levels[0], horizon: 4, boats: [{ ...levels[0].boats[0], due: 4 }] };
  const p = empty(l);
  const got = sounding(l, p, 0, "A");
  assert.equal(got.total, 7); // Six placements of two departures and one round trip.
  p.A[0] = "H";
  assert.deepEqual(sounding(l, p, 1, "A").choices.find(c => c.destination === "A"),
    { destination: "A", count: 1, fastest: 4, fewest: 4 });
  p.A[1] = "D";
  p.A[2] = "A";
  assert.deepEqual(sounding(l, p, 4, "A"), { total: 1, choices: [], finished: 2 });
  assert.equal(nextOrder(l, p, 0, "A"), undefined);
});

test("fastest and shortest can be different and nextOrder prefers speed first", () => {
  const l = {
    ...levels[0], horizon: 5,
    boats: [{ ...levels[0].boats[0], due: 5 }],
    lanes: [...levels[0].lanes, { a: "A", b: "D", phases: [0, 1, 2, 3], length: 3 }],
  };
  const p = empty(l);
  const hold = sounding(l, p, 0, "A").choices.find(c => !c.destination);
  assert.equal(hold.fastest, 3);
  assert.equal(hold.fewest, 1);
  assert.deepEqual(nextOrder(l, p, 0, "A"), { boat: "A", tick: 1, destination: "H" });
  const tie = { ...l, lanes: l.lanes.map(e => ({ ...e, length: Math.min(e.length, 2) })) };
  assert.deepEqual(nextOrder(tie, p, 0, "A"), { boat: "A", tick: 1, destination: "D" });
});

test("object identity separates campaign, blocked and homeward charts even with identical ID and version", () => {
  for (const [task, applied] of [[storms[0], stormLevel(storms[0])], [returns[0], returnLevel(returns[0])]]) {
    const base = levels[task.index];
    const initial = sounding(base, empty(base), 0, "A");
    const revised = sounding(applied, empty(applied), 0, "A");
    assert.notDeepEqual(initial, revised);
    assert.deepEqual(sounding(base, empty(base), 0, "A"), initial);
  }
  const dead = { ...levels[0], lanes: [] };
  assert.deepEqual(sounding(dead, empty(dead), 0, "A"), { total: 0, choices: [] });
  assert.deepEqual(sounding(levels[0], empty(levels[0]), 0, "Z"), { total: 0, choices: [] });
});

test("the recommended next cell converges on all 1,064 maps from a blank plan", () => {
  for (const l of [...levels, ...storms.map(stormLevel), ...returns.map(returnLevel)]) {
    const plan = empty(l);
    let tick = 0, boat = l.boats[0].id;
    const changes = new Set();
    const first = sounding(l, plan, 0, boat).choices[0];
    plan[boat][0] = first.destination;
    while (true) {
      const next = nextOrder(l, plan, tick, boat);
      if (!next) break;
      ({ tick, boat } = next);
      const key = boat + tick;
      assert.ok(!changes.has(key), l.id);
      changes.add(key);
      assert.ok(sounding(l, plan, tick, boat).choices.some(c => c.destination === next.destination), l.id);
      plan[boat][tick] = next.destination;
    }
    assert.equal(simulate(l, plan).status, "won", l.id);
  }
});
