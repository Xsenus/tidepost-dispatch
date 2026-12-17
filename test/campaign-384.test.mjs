import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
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

test("384 reaches 24 added stable IDs and first solver paths without repeated ports", () => {
  const wave = levels.filter((l) => l.id >= "TP-0361" && l.id <= "TP-0384");
  assert.equal(wave.length, 24);
  for (const l of wave) {
    const { plan } = solve(l);
    assert.ok(plan, l.id);
    for (const b of l.boats) {
      const path = [b.start, ...plan[b.id].filter(Boolean)];
      assert.equal(new Set(path).size, path.length, `${l.id} ${b.id}`);
    }
    assert.equal(simulate(l, plan).status, "won", l.id);
  }
});

test("give the two-tick shared final lane to the early deadline, not the flexible one", () => {
  const first = { 0: "H", 1: "D" },
    next = { 0: "H", 3: "D" };
  wonIn(play(361, { A: first, B: next }), 5);
  wonIn(play(361, { A: first, B: { 0: "S", 3: "D" } }), 5);
  blocked(play(361, { A: first, B: first }), "collision", 1, ["A", "B"]);
  blocked(play(361, { A: next, B: first }), "late", 3, ["A"]);
});

test("coincident arrivals let the second craft transit the first one's destination", () => {
  const B = { 0: "H", 1: "D", 3: "E" };
  wonIn(play(365, { A: { 0: "H", 1: "D" }, B: { 0: "H", 1: "E" } }), 3);
  const alt = play(365, { A: { 0: "H", 1: "K", 2: "D" }, B });
  wonIn(alt, 4);
  assert.deepEqual(
    alt.frames[1].hulls.map((h) => h.port),
    ["H", "H"],
  );
  assert.deepEqual(
    alt.frames[3].hulls.map((h) => h.port),
    ["D", "D"],
  );
  blocked(play(365, { A: { 0: "H", 1: "D" }, B }), "collision", 1, ["A", "B"]);
});

test("an open first phase is not a full window, but phase zero next cycle can complete it", () => {
  const A = { 0: "H", 1: "D" };
  wonIn(play(366, { A, B: { 4: "A" } }), 6);
  blocked(play(366, { A, B: { 2: "A" } }), "phase", 2, ["B"]);
  wonIn(play(366, { A, B: { 1: "S", 2: "A" } }), 4);
});

test("one later entrance to the same two-tick lane collides; a separate approach does not", () => {
  const A = { 0: "S", 1: "K", 3: "D" };
  wonIn(play(370, { A, B: { 0: "J", 3: "E" } }), 5);
  blocked(play(370, { A, B: { 1: "S", 2: "K", 4: "E" } }), "collision", 2, [
    "A",
    "B",
  ]);
  blocked(play(370, { A, B: { 1: "S", 3: "K", 5: "E" } }), "phase", 5, ["B"]);
  const throughStvor = { 0: "H", 2: "D" },
    otherThroughStvor = { 0: "H", 1: "K", 3: "E" };
  blocked(
    play(370, { A: throughStvor, B: otherThroughStvor }),
    "collision",
    0,
    ["A", "B"],
  );
  wonIn(play(370, { A: throughStvor, B: { 0: "J", 3: "E" } }), 5);
  wonIn(play(370, { A, B: otherThroughStvor }), 5);
});

test("an end-of-cycle two-tick window need not be open an adjacent tick", () => {
  wonIn(play(372, { A: { 0: "D" }, B: { 0: "S", 4: "E" } }), 6);
  wonIn(play(372, { A: { 0: "D" }, B: { 0: "J", 3: "E" } }), 6);
  blocked(play(372, { A: { 0: "D" }, B: { 0: "S", 3: "E" } }), "phase", 3, [
    "B",
  ]);
  blocked(play(372, { A: { 0: "D" }, B: { 0: "S", 5: "E" } }), "phase", 5, [
    "B",
  ]);
});

test("a valid departure can lose to a deadline, unlike a rejected entrance", () => {
  const A = { 0: "H" };
  wonIn(play(375, { A, B: { 0: "S", 1: "E" } }), 3);
  blocked(play(375, { A, B: { 2: "E" } }), "late", 4, ["B"]);
  blocked(play(375, { A, B: { 1: "E" } }), "phase", 1, ["B"]);
});

test("a detour through the final destination makes the second handoff miss the direct slot", () => {
  const A = { 0: "H" },
    early = { 2: "K", 3: "R" },
    viaFinal = { 2: "K", 3: "D", 4: "R" };
  wonIn(play(378, { A, B: early, C: { 5: "D" } }), 6);
  blocked(play(378, { A, B: viaFinal, C: { 5: "D" } }), "transfer", 5, [
    "B",
    "C",
  ]);
  blocked(play(378, { A, B: viaFinal, C: { 6: "D" } }), "phase", 6, ["C"]);
  wonIn(play(378, { A, B: viaFinal, C: { 6: "J", 7: "D" } }), 9);
});

test("the transit hull leaves before delivery while the actual recipient cannot", () => {
  const A = { 0: "H" },
    C = { 0: "H", 1: "E" };
  const win = play(379, { A, B: { 3: "D" }, C });
  wonIn(win, 6);
  assert.equal(win.frames[1].hulls.find((h) => h.id === "C").port, "H");
  assert.equal(win.frames[1].hulls.find((h) => h.id === "A").arrived, null);
  blocked(play(379, { A, B: { 2: "D" }, C }), "transfer", 2, ["A", "B"]);
});

test("either craft can reroute to untangle opposite use of the last chapter's lane", () => {
  const A = { 0: "H" },
    B = { 3: "K", 5: "D" },
    C = { 0: "K", 3: "H", 5: "R" };
  blocked(play(384, { A, B, C }), "collision", 3, ["B", "C"]);
  wonIn(play(384, { A, B, C: { 0: "S", 2: "R" } }), 6);
  wonIn(play(384, { A, B: { 3: "J", 5: "D" }, C }), 7);
});

test("a shared long channel gives the reverse craft no later window, but a longer route wins", () => {
  const A = { 0: "H", 1: "K", 4: "D" };
  wonIn(play(371, { A, B: { 0: "K", 1: "S", 2: "R" } }), 5);
  blocked(play(371, { A, B: { 0: "K", 1: "H", 4: "R" } }), "collision", 1, [
    "A",
    "B",
  ]);
  blocked(play(371, { A, B: { 0: "K", 4: "H" } }), "phase", 4, ["B"]);
});

test("an independent transit changes its approach before the actual handoff", () => {
  const A = { 0: "K", 1: "H" },
    B = { 4: "E" };
  blocked(play(380, { A, B, C: { 0: "K", 1: "H", 3: "D" } }), "collision", 1, [
    "A",
    "C",
  ]);
  wonIn(play(380, { A, B, C: { 0: "K", 1: "D" } }), 6);
  wonIn(play(380, { A, B, C: { 0: "S", 1: "H", 3: "D" } }), 6);
});

test("a south approach fits whichever of B or C chooses it, with A unchanged", () => {
  const A = { 0: "H", 1: "D" };
  wonIn(play(376, { A, B: { 0: "S", 3: "D" }, C: { 0: "K", 3: "D" } }), 5);
  wonIn(play(376, { A, B: { 0: "H", 3: "D" }, C: { 0: "S", 3: "D" } }), 5);
});

test("the same Luga detour departs after the actual arrival of Strizh", () => {
  const B = { 0: "D" },
    early = { 0: "H" },
    late = { 0: "K", 2: "H" };
  wonIn(play(382, { A: { 3: "S", 4: "E" }, B, C: early }), 6);
  blocked(play(382, { A: { 3: "S", 4: "E" }, B, C: late }), "transfer", 3, [
    "A",
    "C",
  ]);
  wonIn(play(382, { A: { 4: "S", 5: "E" }, B, C: late }), 7);
});
