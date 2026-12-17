import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { profile } from "../scripts/campaign-profile.mjs";

const at = (n) =>
  levels.find((l) => l.id === `TP-${String(n).padStart(4, "0")}`);
function play(n, orders) {
  const l = at(n),
    p = empty(l);
  for (const [id, row] of Object.entries(orders))
    for (const [t, port] of Object.entries(row)) p[id][Number(t)] = port;
  return simulate(l, p);
}
function wonIn(r, tick) {
  assert.equal(r.status, "won");
  assert.equal(r.frames.at(-1).tick, tick);
}
function blocked(r, code, tick) {
  assert.equal(r.status, "blocked");
  assert.equal(r.problem.code, code);
  assert.equal(r.problem.tick, tick);
}

test("counterflow can enter on the exact tick of release, not one tick before", () => {
  const A = { 0: "H", 1: "K", 3: "D" };
  wonIn(play(267, { A, B: { 3: "H", 5: "E" } }), 6);
  blocked(play(267, { A, B: { 2: "H", 4: "E" } }), "collision", 2);
  wonIn(play(267, { A: { 0: "S", 2: "D" }, B: { 2: "H", 4: "E" } }), 5);
});

test("a three-tick channel must stay open across the cycle boundary", () => {
  const waits = { 4: "H", 7: "D" };
  wonIn(play(269, { A: waits }), 8);
  blocked(play(269, { A: { 5: "H" } }), "phase", 5);
  wonIn(play(269, { A: { 0: "K", 2: "S", 3: "D" } }), 4);
});

test("either hull can take the narrow crossing first; simultaneous counterflow is invalid", () => {
  wonIn(play(276, { A: { 0: "D" }, B: { 2: "A" } }), 4);
  wonIn(play(276, { A: { 2: "D" }, B: { 0: "A" } }), 4);
  blocked(play(276, { A: { 0: "D" }, B: { 0: "A" } }), "collision", 0);
  wonIn(play(276, { A: { 0: "S", 1: "D" }, B: { 0: "A" } }), 3);
});

test("two incoming lanes can finish at one shared berth while another hull departs on its own", () => {
  const r = play(277, {
    A: { 0: "H", 1: "D" },
    B: { 0: "S", 1: "D" },
    C: { 0: "E" },
  });
  wonIn(r, 3);
  assert.deepEqual(
    r.frames.at(-1).hulls.map((h) => h.arrived),
    [3, 3, 2],
  );
});

test("the independent hull and later recipient can use different outlet assignments", () => {
  const A = { 0: "R" },
    C = { 0: "H", 3: "D", 5: "E" };
  wonIn(play(284, { A, B: { 3: "K", 5: "D" }, C }), 7);
  wonIn(play(284, { A, B: { 3: "H", 4: "D" }, C: { 0: "H", 2: "E" } }), 6);
  blocked(play(284, { A, B: { 3: "H", 4: "D" }, C }), "collision", 4);
});

test("counterflow before handoff leaves a freshly freed lane; a one-tick delay changes the decision", () => {
  const A = { 0: "H" },
    B = { 4: "J", 6: "E" },
    C = { 2: "H", 4: "A" };
  wonIn(play(288, { A, B, C }), 7);
  blocked(play(288, { A, B: { 2: "J" }, C }), "transfer", 2);
  blocked(
    play(288, { A, B: { 3: "J", 5: "E" }, C: { 3: "H", 5: "A" } }),
    "collision",
    3,
  );
  wonIn(play(288, { A, B: { 3: "R", 4: "E" }, C: { 3: "H", 5: "A" } }), 7);
  assert.ok(profile(at(288)).routeFamilies >= 6);
});

test("on a short contract two hulls share a start, not their first water lane", () => {
  wonIn(play(266, { A: { 0: "D" }, B: { 0: "E" } }), 2);
  wonIn(play(266, { A: { 0: "H", 1: "D" }, B: { 0: "S", 1: "K", 2: "E" } }), 3);
  blocked(
    play(266, { A: { 0: "S", 1: "D" }, B: { 0: "S", 1: "K", 2: "E" } }),
    "collision",
    0,
  );
});

test("switching the last lane can outrun an early approach to a closed gate", () => {
  wonIn(play(272, { A: { 0: "K", 3: "D" } }), 4);
  wonIn(play(272, { A: { 0: "S", 1: "J", 2: "D" } }), 3);
  blocked(play(272, { A: { 0: "H", 1: "K", 2: "D" } }), "phase", 2);
});

test("a detour by the first sender changes the legal middle route and the final handoff", () => {
  const early = { 0: "H" },
    late = { 0: "K", 1: "H" };
  wonIn(play(285, { A: early, B: { 2: "S", 4: "R" }, C: { 6: "D" } }), 8);
  wonIn(
    play(285, { A: late, B: { 3: "K", 4: "R" }, C: { 7: "T", 8: "D" } }),
    9,
  );
  blocked(play(285, { A: late, B: { 3: "S" } }), "phase", 3);
  blocked(
    play(285, { A: late, B: { 3: "K", 4: "R" }, C: { 6: "D" } }),
    "transfer",
    6,
  );
});

test("a recipient has one winning outlet while the independent hull can avoid or time counterflow", () => {
  const A = { 0: "R" },
    B = { 3: "S", 4: "E" };
  wonIn(play(283, { A, B, C: { 0: "S", 2: "R", 3: "H", 5: "D" } }), 6);
  wonIn(play(283, { A, B, C: { 0: "S", 3: "D" } }), 5);
  blocked(play(283, { A, B, C: { 0: "S", 3: "R", 4: "H" } }), "collision", 3);
  blocked(
    play(283, { A, B: { 3: "H", 5: "E" }, C: { 0: "S", 3: "D" } }),
    "phase",
    5,
  );
  let sets;
  profile(at(283), 100_000, (all) => {
    sets = all;
  });
  assert.ok(
    sets.every(
      (paths) =>
        JSON.stringify(new Map(paths).get("B")) ===
        JSON.stringify(["R", "S", "E"]),
    ),
  );
});

test("an independent early lane release leaves two later return paths for the recipient", () => {
  const A = { 0: "H", 1: "K", 3: "R" },
    C = { 0: "S", 2: "E" };
  const direct = play(286, { A, B: { 5: "S", 7: "D" }, C });
  wonIn(direct, 9);
  assert.equal(direct.frames[4].hulls.find((b) => b.id === "C").arrived, 4);
  wonIn(play(286, { A, B: { 5: "E", 6: "S", 8: "D" }, C }), 10);
  let sets;
  profile(at(286), 100_000, (all) => {
    sets = all;
  });
  assert.ok(
    sets.every(
      (paths) =>
        JSON.stringify(new Map(paths).get("C")) ===
        JSON.stringify(["A", "S", "E"]),
    ),
  );
});
