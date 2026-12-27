import test from "node:test";
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { bookings, traffic } from "../src/traffic.ts";
import { referenceVoyages } from "../qa/reference-voyages.mjs";

const passage = {
  ...levels[0], horizon: 8, period: 4,
  lanes: [{ a: "A", b: "H", length: 3, phases: [0, 1, 2, 3] }],
  boats: [
    { id: "A", start: "A", goal: "H", due: 8 },
    { id: "B", start: "H", goal: "A", due: 8 },
  ],
};

test("a later ship can rule out an earlier launch, but landing and launching can coincide", () => {
  const plan = empty(passage);
  plan.B[2] = "A";
  const row = traffic(passage, plan, simulate(passage, plan), 0, "A");
  assert.deepEqual(row.map(cell => cell.state),
    ["crossing", "crossing", "busy", "busy", "busy", "free", "idle", "idle"]);
  assert.equal(row[0].later.start, 2);
  assert.deepEqual(row[4].trip, { boat: "B", from: "H", to: "A", start: 2, end: 5 });
  plan.A[5] = "H";
  const run = simulate(passage, plan);
  assert.equal(run.status, "won");
  assert.equal(traffic(passage, plan, run, 0, "A")[5].state, "planned");
});

test("rejected orders reserve nothing, an accepted passage survives a later stop", () => {
  const plan = empty(passage);
  plan.A[0] = "H";
  plan.B[0] = "A";
  const row = traffic(passage, plan, simulate(passage, plan), 0, "B");
  assert.equal(row[0].state, "conflict");
  assert.equal(row[0].trip, undefined);
  assert.equal(row[1].state, "unknown");
  plan.B[0] = "";
  plan.B[1] = "A";
  const conflict = traffic(passage, plan, simulate(passage, plan), 0, "B");
  assert.equal(conflict[1].state, "conflict");
  assert.equal(conflict[2].trip.boat, "A");
  assert.equal(conflict[3].state, "unknown");
});

test("check the whole tide, intervening orders, pickup and exact signal", () => {
  const available = (l, p = empty(l), lane = 0, boat = "A") =>
    traffic(l, p, simulate(l, p), lane, boat).filter(c => c.state === "free").map(c => c.tick);
  assert.deepEqual(available({ ...passage, lanes: [{ ...passage.lanes[0], phases: [0, 1, 3] }] }), [3]);
  assert.deepEqual(available({ ...passage, exact: true }), [5]);
  const plan = empty(passage);
  plan.A[1] = "H";
  assert.deepEqual(available(passage, plan), []);
  const level = levels[4], relay = empty(level);
  assert.deepEqual(available(level, relay, 1, "B"), []);
  relay.A[0] = "H";
  assert.deepEqual(available(level, relay, 1, "B"), [2]);
});

test("each reference crossing occupies exactly its interval and can be restored", t => {
  let launches = 0, underway = 0;
  const rows = referenceVoyages();
  assert.equal(rows.length, 1096);
  for (const [level, plan] of rows) {
    const { id, boats, lanes } = level;
    const run = simulate(level, plan);
    assert.equal(run.status, "won", id);
    const busy = lanes.map((_, i) => bookings(level, plan, run, i));
    let total = 0;
    for (const boat of boats) {
      let from = boat.start;
      for (const [start, to] of plan[boat.id].entries()) {
        if (!to) continue;
        const i = lanes.findIndex(l => l.a === from && l.b === to || l.a === to && l.b === from);
        const end = start + lanes[i].length;
        for (let t = start; t < end; t++) {
          assert.deepEqual(busy[i][t], { boat: boat.id, from, to, start, end }, id);
          total++;
        }
        const copy = { ...plan, [boat.id]: [...plan[boat.id]] };
        copy[boat.id][start] = "";
        const row = traffic(level, copy, simulate(level, copy), i, boat.id);
        assert.equal(row[start].state, "free", id + "/" + boat.id + "/" + start);
        assert.equal(copy[boat.id][start], "");
        from = to;
        launches++;
      }
    }
    assert.equal(busy.flat().filter(Boolean).length, total, id);
    underway += total;
  }
  t.diagnostic(JSON.stringify({ launches, underway }));
});
