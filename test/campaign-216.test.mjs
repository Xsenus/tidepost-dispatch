import { test } from "node:test";
import assert from "node:assert/strict";
import { profile } from "../scripts/campaign-profile.mjs";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";

const at = (n) =>
  levels.find(({ id }) => id === `TP-${String(n).padStart(4, "0")}`);
function play(n, orders) {
  const level = at(n);
  const plan = empty(level);
  for (const [id, moves] of Object.entries(orders))
    for (const [t, dest] of Object.entries(moves)) plan[id][Number(t)] = dest;
  return simulate(level, plan);
}
function wonIn(run, tick) {
  assert.equal(run.status, "won");
  assert.equal(run.frames.at(-1).tick, tick);
}

test("quiet interludes still have alternative routes; one single-hull detour is faster than the direct crossing", () => {
  for (const [id, hulls, families, earliest, latest] of [
    [194, 2, 4, 3, 4],
    [195, 1, 4, 3, 5],
    [196, 1, 3, 3, 4],
  ]) {
    const l = at(id),
      p = profile(l);
    assert.deepEqual(
      [
        l.boats.length,
        p.routeFamilies,
        p.fastestFinish,
        p.slowestFinish,
        p.minTotalIdleBeforeDelivery,
      ],
      [hulls, families, earliest, latest, 0],
    );
    assert.ok(l.boats.every((b) => !b.from));
  }
  wonIn(play(195, { A: { 0: "H", 1: "D" } }), 3);
  wonIn(play(195, { A: { 3: "D" } }), 5);
  assert.equal(play(195, { A: { 2: "D" } }).problem.code, "phase");
});

test("two approaches fit one landing tick, one shared final lane cannot host both hulls", () => {
  wonIn(play(194, { A: { 0: "H", 1: "D" }, B: { 0: "S", 2: "D" } }), 3);
  const collision = play(194, {
    A: { 0: "H", 1: "K", 2: "D" },
    B: { 0: "S", 1: "K", 2: "D" },
  });
  assert.equal(collision.problem.code, "collision");
  assert.equal(collision.problem.tick, 2);
});

test("the far deadline leaves less slack after the lane; attempt in the opposite order misses its last window", () => {
  const queued = play(199, { A: { 2: "R", 4: "D" }, B: { 0: "R", 2: "E" } });
  wonIn(queued, 5);
  const outOfOrder = play(199, {
    A: { 0: "R", 2: "D" },
    B: { 2: "R", 4: "E" },
  });
  assert.equal(outOfOrder.problem.code, "phase");
  assert.equal(outOfOrder.problem.tick, 4);
});

test("double handoff keeps exactly the later detour when the second arrival is delayed", () => {
  const A = { 0: "H" };
  const short = { 2: "R" };
  const long = { 2: "S", 3: "R" };
  wonIn(play(207, { A, B: short, C: { 4: "D" } }), 5);
  wonIn(play(207, { A, B: long, C: { 5: "S", 6: "D" } }), 7);
  assert.equal(
    play(207, { A, B: long, C: { 4: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(play(207, { A, B: long, C: { 5: "D" } }).problem.code, "phase");
});

test("an open local phase is not a complete crossing window", () => {
  assert(
    at(210)
      .lanes.find((l) => l.a === "A" && l.b === "D")
      .phases.includes(0),
  );
  assert.equal(play(210, { A: { 0: "D" } }).problem.code, "phase");
  wonIn(play(210, { A: { 0: "H", 1: "D" } }), 3);
  wonIn(play(210, { A: { 3: "D" } }), 5);
});

test("the receiving boat must wait on its handoff but still respect the independent boat's lane", () => {
  const A = { 0: "H", 1: "R" },
    B = { 4: "K", 6: "D" },
    C = { 0: "K", 2: "H", 6: "A" };
  wonIn(play(216, { A, B, C }), 7);
  const early = play(216, { A, B: { 3: "K", 6: "D" }, C });
  assert.equal(early.problem.code, "transfer");
  const competing = play(216, { A, B, C: { 0: "R", 4: "K", 6: "H", 8: "A" } });
  assert.equal(competing.problem.code, "collision");
  assert.equal(competing.problem.tick, 4);
});

test("a delayed common handoff removes routes for both receiving hulls", () => {
  const early = { A: { 0: "H", 1: "R" }, B: { 3: "D" }, C: { 4: "E" } };
  const late = { A: { 0: "S", 2: "R" }, B: { 5: "J", 6: "D" }, C: { 5: "E" } };
  wonIn(play(205, early), 6);
  wonIn(play(205, { ...early, C: { 3: "J", 4: "E" } }), 5);
  wonIn(play(205, late), 8);
  assert.equal(play(205, { ...late, B: { 5: "D" } }).problem.code, "phase");
  const shared = play(205, { ...late, C: { 5: "J", 7: "E" } });
  assert.equal(shared.problem.code, "collision");
  assert.equal(shared.problem.tick, 5);
  const closed = play(205, { ...late, C: { 6: "J", 7: "E" } });
  assert.equal(closed.problem.code, "phase");
  assert.equal(closed.problem.tick, 6);
});
