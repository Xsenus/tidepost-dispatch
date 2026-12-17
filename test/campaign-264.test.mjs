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

test("independent direct routes are brief; taking both through one berth can add a real bottleneck", () => {
  wonIn(play(242, { A: { 0: "D" }, B: { 0: "E" } }), 2);
  wonIn(play(242, { A: { 0: "H", 1: "K", 2: "D" }, B: { 0: "E" } }), 3);
  const joint = play(242, {
    A: { 0: "H", 1: "K", 2: "D" },
    B: { 0: "H", 1: "K", 2: "E" },
  });
  assert.equal(joint.problem.code, "collision");
  assert.equal(joint.problem.tick, 1);
  assert.equal(profile(at(242)).routeFamilies, 4);
});

test("the first finished hull stays at its port while the second completes", () => {
  const A = { 0: "D" },
    B = { 0: "H", 2: "E" };
  const win = play(245, { A, B });
  wonIn(win, 5);
  assert.equal(win.frames[1].hulls.find((x) => x.id === "A").arrived, 1);
  assert.equal(play(245, { A: { ...A, 1: "E" }, B }).problem.code, "finished");
});

test("one hull can accept a new order on a tick when the other is still crossing", () => {
  const B = { 0: "H", 1: "E" };
  wonIn(play(252, { A: { 0: "R", 2: "K", 3: "D" }, B }), 4);
  const bad = play(252, { A: { 0: "R", 1: "K", 3: "D" }, B });
  assert.equal(bad.problem.code, "moving");
  assert.equal(bad.problem.tick, 1);
});

test("the map permits a real connected path, not a hop between nearby symbols", () => {
  wonIn(play(256, { A: { 0: "H", 1: "D" }, B: { 0: "K", 1: "E" } }), 3);
  wonIn(play(256, { A: { 0: "S", 2: "D" }, B: { 0: "E" } }), 3);
  assert.equal(
    play(256, { A: { 0: "D" }, B: { 0: "E" } }).problem.code,
    "route",
  );
});

test("a deadline is inclusive; that does not add a new open departure", () => {
  const B = { 0: "S", 1: "E" };
  const win = play(255, { A: { 0: "H", 1: "R", 3: "D" }, B });
  wonIn(win, 5);
  assert.equal(win.frames.at(-1).hulls.find((x) => x.id === "A").arrived, 5);
  assert.equal(
    play(255, { A: { 0: "H", 2: "R", 4: "D" }, B }).problem.code,
    "phase",
  );
});

test("one extra wait in Luga changes the legal exits after the same handoff route", () => {
  const A = { 0: "H" },
    early = { 3: "S", 4: "R" },
    late = { 3: "S", 5: "R" };
  wonIn(play(264, { A, B: early, C: { 7: "D" } }), 9);
  wonIn(play(264, { A, B: late, C: { 8: "S", 10: "D" } }), 11);
  wonIn(play(264, { A, B: late, C: { 8: "J", 9: "D" } }), 11);
  assert.equal(
    play(264, { A, B: late, C: { 7: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(play(264, { A, B: late, C: { 8: "D" } }).problem.code, "phase");
  const previous = play(240, { A, B: early, C: { 7: "D" } });
  assert.equal(previous.problem.code, "phase");
  assert.equal(previous.problem.tick, 4);
});

test("the farther deadline goes first via the other hull's finish in this contract", () => {
  const A = { 0: "R" },
    B = { 4: "H", 5: "K", 7: "D" },
    C = { 3: "H", 4: "D", 6: "K", 7: "E" };
  wonIn(play(261, { A, B, C }), 9);
  const swapped = play(261, {
    A,
    B: { 3: "H", 4: "K", 6: "D" },
    C: { 4: "H", 5: "D", 7: "K", 8: "E" },
  });
  assert.equal(swapped.problem.code, "phase");
  assert.equal(swapped.problem.tick, 8);
  // TP-0157 reverses the recipient lettering for the same physical goals.
  const previous = play(157, { A, B: C, C: B });
  assert.equal(previous.problem.code, "phase");
  assert.equal(previous.problem.tick, 7);
});
