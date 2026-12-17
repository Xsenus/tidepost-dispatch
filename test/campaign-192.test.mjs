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
const wonIn = (run, tick) => {
  assert.equal(run.status, "won");
  assert.equal(run.frames.at(-1).tick, tick);
};

test("three interludes, with no waiting required by the fastest path", () => {
  for (const [id, hulls, families, earliest, latest] of [
    [169, 1, 4, 2, 4],
    [170, 2, 2, 2, 3],
    [171, 1, 3, 3, 3],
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
  wonIn(play(171, { A: { 0: "H", 2: "D" } }), 3);
  wonIn(play(171, { A: { 0: "S", 2: "D" } }), 3);
  assert.equal(play(171, { A: { 0: "S", 1: "D" } }).problem.code, "moving");
});

test("one common berth holds two hulls; an independent departure isn't a handoff", () => {
  wonIn(play(170, { A: { 0: "H", 1: "D" }, B: { 0: "H", 1: "E" } }), 2);
  wonIn(play(170, { A: { 1: "H", 2: "D" }, B: { 0: "H", 1: "E" } }), 3);
  const level = at(170);
  assert.equal(level.ports.find((p) => p.id === "H").name, "Якорь");
  assert.equal(level.boats.find((b) => b.id === "A").goal, "D");
  assert.ok(level.boats.every((b) => !b.from));
});

test("unused slack is not an order and an unnecessary same-tick departure breaks a real handoff", () => {
  const A = { 0: "R" };
  wonIn(play(176, { A, B: { 2: "D" } }), 4);
  wonIn(play(176, { A, B: { 2: "H", 3: "D" } }), 4);
  assert.equal(
    play(176, { A, B: { 1: "H", 3: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(profile(at(176)).minTotalIdleBeforeDelivery, 2);
});

test("when the early shore is missed, the receiving hull still has its long direct window", () => {
  const fast = { A: { 0: "H", 1: "R" }, B: { 3: "K", 4: "D" } };
  const late = { A: { 0: "S", 2: "R" }, B: { 5: "D" } };
  wonIn(play(177, fast), 6);
  const missed = play(177, { ...fast, B: { 3: "K", 5: "D" } });
  assert.equal(missed.problem.code, "phase");
  assert.equal(missed.problem.tick, 5);
  wonIn(play(177, late), 8);
  assert.equal(play(177, { ...late, B: fast.B }).problem.code, "transfer");
  assert.equal(
    play(177, { ...late, B: { 5: "K", 6: "D" } }).problem.code,
    "phase",
  );
});

test("a receiving hull may use the lane on the arrival tick of a different hull", () => {
  const A = { 0: "R" };
  const C = { 1: "R" };
  const B = { 3: "H", 5: "D" };
  wonIn(play(180, { A, B, C }), 6);
  assert.equal(
    play(180, { A, C, B: { 2: "H", 5: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(
    play(180, { A, C, B: { 4: "H", 6: "D" } }).problem.code,
    "phase",
  );
});

test("true sharing recognizes only the named sender, not a later passenger at the same dock", () => {
  const won = play(181, {
    A: { 0: "R" },
    B: { 2: "S", 3: "E" },
    C: { 1: "H", 3: "R" },
  });
  wonIn(won, 4);
  assert.equal(at(181).boats[1].from, "A");
  assert.equal(won.frames[3].hulls.find((b) => b.id === "C").arrived, null);
});

test("two handoffs: an early second arrival permits the main window; the late second leg needs the detour", () => {
  const A = { 0: "H" };
  const early = { 3: "J", 4: "R" };
  const late = { 3: "S", 5: "R" };
  wonIn(play(192, { A, B: early, C: { 7: "D" } }), 9);
  wonIn(play(192, { A, B: late, C: { 8: "J", 9: "D" } }), 11);
  assert.equal(
    play(192, { A, B: late, C: { 7: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(play(192, { A, B: late, C: { 8: "D" } }).problem.code, "phase");
});
