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

test("the last rotation offers a detour after the direct departure has expired", () => {
  const A = { 0: "H" },
    early = { 3: "K", 4: "R" },
    late = { 3: "S", 5: "R" };
  wonIn(play(264, { A, B: early, C: { 7: "D" } }), 9);
  wonIn(play(264, { A, B: late, C: { 8: "S", 10: "D" } }), 11);
  wonIn(play(264, { A, B: late, C: { 8: "J", 9: "D" } }), 11);
  assert.equal(
    play(264, { A, B: late, C: { 7: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(play(264, { A, B: late, C: { 8: "D" } }).problem.code, "phase");
});
