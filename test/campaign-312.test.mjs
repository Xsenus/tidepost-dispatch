import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { profile } from "../scripts/campaign-profile.mjs";
import { levels } from "../src/levels.ts";

const at = (n) =>
  levels.find((l) => l.id === `TP-${String(n).padStart(4, "0")}`);
function play(n, orders) {
  const l = at(n),
    p = empty(l);
  for (const [id, row] of Object.entries(orders))
    for (const [t, port] of Object.entries(row)) p[id][Number(t)] = port;
  return simulate(l, p);
}
function wonIn(run, tick) {
  assert.equal(run.status, "won");
  assert.equal(run.frames.at(-1).tick, tick);
}
function blocked(run, code, tick, boats) {
  assert.equal(run.status, "blocked");
  assert.equal(run.problem.code, code);
  assert.equal(run.problem.tick, tick);
  if (boats) assert.deepEqual(run.problem.boats, boats);
}

test("312 milestone retains a clean non-cyclic first reference solution for each new contract", () => {
  for (const l of levels.filter(
    (l) => l.id >= "TP-0289" && l.id <= "TP-0312",
  )) {
    const { plan } = solve(l);
    assert.ok(plan, l.id);
    for (const b of l.boats) {
      const path = [b.start, ...plan[b.id].filter(Boolean)];
      assert.equal(new Set(path).size, path.length, `${l.id} hull ${b.id}`);
    }
    assert.equal(simulate(l, plan).status, "won", l.id);
  }
});

test("the short deadline can expire while another hull still has a legal itinerary", () => {
  const B = { 0: "S", 2: "E" };
  wonIn(play(290, { A: { 0: "H", 1: "D" }, B }), 5);
  blocked(play(290, { A: { 0: "H", 2: "D" }, B }), "late", 3, ["A"]);
});

test("an open long lane is occupied until arrival, including an attempted entrance a tick later", () => {
  const A = { 0: "H", 1: "K", 3: "D" },
    C = { 0: "S", 2: "H" };
  wonIn(play(292, { A, B: { 0: "H", 3: "K", 5: "E" }, C }), 6);
  wonIn(play(292, { A, B: { 0: "S", 3: "E" }, C }), 5);
  blocked(play(292, { A, B: { 0: "H", 2: "K", 4: "E" }, C }), "collision", 2, [
    "A",
    "B",
  ]);
});

test("adjacent independent ports are safe, while reversing a contested lane is not", () => {
  const A = { 0: "H", 1: "D" },
    B = { 0: "S", 1: "E" };
  wonIn(play(300, { A, B, C: { 0: "K", 1: "H", 2: "A" } }), 3);
  blocked(play(300, { A, B, C: { 1: "H", 3: "A" } }), "collision", 1, [
    "A",
    "C",
  ]);
});

test("an earlier arrival at the same berth does not satisfy the named sender", () => {
  const A = { 0: "H", 1: "R" },
    C = { 0: "R" };
  wonIn(play(305, { A, B: { 3: "D" }, C }), 5);
  blocked(play(305, { A, B: { 1: "K" }, C }), "transfer", 1, ["A", "B"]);
  blocked(play(305, { A, B: { 2: "K" }, C }), "transfer", 2, ["A", "B"]);
});

test("the same arrival frees the lane now but releases the transferred letter next tick", () => {
  const A = { 0: "H", 1: "R" },
    B = { 4: "S", 5: "E" },
    C = { 0: "R", 3: "H", 5: "A" };
  const win = play(306, { A, B, C });
  wonIn(win, 7);
  assert.equal(win.frames[3].hulls.find((b) => b.id === "A").arrived, 3);
  blocked(play(306, { A, B: { 3: "S", 5: "E" }, C }), "transfer", 3, [
    "A",
    "B",
  ]);
  blocked(play(306, { A, B, C: { 0: "R", 2: "H", 5: "A" } }), "collision", 2, [
    "A",
    "C",
  ]);
});

test("a later listed sender, not the earlier finished independent hull, releases the parcel", () => {
  const A = { 0: "K", 1: "D" },
    C = { 0: "K", 2: "R" };
  wonIn(play(310, { A, B: { 5: "E" }, C }), 7);
  blocked(play(310, { A, B: { 3: "E" }, C }), "transfer", 3, ["B", "C"]);
});

test("reverse-listed two-stage dispatch gives two valid paths only after the second handoff", () => {
  const B = { 2: "K", 3: "R" },
    C = { 0: "H" };
  wonIn(play(312, { A: { 6: "D" }, B, C }), 8);
  wonIn(play(312, { A: { 6: "T", 7: "D" }, B, C }), 9);
  blocked(play(312, { A: { 5: "D" }, B, C }), "transfer", 5, ["A", "B"]);
  const late = { C: { 0: "K", 2: "H" }, B: { 4: "S", 6: "R" } };
  wonIn(play(312, { ...late, A: { 8: "T", 9: "D" } }), 11);
  blocked(play(312, { C: late.C, B: { 4: "K" } }), "phase", 4);
  blocked(play(312, { ...late, A: { 8: "D" } }), "phase", 8);
});

test("a wrapped three-tick lane and a shorter coastal alternative both work", () => {
  wonIn(play(295, { A: { 0: "H", 4: "D" } }), 7);
  wonIn(play(295, { A: { 0: "R", 2: "D" } }), 4);
  blocked(play(295, { A: { 0: "H", 5: "D" } }), "phase", 5);
});

test("editorial routes name the actual forced and optional ports in the fixed contract", () => {
  function variants(n, boat) {
    const paths = new Set();
    profile(at(n), 100_000, (all) => {
      for (const group of all) paths.add(new Map(group).get(boat).join(""));
    });
    return [...paths].sort();
  }
  assert.deepEqual(variants(294, "B"), ["BHSR", "BSR"]);
  assert.deepEqual(variants(298, "C"), ["DEB"]);
  assert.deepEqual(variants(307, "B"), ["HSD"]);
  assert.deepEqual(variants(307, "C"), ["ERKA", "ESKA"]);
});

test("the south fork belongs to one hull; both alternatives end on the same lane", () => {
  const A = { 0: "H", 1: "D" },
    C = { 1: "H" };
  wonIn(play(304, { A, B: { 0: "S", 2: "E" }, C }), 4);
  wonIn(play(304, { A, B: { 0: "R", 1: "S", 3: "E" }, C }), 5);
  const B = { 0: "R", 1: "S", 3: "E" };
  blocked(play(304, { A, B, C: { 3: "S" } }), "collision", 3, ["B", "C"]);
  blocked(play(304, { A, B, C: { 3: "H" } }), "phase", 3, ["C"]);
  let families;
  profile(at(304), 100_000, (all) => {
    families = all;
  });
  const paths = (id) =>
    [...new Set(families.map((x) => new Map(x).get(id).join("")))].sort();
  assert.deepEqual(paths("A"), ["AHD"]);
  assert.deepEqual(paths("B"), ["BRSE", "BSE"]);
  assert.deepEqual(paths("C"), ["EH"]);
});
