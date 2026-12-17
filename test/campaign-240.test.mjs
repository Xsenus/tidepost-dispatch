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

test("drawn lines may cross at the same time without sharing a lane", () => {
  wonIn(play(217, { A: { 0: "E" }, B: { 0: "D" } }), 2);
  wonIn(play(217, { A: { 0: "H", 1: "E" }, B: { 0: "D" } }), 2);
  assert.equal(profile(at(217)).routeFamilies, 4);
  wonIn(
    play(222, {
      A: { 0: "H", 1: "D" },
      B: { 0: "S", 1: "K", 2: "D" },
      C: { 1: "S", 3: "A" },
    }),
    4,
  );
  const overlap = play(222, {
    A: { 0: "H", 1: "D" },
    B: { 0: "S", 1: "D" },
    C: { 1: "S", 3: "A" },
  });
  assert.equal(overlap.problem.code, "collision");
  assert.equal(overlap.problem.tick, 1);
});

test("a two-tick crossing needs one command and prohibits a second move before arrival", () => {
  wonIn(play(223, { A: { 0: "R", 2: "D" } }), 3);
  wonIn(play(223, { A: { 0: "H", 1: "K", 2: "D" } }), 3);
  assert.equal(play(223, { A: { 0: "R", 1: "D" } }).problem.code, "moving");
});

test("the unrelated arrival can be later than the named sender in the same berth", () => {
  const A = { 0: "R" },
    C = { 3: "H", 4: "D" };
  wonIn(play(220, { A, B: { 0: "R" }, C }), 5);
  wonIn(play(220, { A, B: { 0: "S", 1: "R" }, C }), 5);
  const tooEarly = play(220, { A, B: { 0: "S", 1: "R" }, C: { 2: "D" } });
  assert.equal(tooEarly.problem.code, "transfer");
  assert.equal(tooEarly.problem.tick, 2);
});

test("the one remaining departure to the shared berth can be assigned to either hull, not both", () => {
  const A = { 0: "H", 1: "R" };
  wonIn(play(230, { A, B: { 4: "S", 5: "A" }, C: { 4: "K", 5: "D" } }), 7);
  wonIn(
    play(230, { A, B: { 4: "K", 5: "H", 7: "A" }, C: { 4: "S", 5: "D" } }),
    8,
  );
  const collision = play(230, {
    A,
    B: { 4: "K", 5: "H", 7: "A" },
    C: { 4: "K", 5: "D" },
  });
  assert.equal(collision.problem.code, "collision");
  assert.equal(
    play(230, { A, B: { 4: "K", 5: "H", 7: "A" }, C: { 5: "K", 6: "D" } })
      .problem.code,
    "phase",
  );
});

test("the receiving lane is legal on its release tick after the separate handoff", () => {
  const A = { 0: "R" },
    C = { 1: "R" };
  wonIn(play(235, { A, B: { 3: "H", 5: "D" }, C }), 7);
  assert.equal(
    play(235, { A, B: { 2: "H", 5: "D" }, C }).problem.code,
    "collision",
  );
  assert.equal(
    play(235, { A, B: { 1: "H", 5: "D" }, C }).problem.code,
    "transfer",
  );
});

test("final early and late second arrivals keep different sets of delivery routes", () => {
  const A = { 0: "H" };
  const B = { 3: "K", 4: "R" };
  const late = { 3: "S", 5: "R" };
  wonIn(play(240, { A, B, C: { 7: "D" } }), 9);
  wonIn(play(240, { A, B: late, C: { 8: "E", 9: "D" } }), 11);
  wonIn(play(240, { A, B: late, C: { 8: "K", 10: "D" } }), 11);
  assert.equal(
    play(240, { A, B: late, C: { 7: "D" } }).problem.code,
    "transfer",
  );
  assert.equal(play(240, { A, B: late, C: { 8: "D" } }).problem.code, "phase");
});

test("side passage from the fortress leads the second hull to its own goal", () => {
  const A = { 0: "H", 2: "K", 3: "D" };
  const B = { 0: "K", 1: "R" };
  const C = { 0: "H", 1: "A" };
  wonIn(play(224, { A, B, C }), 4);
  let families;
  profile(at(224), 100_000, (all) => {
    families = all;
  });
  assert.deepEqual(
    [
      ...new Set(
        families.map((entry) => entry.find(([id]) => id === "C")[1].join("")),
      ),
    ],
    ["KHA"],
  );
  assert.ok(
    families.some(
      (entry) => entry.find(([id]) => id === "B")[1].join("") === "DKR",
    ),
  );
});

test("the short direct departure starts from the named port and the other handoff is in the barn", () => {
  const l = at(238),
    b = l.boats.find((boat) => boat.id === "B"),
    a = l.boats.find((boat) => boat.id === "A");
  assert.equal(b.start, a.goal);
  assert.equal(l.ports.find((port) => port.id === b.start).name, "Амбар");
  assert.equal(b.from, "A");
  const A = { 0: "S", 3: "R" },
    C = { 1: "R", 3: "H", 6: "A" };
  wonIn(play(238, { A, B: { 6: "D" }, C }), 8);
  assert.equal(play(238, { A, B: { 5: "D" }, C }).problem.code, "phase");
  wonIn(
    play(234, {
      A: { 0: "H", 1: "R", 3: "E", 4: "D" },
      B: { 3: "R", 4: "S", 5: "A" },
      C: { 2: "E" },
    }),
    7,
  );
});
