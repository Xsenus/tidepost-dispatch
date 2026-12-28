import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { simulate, empty } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { commissions } from "../src/commissions.ts";

// Enumerate all orders up to delivery. Returning to an earlier port is legal.
// No orders after the last delivery are considered, since they never execute.
export function* voyages(level) {
  const plan = empty(level);
  const busy = level.lanes.map(() => Array(level.horizon).fill(false));
  function* choose(i, port, tick) {
    const boat = level.boats[i];
    if (port === boat.goal) {
      if (i + 1 < level.boats.length) {
        yield* choose(i + 1, level.boats[i + 1].start, 0);
      } else {
        const run = simulate(level, plan);
        if (run.status === "won") yield { plan: structuredClone(plan), run };
      }
      return;
    }
    if (tick >= boat.due) return;
    yield* choose(i, port, tick + 1);
    for (const [k, lane] of level.lanes.entries()) {
      const to = lane.a === port ? lane.b : lane.b === port ? lane.a : "";
      const arrival = tick + lane.length;
      if (!to || arrival > boat.due) continue;
      let clear = true;
      for (let t = tick; t < arrival; t++)
        if (busy[k][t] || !lane.phases.includes(t % level.period)) clear = false;
      if (!clear) continue;
      plan[boat.id][tick] = to;
      busy[k].fill(true, tick, arrival);
      yield* choose(i, to, arrival);
      busy[k].fill(false, tick, arrival);
      plan[boat.id][tick] = "";
    }
  }
  yield* choose(0, level.boats[0].start, 0);
}

export function witnesses({ index, boat, port, tick }) {
  const level = levels[index];
  const row = level.boats.findIndex(b => b.id === boat);
  const wins = [];
  let other, otherTick;
  for (const { plan, run } of voyages(level)) {
    const berth = run.frames[tick]?.hulls[row].port === port;
    const finish = run.frames.at(-1).tick;
    if (berth && run.frames[tick - 1].hulls[row].port !== port) {
      wins.push({ replay: plan, deliveryTick: finish });
    } else if (!other || berth) {
      // Prefer a near miss: tied up at the right pier but already there earlier.
      other = plan;
      otherTick = finish;
    }
  }
  assert.equal(wins.length, 1, level.id + " should have one qualifying voyage");
  assert.ok(other, level.id + " should also allow a regular delivery");
  return { index, ...wins[0], other, otherTick };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(commissions.map(witnesses)));
