import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../qa/catalog.json" with { type: "json" };
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { cargo, sender, letterFlight, stamping } from "../src/chart-mail.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { chart } from "../src/chart.ts";

test("Every reference voyage picks up mail exactly once and stamps it at its goal", t => {
  const catalogue = new Map(manifest.levels.map(entry => [entry.id, entry.replay]));
  let states = 0, transfers = 0, deliveries = 0;
  for (const level of levels) {
    const plan = catalogue.get(level.id);
    const { status, frames } = simulate(level, plan);
    assert.equal(status, "won", level.id);
    const map = layout(level);
    for (const boat of level.boats) {
      const departure = plan[boat.id].findIndex(Boolean);
      const arrival = frames.findIndex(f => f.hulls.find(h => h.id === boat.id).port === boat.goal);
      const sourceArrival = boat.from && frames.findIndex(f =>
        f.hulls.find(h => h.id === boat.from).port === boat.start);
      assert.ok(departure >= 0 && arrival > departure, level.id);
      if (boat.from) assert.ok(sourceArrival >= 0 && sourceArrival < departure, level.id);
      for (const frame of frames) {
        const { tick } = frame;
        const hull = frame.hulls.find(h => h.id === boat.id);
        const expected = tick >= arrival ? "delivered" : !boat.from || tick > departure
          ? "aboard" : tick > sourceArrival ? "ready" : "waiting";
        const at = level.id + "/" + boat.id + "/" + tick;
        assert.equal(cargo(level, frame, hull), expected, at);
        states++;
        if (!tick) continue;
        const previous = frames[tick - 1];
        const from = sender(level, previous.hulls, hull, tick);
        assert.equal(from, tick === departure + 1 ? boat.from : undefined, at);
        if (tick === arrival) deliveries++;
        if (!from) continue;
        transfers++;
        const old = poses(level, map, previous);
        const target = poses(level, map, frame).find(p => p.hull.id === boat.id);
        const path = letterFlight(old.find(p => p.hull.id === from),
          old.find(p => p.hull.id === boat.id), target, map);
        assert.ok(path.every((k, i) => !i || k.offset > path[i - 1].offset), at);
        assert.doesNotMatch(JSON.stringify(path), /NaN|Infinity/, at);
        assert.equal(path.at(-1).opacity, tick === arrival ? 0 : 1, at);
      }
    }
  }
  assert.equal(transfers, levels.flatMap(l => l.boats).filter(b => b.from).length);
  assert.equal(deliveries, levels.flatMap(l => l.boats).length);
  assert.equal(stamping.at(-1).opacity, 1);
  t.diagnostic(`${levels.length} voyages, ${states} cargo states, ${transfers} transfers, ${deliveries} deliveries`);
});

test("An early departure stays blocked. Returning to the berth never picks up a second letter", () => {
  const level = structuredClone(levels.find(l => l.id === "TP-0005"));
  level.horizon = level.boats[1].due = 9;
  const plan = empty(level);
  plan.A[0] = "H";
  plan.B[1] = "A";
  const blocked = simulate(level, plan);
  assert.equal(blocked.problem.code, "transfer");
  assert.match(chart(level, blocked.frames.at(-1)), /data-cargo="waiting"/);
  plan.B[1] = "";
  plan.B[2] = "A";
  plan.B[3] = "H";
  plan.B[6] = "D";
  const { status, frames } = simulate(level, plan);
  assert.equal(status, "won");
  assert.deepEqual(frames.slice(1).map(f => sender(level, frames[f.tick - 1].hulls, f.hulls[1], f.tick)),
    [undefined, undefined, "A", undefined, undefined, undefined, undefined]);
  assert.match(chart(level, frames[2]), /B — может забрать письмо/);
  assert.match(chart(level, frames[4]), /B — письмо на борту/);
  assert.match(chart(level, frames.at(-1)), /B — письмо доставлено/);
});
