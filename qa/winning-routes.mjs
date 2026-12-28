// Exercise all successful schedules, including waits and repeated visits.
// Run separately from the short UI tests. The JSON report goes to stdout.
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { goals } from "../src/goals.ts";
import { cargo, sender } from "../src/chart-mail.ts";
import { itinerary } from "../src/chart-route.ts";
import { departures } from "../src/planning.ts";
import { voyages } from "./commission-plans.mjs";

const results = [];
for (const l of levels) {
  const stats = { id:l.id, wins:0, loops:0, orders:0, handoffs:0, ticks:0 };
  const target = goals(l);
  let fastest = Infinity, fewest = Infinity, together = false;
  for (const {plan, run} of voyages(l)) {
    const finish = run.frames.at(-1).tick;
    const count = Object.values(plan).reduce((n,row) => n + row.filter(Boolean).length, 0);
    stats.wins++;
    stats.ticks += finish;
    stats.orders += count;
    fastest = Math.min(fastest, finish);
    fewest = Math.min(fewest, count);
    together ||= finish === target.fastest && count === target.fewest;
    let loop = false;
    for (const [i,b] of l.boats.entries()) {
      const row = plan[b.id];
      const legs = itinerary(l, plan, b.id, run);
      const calls = [b.start, ...row.filter(Boolean)];
      loop ||= new Set(calls).size !== calls.length;
      assert.equal(legs.length, calls.length - 1, l.id);
      const first = row.findIndex(Boolean);
      const relay = b.from && run.frames.at(-1).hulls.find(h => h.id === b.from);
      let k = 0;
      for (const f of run.frames) {
        const t = f.tick, h = f.hulls[i];
        const held = h.port === b.goal ? "delivered" : !relay || t > first ? "aboard"
          : relay.arrived < t ? "ready" : "waiting";
        assert.equal(cargo(l, f, h), held, l.id);
        if (t) {
          const pickup = sender(l, run.frames[t - 1].hulls, h, t);
          assert.equal(pickup, t === first + 1 ? b.from : undefined, l.id);
          if (pickup) stats.handoffs++;
        }
        if (!row[t]) continue;
        const leg = legs[k++];
        assert.equal(leg.tick, t, l.id);
        assert.equal(leg.from, h.port, l.id);
        assert.equal(leg.to, row[t], l.id);
        const at = t + l.lanes[leg.lane].length;
        assert.equal(departures(l, plan, f, b.id).get(row[t]), at, l.id);
        assert.equal(run.frames[at].hulls[i].port, row[t], l.id);
      }
    }
    if (loop) stats.loops++;
  }
  assert.deepEqual({fastest, fewest, together}, target, l.id);
  results.push(stats);
  if (results.length % 100 === 0) console.error(results.length, "contracts");
}
console.log(JSON.stringify(results));
