import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { levels } from "../src/levels.ts";

const at = (n) =>
  levels.find((l) => l.id === `TP-${String(n).padStart(4, "0")}`);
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
function blocked(r, code, t, hulls) {
  assert.equal(r.status, "blocked");
  assert.equal(r.problem.code, code);
  assert.equal(r.problem.tick, t);
  assert.deepEqual(r.problem.boats, hulls);
}

test("all 24 new first winning replays are loop-free and fixed together with their IDs", () => {
  const wave = levels.filter((l) => l.id >= "TP-0433" && l.id <= "TP-0456");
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
test("with A on the direct lane, B can take the Kosa detour that closes in TP-0413", () => {
  const C = { 0: "D" };
  blocked(play(434, { A: { 0: "R" }, B: { 0: "A" }, C }), "collision", 0, [
    "A",
    "B",
  ]);
  blocked(play(434, { A: { 0: "J" }, B: { 0: "A" }, C }), "route", 0, ["A"]);
  wonIn(play(434, { A: { 0: "H", 1: "R" }, B: { 0: "A" }, C }), 3);
  wonIn(play(434, { A: { 0: "R" }, B: { 2: "A" }, C }), 4);
  const A = { 0: "R" },
    viaKosa = { 1: "H", 4: "A" };
  wonIn(play(434, { A, B: viaKosa, C }), 5);
  blocked(play(413, { A, B: viaKosa, C: { 0: "E" } }), "phase", 4, ["B"]);
  blocked(play(413, { A, B: { 1: "H" }, C: { 0: "E" } }), "late", 5, [
    "B",
  ]);
});
test("a visible three-tick lane with only two phases never opens, but two different real final lanes do", () => {
  const B = { 0: "S", 1: "E" },
    C = { 0: "K", 2: "D" };
  blocked(play(435, { A: { 0: "D" }, B, C }), "phase", 0, ["A"]);
  wonIn(play(435, { A: { 0: "H", 1: "D" }, B, C }), 3);
  blocked(
    play(435, { A: { 0: "H", 1: "D" }, B, C: { 1: "D" } }),
    "collision",
    1,
    ["A", "C"],
  );
  const sameGoal = play(435, { A: { 0: "K", 2: "D" }, B, C: { 1: "D" } });
  wonIn(sameGoal, 3);
  assert.deepEqual(
    sameGoal.frames
      .at(-1)
      .hulls.filter((h) => h.id !== "B")
      .map((h) => [h.port, h.arrived]),
    [
      ["D", 3],
      ["D", 3],
    ],
  );
});
test("arrival at the deadline counts as success while a valid departure one tick later does not", () => {
  const B = { 0: "S", 1: "E" };
  wonIn(play(436, { A: { 0: "H", 2: "D" }, B }), 4);
  wonIn(play(436, { A: { 0: "S", 2: "D" }, B }), 4);
  blocked(play(436, { A: { 0: "H", 3: "D" }, B }), "late", 4, ["A"]);
});
test("both directions can traverse the entire three-tick tide wrap but not simultaneously", () => {
  const A = { 0: "D" },
    B = { 0: "S", 4: "E" },
    C = { 4: "S" };
  blocked(play(438, { A, B, C }), "collision", 4, ["B", "C"]);
  wonIn(play(438, { A, B: { 0: "J", 3: "E" }, C }), 7);
  wonIn(play(438, { A, B, C: { 3: "J", 5: "S" } }), 7);
  blocked(play(438, { A, B: { 0: "S", 3: "E" }, C }), "phase", 3, ["B"]);
});
test("the same destination command is legal from home but invalid after a different earlier command", () => {
  const B = { 0: "S", 1: "E" };
  wonIn(play(443, { A: { 0: "D" }, B }), 3);
  blocked(play(443, { A: { 0: "H", 1: "D" }, B }), "route", 1, ["A"]);
  wonIn(play(443, { A: { 0: "H", 1: "K", 2: "D" }, B }), 3);
});
test("crossing lanes stay independent and both permit a one-tick wait, unlike TP-0346", () => {
  const r = play(445, { A: { 0: "D" }, B: { 0: "E" }, C: { 0: "K" } });
  wonIn(r, 3);
  assert.deepEqual(
    r.frames[1].hulls.slice(0, 2).map((h) => h.lane),
    [0, 1],
  );
  wonIn(play(445, { A: { 1: "D" }, B: { 1: "E" }, C: { 0: "K" } }), 4);
  blocked(
    play(445, { A: { 2: "D" }, B: { 1: "E" }, C: { 0: "K" } }),
    "phase",
    2,
    ["A"],
  );
  wonIn(play(346, { A: { 0: "E" }, B: { 0: "D" } }), 3);
  blocked(play(346, { A: { 1: "E" }, B: { 1: "D" } }), "phase", 1, ["A"]);
});
test("one idle craft at a shared port does not prevent the second from leaving", () => {
  const B = { 0: "H", 1: "E" };
  wonIn(play(446, { A: { 0: "H", 3: "D" }, B }), 4);
  blocked(play(446, { A: { 0: "H", 1: "D" }, B }), "phase", 1, ["A"]);
  wonIn(play(446, { A: { 0: "S", 2: "K", 4: "D" }, B }), 5);
});
test("an early finished hull and a transit hull can reach the same port but only one continues", () => {
  const B = { 0: "S", 1: "E" };
  const r = play(448, { A: { 0: "H", 1: "E", 3: "D" }, B });
  wonIn(r, 4);
  assert.deepEqual(
    r.frames[3].hulls.map((x) => x.port),
    ["E", "E"],
  );
  assert.deepEqual(
    r.frames[3].hulls.map((x) => x.arrived),
    [null, 3],
  );
  blocked(play(448, { A: { 0: "H", 1: "E" }, B }), "late", 6, ["A"]);
});
test("the recipient can bypass the independent counterflow at either end of the final approach", () => {
  const A = { 0: "H" },
    B = { 3: "K", 4: "D" },
    C = { 3: "K", 5: "S" };
  blocked(play(449, { A, B, C }), "collision", 4, ["B", "C"]);
  wonIn(play(449, { A, B: { 3: "J", 4: "D" }, C }), 7);
  wonIn(play(449, { A, B, C: { 0: "S" } }), 6);
});
test("early arrival of the other sender cannot issue the recipient's package", () => {
  const A = { 0: "H" },
    early = { 0: "H" },
    late = { 0: "S", 2: "H" };
  wonIn(play(450, { A, B: { 3: "D" }, C: early }), 5);
  blocked(play(450, { A, B: { 3: "D" }, C: late }), "transfer", 3, ["B", "C"]);
  blocked(play(450, { A, B: { 4: "D" }, C: late }), "phase", 4, ["B"]);
  wonIn(play(450, { A, B: { 4: "S", 5: "D" }, C: late }), 7);
});
test("the second handoff rather than the already-visited port controls the return trip", () => {
  const A = { 0: "H" },
    C = { 2: "R" };
  blocked(play(451, { A, B: { 4: "H" }, C }), "transfer", 4, ["B", "C"]);
  wonIn(play(451, { A, B: { 5: "H" }, C }), 7);
  wonIn(play(451, { A, B: { 5: "K", 8: "H" }, C }), 9);
});
test("the freed original lane is still not available for the first recipient on the handoff tick", () => {
  const A = { 0: "H" },
    C = { 3: "R", 4: "D" };
  blocked(play(453, { A, B: { 2: "A" }, C }), "transfer", 2, ["A", "B"]);
  wonIn(play(453, { A, B: { 3: "A" }, C }), 6);
  wonIn(play(453, { A, B: { 3: "S", 4: "A" }, C: { 3: "J", 4: "D" } }), 6);
});
test("with a delayed middle handoff the final hull can revisit the earlier relay instead of using a closed direct slot", () => {
  const A = { 0: "H" },
    early = { 2: "R" },
    late = { 2: "S", 4: "R" };
  wonIn(play(456, { A, B: early, C: { 5: "D" } }), 7);
  blocked(play(456, { A, B: late, C: { 6: "D" } }), "transfer", 6, ["B", "C"]);
  blocked(play(456, { A, B: late, C: { 7: "D" } }), "phase", 7, ["C"]);
  wonIn(play(456, { A, B: late, C: { 7: "H", 9: "D" } }), 11);
});

test("a different hull may leave the occupied destination port before the long craft reaches it", () => {
  const A = { 0: "H", 3: "D" },
    B = { 0: "E" },
    C = { 0: "K", 3: "D" };
  blocked(play(442, { A: { 0: "H", 1: "D", 3: "D" }, B, C }), "moving", 1, [
    "A",
  ]);
  wonIn(play(442, { A, B, C }), 5);
});
test("a collision from the shared origin is avoided by changing either departing mail carrier", () => {
  const A = { 3: "E" },
    B = { 0: "S", 1: "H" },
    C = { 0: "S", 1: "K", 2: "D" };
  blocked(play(454, { A, B, C }), "collision", 0, ["B", "C"]);
  wonIn(play(454, { A, B, C: { 0: "K", 2: "D" } }), 5);
  wonIn(play(454, { A, B: { 0: "H" }, C }), 5);
  const viaStvor = play(454, { A: { 4: "E" }, B: { 0: "K", 2: "H" }, C });
  wonIn(viaStvor, 6);
  assert.deepEqual(
    viaStvor.frames.at(-1).hulls.map((h) => h.arrived),
    [6, 3, 3],
  );
});
