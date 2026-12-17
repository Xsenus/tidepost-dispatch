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
  assert.deepEqual(run.problem.boats, boats);
}

test("all 24 new recipes have a loop-free first winning solver witness", () => {
  const wave = levels.filter((l) => l.id >= "TP-0337" && l.id <= "TP-0360");
  assert.equal(wave.length, 24);
  for (const l of wave) {
    const { plan } = solve(l);
    assert.ok(plan, l.id);
    for (const b of l.boats) {
      const path = [b.start, ...plan[b.id].filter(Boolean)];
      assert.equal(new Set(path).size, path.length, `${l.id} ${b.id}`);
    }
    assert.equal(simulate(l, plan).status, "won");
  }
});

test("an idle hull at dispatch leaves the other hull's independent lane available", () => {
  wonIn(play(337, { A: { 0: "D" }, B: { 1: "E" } }), 3);
  wonIn(play(337, { A: { 0: "D" }, B: { 0: "H", 1: "K", 2: "E" } }), 3);
  blocked(
    play(337, { A: { 0: "H", 1: "D" }, B: { 0: "H", 1: "K", 2: "E" } }),
    "collision",
    0,
    ["A", "B"],
  );
});

test("two distinct components have valid solutions but no jump between adjacent shores", () => {
  wonIn(play(338, { A: { 0: "H", 1: "S", 2: "D" }, B: { 0: "R", 1: "E" } }), 3);
  wonIn(play(338, { A: { 1: "D" }, B: { 0: "E" } }), 4);
  blocked(play(338, { A: { 0: "R" }, B: { 0: "E" } }), "route", 0, ["A"]);
});

test("on the two-tick channel swap changes which hull can meet its own deadline", () => {
  const A = { 0: "H", 1: "K", 3: "E" };
  wonIn(play(339, { A, B: { 0: "H", 3: "K", 5: "D" } }), 6);
  blocked(play(339, { A, B: { 0: "H", 2: "K", 4: "D" } }), "collision", 2, [
    "A",
    "B",
  ]);
  blocked(
    play(339, { A: { 0: "H", 3: "K", 5: "E" }, B: { 0: "H", 1: "K", 3: "D" } }),
    "late",
    5,
    ["A"],
  );
  wonIn(play(339, { A: { 0: "S", 2: "E" }, B: { 0: "H", 1: "K", 3: "D" } }), 4);
});

test("an earlier arrival frees the reverse lane, but using it the same tick in both directions conflicts", () => {
  const A = { 0: "S", 1: "E", 2: "D" };
  wonIn(play(342, { A, B: { 1: "E" } }), 3);
  blocked(play(342, { A, B: { 2: "E" } }), "collision", 2, ["A", "B"]);
});

test("either middle alternative removes the tick-one counterflow with unchanged departure times", () => {
  const A = { 0: "H", 1: "K", 3: "D" },
    B = { 0: "S", 1: "E" },
    C = { 0: "K", 1: "H" };
  blocked(play(348, { A, B, C }), "collision", 1, ["A", "C"]);
  wonIn(play(348, { A, B, C: { 0: "S", 2: "H" } }), 4);
  wonIn(play(348, { A: { 0: "H", 1: "S", 2: "K", 3: "D" }, B, C }), 4);
});

test("one lost handoff tick closes all three TP353 routes but leaves TP305 direct", () => {
  const early = { 0: "R" },
    late = { 0: "H", 2: "R" },
    C = { 0: "R" };
  for (const B of [{ 3: "D" }, { 3: "K", 4: "D" }, { 3: "S", 4: "D" }]) {
    const run = play(353, { A: early, B, C });
    wonIn(run, 6);
    assert.equal(run.frames[2].hulls.find((h) => h.id === "A").arrived, 2);
  }
  blocked(play(353, { A: late, B: { 3: "D" }, C }), "transfer", 3, ["A", "B"]);
  blocked(play(353, { A: late, B: { 4: "D" }, C }), "phase", 4, ["B"]);
  for (const via of ["K", "S"])
    blocked(play(353, { A: late, B: { 4: via, 5: "D" }, C }), "phase", 5, ["B"]);
  wonIn(play(305, { A: late, B: { 4: "D" }, C }), 6);
});

test("one narrow lane supports both arrival orders because the exit windows differ", () => {
  wonIn(
    play(351, { A: { 0: "H", 1: "K", 3: "D" }, B: { 0: "H", 3: "K", 5: "E" } }),
    6,
  );
  wonIn(
    play(351, { A: { 0: "H", 3: "K", 5: "D" }, B: { 0: "H", 1: "K", 3: "E" } }),
    7,
  );
  blocked(
    play(351, { A: { 0: "H", 1: "K", 3: "D" }, B: { 0: "H", 1: "K", 3: "E" } }),
    "collision",
    1,
    ["A", "B"],
  );
});

test("a simultaneous arrival releases the shared approach but not the transferred letter", () => {
  const A = { 0: "R" },
    B = { 3: "K", 4: "D" },
    C = { 1: "R", 2: "A", 4: "E" };
  const r = play(356, { A, B, C });
  wonIn(r, 6);
  assert.deepEqual(
    r.frames[2].hulls.map((h) => h.port),
    ["R", "R", "R"],
  );
  blocked(play(356, { A, B: { 2: "K", 4: "D" }, C }), "transfer", 2, [
    "A",
    "B",
  ]);
  wonIn(play(356, { A, B: { 3: "D" }, C: { 0: "S", 2: "E" } }), 6);
});

test("reroute after handoff to keep the unrelated reply free of a shared reservation", () => {
  const A = { 0: "H" },
    C = { 0: "S", 2: "H", 3: "R" };
  wonIn(play(357, { A, B: { 3: "S", 4: "K", 6: "D" }, C }), 8);
  wonIn(play(357, { A, B: { 3: "R", 5: "D" }, C: { 0: "J", 1: "R" } }), 7);
  blocked(play(357, { A, B: { 3: "R", 5: "D" }, C }), "collision", 3, [
    "B",
    "C",
  ]);
});

test("at one shared destination only the independent approach or the recipient's last tick changes", () => {
  const A = { 0: "H" },
    early = { 3: "R", 4: "D" },
    late = { 3: "R", 5: "D" };
  const east = { 0: "J", 3: "D" },
    north = { 0: "S", 1: "R", 3: "D" };
  wonIn(play(360, { A, B: early, C: east }), 6);
  wonIn(play(360, { A, B: late, C: north }), 7);
  blocked(play(360, { A, B: early, C: north }), "collision", 4, ["B", "C"]);
  let sets;
  profile(at(360), 100_000, (all) => {
    sets = all;
  });
  assert.ok(sets.every((x) => new Map(x).get("B").join("") === "HRD"));
});
