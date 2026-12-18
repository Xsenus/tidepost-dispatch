import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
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
function wonIn(r, t) {
  assert.equal(r.status, "won", JSON.stringify(r.problem));
  assert.equal(r.frames.at(-1).tick, t);
}
function blocked(r, code, t, boats) {
  assert.equal(r.status, "blocked");
  assert.equal(r.problem.code, code);
  assert.equal(r.problem.tick, t);
  assert.deepEqual(r.problem.boats, boats);
}
test("this wave's fixed 24 first winning versions do not repeat a visited port", () => {
  const wave = levels.filter((l) => l.id >= "TP-0409" && l.id <= "TP-0432");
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
test("counterflow in the second tick of a held lane does not block the third hull", () => {
  const A = { 0: "H", 2: "E" },
    C = { 0: "K", 2: "D" };
  blocked(play(409, { A, B: { 1: "R" }, C }), "collision", 1, ["A", "B"]);
  wonIn(play(409, { A, B: { 2: "R" }, C }), 4);
  wonIn(play(409, { A: { 0: "S", 1: "E" }, B: { 1: "R" }, C }), 3);
});
test("after the first craft frees the lane the window can still reject the second", () => {
  const A = { 0: "H", 1: "K", 3: "D" };
  blocked(play(410, { A, B: { 0: "H", 2: "K", 4: "E" } }), "collision", 2, [
    "A",
    "B",
  ]);
  blocked(play(410, { A, B: { 0: "H", 3: "K", 5: "E" } }), "phase", 3, ["B"]);
  wonIn(play(410, { A, B: { 0: "J", 1: "E" } }), 4);
});
test("the port reached by a finished hull can still be navigated by an active one", () => {
  const B = { 0: "H", 2: "E" },
    A = { 0: "H" };
  const ok = play(414, { A, B });
  wonIn(ok, 4);
  assert.deepEqual(
    ok.frames[2].hulls.map((x) => x.port),
    ["H", "H"],
  );
  blocked(play(414, { A: { 0: "H", 2: "E" }, B }), "finished", 2, ["A"]);
  wonIn(play(414, { A, B: { 0: "S", 1: "E" } }), 3);
});
test("commands for an in-transit hull are blocked but an independent start is allowed", () => {
  const B = { 1: "S", 2: "E" };
  blocked(play(420, { A: { 0: "H", 1: "D", 3: "D" }, B }), "moving", 1, ["A"]);
  wonIn(play(420, { A: { 0: "H", 3: "D" }, B }), 4);
  wonIn(play(420, { A: { 0: "K", 2: "D" }, B }), 4);
});
test("two hulls can share the late half-open north strip while the third uses the south", () => {
  const A = { 0: "H", 1: "D" },
    C = { 0: "S", 3: "D" };
  blocked(play(422, { A, B: { 0: "H", 2: "D" }, C }), "collision", 2, [
    "A",
    "B",
  ]);
  wonIn(play(422, { A, B: { 0: "H", 3: "D" }, C }), 5);
  wonIn(play(422, { A, B: { 0: "H", 1: "K", 2: "D" }, C }), 5);
});
test("spatial proximity never creates a direct lane inside a connected area", () => {
  const B = { 0: "K", 2: "E" };
  blocked(play(424, { A: { 0: "H", 1: "K" }, B }), "route", 1, ["A"]);
  wonIn(play(424, { A: { 0: "H", 1: "D" }, B }), 4);
  wonIn(play(424, { A: { 0: "H", 1: "S", 3: "K", 4: "D" }, B }), 5);
});
test("two ready transfers may use two different lanes but not the same outgoing lane", () => {
  const A = { 0: "R" },
    B = { 3: "H", 4: "D" },
    C = { 3: "S", 4: "D" };
  wonIn(play(425, { A, B, C }), 6);
  blocked(play(425, { A, B, C: { 3: "H", 4: "D" } }), "collision", 3, [
    "B",
    "C",
  ]);
  blocked(play(425, { A, B: { 2: "H", 4: "D" }, C }), "transfer", 2, [
    "A",
    "B",
  ]);
});
test("the order A-C-B can deliver back to the origin through either final route", () => {
  const A = { 0: "H" },
    C = { 2: "S" };
  blocked(play(426, { A, B: { 4: "A" }, C }), "transfer", 4, ["B", "C"]);
  wonIn(play(426, { A, B: { 5: "A" }, C }), 8);
  wonIn(play(426, { A, B: { 5: "J", 6: "A" }, C }), 8);
});
test("a later handoff leaves the detour winning even when the direct lane is gone", () => {
  const C = { 0: "K", 2: "D" },
    late = { 0: "K", 2: "H" };
  const early = play(427, { A: { 0: "H" }, B: { 3: "E" }, C });
  const slowerIndependent = play(427, {
    A: { 0: "H" },
    B: { 3: "E" },
    C: { 0: "S", 2: "D" },
  });
  wonIn(early, 5);
  wonIn(slowerIndependent, 5);
  assert.deepEqual(
    early.frames[5].hulls.map((h) => h.arrived),
    [2, 5, 3],
  );
  assert.deepEqual(
    slowerIndependent.frames[5].hulls.map((h) => h.arrived),
    [2, 5, 4],
  );
  blocked(play(427, { A: late, B: { 3: "E" }, C }), "transfer", 3, ["A", "B"]);
  blocked(play(427, { A: late, B: { 4: "E" }, C }), "phase", 4, ["B"]);
  wonIn(play(427, { A: late, B: { 4: "S", 5: "E" }, C }), 7);
});
test("the recipient is ready a tick before the third hull has freed the channel", () => {
  const A = { 0: "H" },
    C = { 2: "K", 4: "D" };
  blocked(play(428, { A, B: { 3: "K", 5: "E" }, C }), "collision", 3, [
    "B",
    "C",
  ]);
  wonIn(play(428, { A, B: { 4: "K", 6: "E" }, C }), 7);
  wonIn(play(428, { A, B: { 3: "S", 4: "E" }, C }), 6);
});
test("the very early independent finish does not issue the C-to-A package", () => {
  const B = { 0: "E" },
    C = { 0: "H" };
  blocked(play(430, { A: { 1: "K", 4: "D" }, B, C }), "transfer", 1, [
    "A",
    "C",
  ]);
  wonIn(play(430, { A: { 3: "K", 4: "D" }, B, C }), 6);
  wonIn(play(430, { A: { 4: "S", 5: "D" }, B, C: { 0: "K", 2: "H" } }), 7);
});
test("different receivers can trade their branches instead of both entering the first two-tick lane", () => {
  const A = { 0: "H" },
    B = { 3: "K", 5: "D" };
  wonIn(play(432, { A, B, C: { 3: "S", 4: "E" } }), 6);
  blocked(play(432, { A, B, C: { 3: "K", 5: "E" } }), "collision", 3, [
    "B",
    "C",
  ]);
  wonIn(play(432, { A, B: { 3: "J", 4: "D" }, C: { 3: "K", 5: "E" } }), 7);
});

test("the TP421 crews need distinct final channels, whichever hull takes the southern one", () => {
  const A = { 0: "H", 1: "K", 3: "D" },
    B = { 0: "J", 2: "S", 3: "K", 4: "D" };
  blocked(play(421, { A, B }), "collision", 4, ["A", "B"]);
  wonIn(play(421, { A, B: { 0: "J", 2: "S", 5: "D" } }), 7);
  const south = { 0: "H", 1: "S", 4: "D" };
  blocked(
    play(421, { A: south, B: { 0: "J", 2: "S", 5: "D" } }),
    "collision",
    5,
    ["A", "B"],
  );
  wonIn(play(421, { A: south, B: { 0: "H", 1: "K", 3: "D" } }), 6);
});
test("TP422 permits two distinct departures at tick four, unlike the shorter TP376 deadline", () => {
  const orders = {
    A: { 0: "H", 1: "D" },
    B: { 0: "H", 4: "D" },
    C: { 0: "K", 4: "D" },
  };
  const result = play(422, orders);
  wonIn(result, 6);
  assert.deepEqual(
    result.frames[6].hulls.map((h) => h.arrived),
    [3, 6, 6],
  );
  blocked(play(376, orders), "late", 5, ["B"]);
});
