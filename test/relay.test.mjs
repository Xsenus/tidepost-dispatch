import test from "node:test";
import assert from "node:assert/strict";
import { relays, relayState } from "../src/relay.ts";
import { simulate, empty } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { beacons } from "../src/beacons.ts";
import { plays } from "../qa/beacons.mjs";
import { departures } from "../src/planning.ts";
import qa from "../qa/catalog.json" with {type: "json"};

test("a handoff can be corrected before dispatch without guessing delivery or silently changing orders", () => {
  const level = levels[4];
  const plan = empty(level);
  const row = () => relays(level, plan, simulate(level, plan))[0];
  assert.equal(row().target, undefined);
  plan.A[0] = "H";
  assert.equal(row().ready, 2);
  assert.deepEqual(row().target, {boat: "B", tick: 2});
  plan.B[1] = "D";
  plan.B[2] = "D";
  assert.deepEqual(row().target, {boat: "B", tick: 1});
  assert.equal(row().pickup, null);
  assert.equal(relayState(row(), simulate(level, plan).frames[1], true)[0], "error");
  assert.equal(plan.B[1], "D");
  plan.B[1] = "";
  assert.equal(row().pickup, 2);
  assert.equal(row().rejected, false);
});

test("the tide can open later than the earliest pickup", () => {
  const level = { ...levels[4], horizon: 4,
    boats: levels[4].boats.map(b => b.from ? {...b, due: 4} : b),
    lanes: levels[4].lanes.map((l, i) => i ? {...l, phases: [3]} : l) };
  const plan = empty(level);
  plan.A[0] = "H";
  const [ticket] = relays(level, plan, simulate(level, plan));
  assert.equal(ticket.ready, 2);
  assert.deepEqual(ticket.target, {boat: "B", tick: 3});
  assert.equal(ticket.pickup, null);
});

test("the relay strip reports accepted pickups and actual deliveries on every replay frame", t => {
  const rows = levels.map((l,i) => [l, qa.levels[i].replay]).concat(beacons.map((l,i) => [l, plays[i]]));
  let count = 0, states = 0;
  for (const [level, plan] of rows) {
    const run = simulate(level, plan);
    const tickets = relays(level, plan, run);
    assert.equal(tickets.length, level.boats.filter(b => b.from).length);
    for (const row of tickets) {
      const {id, i, source} = row;
      const take = plan[id].findIndex(Boolean);
      assert.equal(row.ready, run.frames.at(-1).hulls[source].arrived + 1);
      assert.ok(row.ready <= take);
      assert.deepEqual(row.target, {boat: id, tick: take});
      assert.ok(departures(level, plan, run.frames[take], id).has(plan[id][take]));
      for (const f of run.frames) {
        const state = f.hulls[i].arrived !== null ? "done" : f.tick > take ? "aboard" :
          f.tick >= row.ready ? "ready" : f.tick + 1 === row.ready ? "landing" : "waiting";
        assert.equal(relayState(row, f, false)[0], state, level.id);
        states++;
      }
      count++;
    }
  }
  assert.ok(count > 461);
  t.diagnostic(JSON.stringify({count, states}));
});
