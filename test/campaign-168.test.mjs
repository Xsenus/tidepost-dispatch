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
  for (const [id, moves] of Object.entries(orders)) {
    for (const [t, dest] of Object.entries(moves)) plan[id][Number(t)] = dest;
  }
  return simulate(level, plan);
}
function wonIn(run, tick) {
  assert.equal(run.status, "won");
  assert.equal(run.frames.at(-1).tick, tick);
}

test("short interludes limit timing, without replacing alternative choices with free waits", () => {
  for (const [id, hulls, families, earliest, latest] of [
    [145, 1, 3, 3, 5],
    [148, 1, 3, 2, 3],
    [149, 2, 2, 2, 3],
  ]) {
    const level = at(id);
    const p = profile(level);
    assert.deepEqual(
      [level.boats.length, p.routeFamilies, p.fastestFinish, p.slowestFinish],
      [hulls, families, earliest, latest],
    );
    assert.equal(p.minTotalIdleBeforeDelivery, 0);
    assert.ok(level.boats.every((b) => !b.from));
  }
  wonIn(play(145, { A: { 0: "H", 1: "K", 2: "D" } }), 3);
  wonIn(play(145, { A: { 4: "D" } }), 5);
  assert.equal(play(145, { A: { 0: "D" } }).problem.code, "phase");
  wonIn(play(148, { A: { 0: "H", 1: "D" } }), 2);
  wonIn(play(148, { A: { 2: "D" } }), 3);
});

test("a single two-tick leg spans the cycle boundary; a tick too early closes it", () => {
  wonIn(play(146, { A: { 0: "H", 2: "D" } }), 4);
  wonIn(play(146, { A: { 3: "D" } }), 5);
  assert.equal(play(146, { A: { 2: "D" } }).problem.code, "phase");
});

test("a bridge releases precisely at arrival; the same-tick crossing may precede release elsewhere", () => {
  const A = { 0: "H", 1: "K", 3: "D" };
  wonIn(play(151, { A, B: { 3: "H", 5: "A" } }), 6);
  assert.equal(
    play(151, { A, B: { 2: "H", 5: "A" } }).problem.code,
    "collision",
  );
  const p = profile(at(152));
  assert.ok(p.collisionRejected > 0);
  wonIn(
    play(152, {
      A: { 0: "H", 2: "K", 3: "J", 5: "D" },
      B: { 0: "H", 1: "S", 2: "J", 3: "D" },
    }),
    7,
  );
});

test("late delivery changes the available receiving route, not just its waiting time", () => {
  const early = { A: { 0: "H", 1: "R" }, B: { 3: "D" } };
  const late = { A: { 0: "S", 2: "R" }, B: { 5: "K", 6: "D" } };
  wonIn(play(153, early), 5);
  wonIn(play(153, late), 7);
  assert.equal(play(153, { ...late, B: early.B }).problem.code, "transfer");
  assert.equal(play(153, { ...late, B: { 5: "D" } }).problem.code, "phase");
  assert.equal(profile(at(153)).routeFamilies, 4);
});

test("the receiving boat honors the handoff tick and the separately occupied lane", () => {
  const A = { 0: "H", 1: "R" };
  const C = { 3: "R", 5: "D" };
  wonIn(play(156, { A, B: { 5: "H", 7: "A" }, C }), 8);
  assert.equal(
    play(156, { A, B: { 3: "H", 7: "A" }, C }).problem.code,
    "transfer",
  );
  assert.equal(
    play(156, { A, B: { 4: "H", 7: "A" }, C }).problem.code,
    "collision",
  );
});

test("independent outgoing boats don't wait for the incoming dispatch", () => {
  const schedule = {
    A: { 0: "H", 1: "R" },
    B: { 0: "K", 2: "D" },
    C: { 0: "S", 1: "E" },
  };
  wonIn(play(161, schedule), 3);
  assert.equal(at(161).boats.filter((b) => b.from).length, 0);
});

test("the late final dispatch needs the next window, not a return to the starting port", () => {
  const A = { 0: "S", 2: "R" };
  const C = { 0: "K", 2: "H", 6: "A" };
  wonIn(play(168, { A, B: { 5: "K", 8: "D" }, C }), 9);
  assert.equal(
    play(168, { A, B: { 5: "K", 7: "D" }, C }).problem.code,
    "phase",
  );
});
