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

test("all 24 new first reference witnesses avoid returns to any berth including the start", () => {
  const wave = levels.filter((l) => l.id >= "TP-0313" && l.id <= "TP-0336");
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

test("waiting at a shared berth is free, while early entrance to a closed outlet is not", () => {
  const B = { 0: "R", 1: "S", 2: "E" };
  const deferred = play(313, { A: { 0: "R", 2: "D" }, B });
  wonIn(deferred, 4);
  assert.deepEqual(
    deferred.frames[1].hulls.map((h) => h.port),
    ["R", "R"],
  );
  blocked(play(313, { A: { 0: "R", 1: "D" }, B }), "phase", 1, ["A"]);
});

test("two hulls can arrive at one berth; only the addressed hull is finished", () => {
  const A = { 0: "H", 1: "E", 2: "D" },
    B = { 0: "S", 1: "E" };
  const r = play(315, { A, B });
  wonIn(r, 4);
  assert.deepEqual(
    r.frames[2].hulls.map(({ port, arrived }) => [port, arrived]),
    [
      ["E", null],
      ["E", 2],
    ],
  );
  blocked(play(315, { A, B: { ...B, 2: "D" } }), "finished", 2, ["B"]);
});

test("the same phase after a cycle does not extend one hull's deadline", () => {
  const B = { 2: "K" };
  wonIn(play(316, { A: { 2: "H", 4: "D" }, B }), 6);
  const late = play(316, { A: { 2: "H", 8: "D" }, B });
  blocked(late, "late", 9, ["A"]);
  assert.equal(late.frames[9].hulls[0].dest, "D");
  assert.equal(late.frames[9].hulls[1].arrived, 3);
  wonIn(play(316, { A: { 5: "S", 6: "K", 7: "D" }, B }), 8);
});

test("a pause beside the lock works; a second command during the long lane does not", () => {
  const B = { 0: "H", 1: "E" },
    A = { 0: "H", 2: "D" };
  wonIn(play(317, { A, B }), 4);
  blocked(play(317, { A: { ...A, 3: "S" }, B }), "moving", 3, ["A"]);
});

test("two drawn diagonals never conflict, while a real shared channel does", () => {
  wonIn(play(319, { A: { 0: "E" }, B: { 0: "D" } }), 2);
  wonIn(play(319, { A: { 0: "R", 1: "K", 2: "E" }, B: { 0: "R", 1: "D" } }), 4);
  blocked(
    play(319, { A: { 0: "R", 1: "K", 2: "E" }, B: { 0: "R", 1: "K", 2: "D" } }),
    "collision",
    1,
    ["A", "B"],
  );
});

test("a hull finished at the hub does not block an independent transit or departure", () => {
  const A = { 0: "R", 2: "E" },
    B = { 0: "R" },
    C = { 0: "H", 1: "D" };
  const r = play(321, { A, B, C });
  wonIn(r, 4);
  assert.deepEqual(
    r.frames[2].hulls.slice(0, 2).map(({ port, arrived }) => [port, arrived]),
    [
      ["R", null],
      ["R", 1],
    ],
  );
  blocked(play(321, { A, B: { ...B, 1: "H" }, C }), "finished", 1, ["B"]);
});

test("change a final lane rather than divide the same arrival tick", () => {
  const A = { 0: "H", 1: "R", 2: "D", 3: "K" };
  const r = play(323, { A, B: { 0: "S", 1: "D" } });
  wonIn(r, 5);
  assert.deepEqual(
    r.frames[3].hulls.map(({ port, arrived }) => [port, arrived]),
    [
      ["D", null],
      ["D", 3],
    ],
  );
  blocked(play(323, { A, B: { 0: "S", 1: "R", 2: "D" } }), "collision", 2, [
    "A",
    "B",
  ]);
});

test("the first sender's two real paths change the recipient's outlet", () => {
  const C = { 0: "K", 1: "E" };
  wonIn(play(330, { A: { 0: "R" }, B: { 3: "D" }, C }), 5);
  wonIn(play(330, { A: { 0: "H", 1: "R" }, B: { 4: "K", 5: "D" }, C }), 7);
  blocked(play(330, { A: { 0: "H", 1: "R" }, B: { 4: "D" }, C }), "phase", 4, [
    "B",
  ]);
});

test("a physically open outlet can close before the parcel is ready", () => {
  const A = { 0: "R" },
    C = { 0: "R", 1: "S", 2: "E" };
  blocked(play(332, { A, B: { 2: "D" }, C }), "transfer", 2, ["A", "B"]);
  blocked(play(332, { A, B: { 3: "D" }, C }), "phase", 3, ["B"]);
  wonIn(play(332, { A, B: { 3: "K", 4: "D" }, C }), 6);
});

test("counterflow on the final contract changes only the independent reply route", () => {
  const A = { 0: "R" },
    B = { 3: "S", 4: "J", 5: "D" };
  wonIn(play(336, { A, B, C: { 0: "J", 2: "S", 3: "A" } }), 6);
  const sameBerth = play(336, { A, B, C: { 0: "J", 3: "S", 4: "A" } });
  wonIn(sameBerth, 6);
  assert.deepEqual(
    sameBerth.frames[4].hulls.slice(1).map((h) => h.port),
    ["S", "S"],
  );
  wonIn(play(336, { A, B, C: { 2: "K", 4: "H", 5: "A" } }), 7);
  blocked(play(336, { A, B, C: { 0: "J", 4: "S" } }), "collision", 4, [
    "B",
    "C",
  ]);
  let families;
  profile(at(336), 100_000, (all) => {
    families = all;
  });
  assert.ok(families.every((p) => new Map(p).get("B").join("") === "RSJD"));
});
