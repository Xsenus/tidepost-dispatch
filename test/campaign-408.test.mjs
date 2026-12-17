import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate, empty } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { levels } from "../src/levels.ts";
function at(n) {
  return levels.find((l) => l.id === `TP-${String(n).padStart(4, "0")}`);
}
function play(n, rows) {
  const l = at(n),
    p = empty(l);
  for (const [b, row] of Object.entries(rows)) Object.assign(p[b], row);
  return simulate(l, p);
}
function wonIn(r, when) {
  assert.equal(r.status, "won", JSON.stringify(r.problem));
  assert.equal(r.frames.at(-1).tick, when);
}
function blocked(r, code, when, boats) {
  assert.equal(r.status, "blocked");
  assert.equal(r.problem.code, code);
  assert.equal(r.problem.tick, when);
  assert.deepEqual(r.problem.boats, boats);
}
test("the first witness for each of the new 24 levels is a winning route without repeated ports", () => {
  const wave = levels.filter((l) => l.id >= "TP-0385" && l.id <= "TP-0408");
  assert.equal(wave.length, 24);
  for (const l of wave) {
    const { plan } = solve(l);
    assert.ok(plan, l.id);
    for (const b of l.boats) {
      const route = [b.start, ...plan[b.id].filter(Boolean)];
      assert.equal(new Set(route).size, route.length, `${l.id} ${b.id}`);
    }
    assert.equal(simulate(l, plan).status, "won", l.id);
  }
});
test("the earlier reverse trip uses the channel first, but the forward trip has two wins", () => {
  const B = { 0: "A" };
  wonIn(play(385, { A: { 2: "D" }, B }), 4);
  wonIn(play(385, { A: { 0: "S", 1: "D" }, B }), 3);
  blocked(play(385, { A: { 0: "D" }, B }), "collision", 0, ["A", "B"]);
});
test("physical freedom at arrival does not transfer a bag, and the next phase need not permit return", () => {
  const A = { 0: "H" };
  blocked(play(386, { A, B: { 2: "A" } }), "transfer", 2, ["A", "B"]);
  blocked(play(386, { A, B: { 3: "A" } }), "phase", 3, ["B"]);
  wonIn(play(386, { A, B: { 3: "S", 4: "A" } }), 5);
  wonIn(play(386, { A, B: { 3: "R", 4: "A" } }), 6);
});
test("a shared origin has only one entry on the earliest strip, with a different independent branch for either hull", () => {
  blocked(
    play(388, { A: { 0: "H", 1: "K", 2: "D" }, B: { 0: "H", 1: "E" } }),
    "collision",
    0,
    ["A", "B"],
  );
  wonIn(play(388, { A: { 0: "H", 1: "K", 2: "D" }, B: { 1: "E" } }), 3);
  wonIn(play(388, { A: { 0: "S", 1: "K", 2: "D" }, B: { 0: "H", 1: "E" } }), 3);
});
test("the approaching craft conflicts with the departing craft one tick into the same opposite lane", () => {
  const A = { 0: "H", 1: "R" },
    B = { 0: "H", 2: "E" };
  blocked(play(391, { A, B }), "collision", 1, ["A", "B"]);
  wonIn(play(391, { A, B: { 0: "S", 2: "E" } }), 4);
  wonIn(play(391, { A: { 0: "K", 1: "R" }, B }), 4);
});
test("a tight crossing can neither yield to an opposing hull nor wait merely one tick", () => {
  const A = { 0: "H", 1: "D" },
    B = { 0: "S", 1: "K", 2: "E" };
  blocked(play(395, { A, B, C: { 1: "H", 3: "K" } }), "collision", 1, [
    "A",
    "C",
  ]);
  blocked(play(395, { A: { 0: "H", 2: "D" }, B, C: { 2: "K" } }), "phase", 2, [
    "A",
  ]);
  wonIn(play(395, { A, B, C: { 2: "K" } }), 4);
});
test("an arrived hull rejects a new command while another hull can transit the same destination", () => {
  const B = { 0: "S", 2: "E" };
  blocked(play(399, { A: { 0: "H", 1: "K" }, B }), "finished", 1, ["A"]);
  wonIn(play(399, { A: { 0: "H" }, B }), 4);
  wonIn(play(399, { A: { 0: "H" }, B: { 0: "H", 2: "K", 3: "E" } }), 5);
});
test("a recipient only leaves after delivery, while the unrelated craft has already started", () => {
  const A = { 0: "H" },
    C = { 0: "S", 1: "E" };
  blocked(play(402, { A, B: { 2: "R" }, C }), "transfer", 2, ["A", "B"]);
  wonIn(play(402, { A, B: { 3: "R" }, C }), 5);
  wonIn(play(402, { A, B: { 3: "S", 6: "R" }, C }), 7);
});
test("either arrival at the shared transfer shore can avoid a counterflow across tide wrap", () => {
  const A = { 0: "R" },
    B = { 4: "S", 6: "D" },
    C = { 3: "S", 5: "R" };
  blocked(play(405, { A, B, C }), "collision", 5, ["B", "C"]);
  wonIn(play(405, { A, B, C: { 3: "K", 5: "R" } }), 7);
  wonIn(play(405, { A, B: { 4: "K", 5: "D" }, C }), 7);
});
test("the second recipient can return to the original start on two routes but cannot depart in the arrival tick", () => {
  const A = { 0: "H" },
    B = { 2: "R" };
  blocked(play(406, { A, B, C: { 4: "A" } }), "transfer", 4, ["B", "C"]);
  wonIn(play(406, { A, B, C: { 5: "A" } }), 8);
  wonIn(play(406, { A, B, C: { 5: "H", 7: "A" } }), 8);
});
test("only the named recipient waits for the handoff, even when another craft starts on the same island", () => {
  const B = { 0: "H" },
    C = { 0: "A" };
  blocked(play(407, { A: { 2: "D" }, B, C }), "transfer", 2, ["A", "B"]);
  wonIn(play(407, { A: { 3: "D" }, B, C }), 5);
  wonIn(play(407, { A: { 3: "D" }, B, C: { 0: "K", 1: "A" } }), 5);
});
test("two opposite hulls can change either of their routes without changing the delivery schedule", () => {
  const A = { 0: "H" },
    B = { 0: "K", 3: "H" },
    C = { 3: "K", 5: "D" };
  blocked(play(408, { A, B, C }), "collision", 3, ["B", "C"]);
  wonIn(play(408, { A, B, C: { 3: "D" } }), 6);
  const early = { 0: "S", 1: "H" };
  wonIn(play(408, { A, B: early, C }), 6);
  blocked(play(408, { A, B: early, C: { 2: "K", 4: "D" } }), "transfer", 2, [
    "A",
    "C",
  ]);
});

test("both outbound trips cannot share the north lane with the independent reverse trip", () => {
  const A = { 0: "H", 1: "K", 3: "D" },
    B = { 0: "H", 3: "K", 5: "E" },
    C = { 0: "K", 3: "H" };
  blocked(play(398, { A, B, C }), "collision", 3, ["B", "C"]);
  blocked(play(398, { A, B, C: { 0: "K", 5: "H" } }), "phase", 5, ["C"]);
  wonIn(play(398, { A, B: { 0: "H", 1: "S", 2: "E" }, C }), 5);
  wonIn(
    play(398, {
      A: { 0: "H", 2: "S", 4: "D" },
      B: { 0: "H", 1: "K", 5: "E" },
      C: { 1: "K", 3: "H" },
    }),
    6,
  );
});

test("mandatory early transit cannot substitute for the delayed named sender", () => {
  const A = { 0: "H", 1: "K", 2: "D" },
    early = { 0: "H" },
    late = { 0: "S", 2: "H" };
  const win = play(403, { A, B: { 3: "E" }, C: early });
  wonIn(win, 5);
  assert.equal(win.frames[1].hulls.find((h) => h.id === "A").port, "H");
  assert.equal(win.frames[1].hulls.find((h) => h.id === "C").arrived, null);
  blocked(play(403, { A, B: { 3: "E" }, C: late }), "transfer", 3, ["B", "C"]);
  wonIn(play(403, { A, B: { 4: "E" }, C: late }), 6);
});
