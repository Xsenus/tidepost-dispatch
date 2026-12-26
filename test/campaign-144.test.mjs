import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeRoutes,
  warnOnRouteFamilies,
} from "../scripts/campaign-route-warning.mjs";
import { signature } from "../scripts/catalog-core.mjs";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { original114 } from "./fixtures/tp-0114-original.mjs";

const at = (n) =>
  levels.find((l) => l.id === `TP-${String(n).padStart(4, "0")}`);
function play(n, schedules) {
  const level = at(n);
  const plan = empty(level);
  for (const [id, moves] of Object.entries(schedules))
    for (const [t, port] of Object.entries(moves)) plan[id][Number(t)] = port;
  return simulate(level, plan);
}

test("route warning recovers the old TP-0104/TP-0114 resemblance without replacing the hard gate", () => {
  const old = analyzeRoutes(original114),
    control = analyzeRoutes(at(104)),
    fixed = analyzeRoutes(at(114));
  assert.notEqual(signature(original114), signature(at(104)));
  assert.equal(old.profile.routeFamilies, 5);
  assert.equal(control.profile.routeFamilies, 5);
  assert.equal(old.signature, control.signature);
  assert.notEqual(old.signature, fixed.signature);
  const warning = [{ id: "TP-0114", sameAs: ["TP-0104"] }];
  assert.deepEqual(warnOnRouteFamilies([control, old], "TP-0114"), warning);
  const reversed = [old, control];
  assert.deepEqual(warnOnRouteFamilies(reversed, "TP-0114"), warning);
  assert.equal(reversed[0], old);
  assert.deepEqual(warnOnRouteFamilies([control, fixed], "TP-0114"), []);
});

test("winning families canonicalize hull/port IDs and retain actual transfer relationships", () => {
  const source = at(124);
  const mirrored = structuredClone(source);
  const port = (id) => "P" + id;
  const boat = (id) => "X" + id;
  mirrored.ports = mirrored.ports.reverse().map((p) => ({
    ...p,
    id: port(p.id),
    name: "Другой берег",
    xy: [100 - p.xy[0], p.xy[1]],
  }));
  mirrored.lanes = mirrored.lanes
    .reverse()
    .map((l) => ({ ...l, a: port(l.b), b: port(l.a) }));
  mirrored.boats = mirrored.boats.reverse().map((b) => ({
    ...b,
    id: boat(b.id),
    start: port(b.start),
    goal: port(b.goal),
    ...(b.from ? { from: boat(b.from) } : {}),
  }));
  const noHandoff = structuredClone(source);
  noHandoff.boats.forEach((b) => {
    delete b.from;
  });
  assert.equal(
    analyzeRoutes(mirrored).signature,
    analyzeRoutes(source).signature,
  );
  assert.notEqual(
    analyzeRoutes(noHandoff).signature,
    analyzeRoutes(source).signature,
  );
  assert.throws(() => analyzeRoutes(source, 1), /curation budget/);
});

test("two handoffs need the next tick, and a late second leg removes the direct third route", () => {
  const early = { A: { 0: "H" }, B: { 2: "J", 3: "R" }, C: { 5: "D" } };
  const late = { A: early.A, B: { 3: "K", 4: "R" }, C: { 7: "S", 8: "D" } };
  assert.equal(play(128, early).status, "won");
  assert.equal(play(128, late).status, "won");
  assert.equal(
    play(128, { ...early, B: { 1: "J", 3: "R" } }).problem.code,
    "transfer",
  );
  assert.equal(play(128, { ...late, C: early.C }).problem.code, "transfer");
  assert.equal(play(128, { ...late, C: { 7: "D" } }).problem.code, "phase");
});

test("same lane can be serialized or avoided; simultaneous entry in it cannot win", () => {
  assert.equal(
    play(124, { A: { 0: "H" }, B: { 2: "K", 4: "D" }, C: { 2: "S", 3: "E" } })
      .status,
    "won",
  );
  assert.equal(
    play(124, { A: { 0: "H" }, B: { 2: "S", 4: "D" }, C: { 3: "S", 4: "E" } })
      .status,
    "won",
  );
  assert.equal(
    play(124, { A: { 0: "H" }, B: { 2: "S", 4: "D" }, C: { 2: "S", 3: "E" } })
      .problem.code,
    "collision",
  );
});

test("multi-cycle letter chain preserves the next legal handoff after phase wrap", () => {
  const valid = {
    A: { 3: "H" },
    B: { 7: "R", 9: "D" },
    C: { 3: "R", 4: "E" },
  };
  assert.equal(play(138, valid).frames.at(-1).tick, 10);
  assert.equal(play(138, valid).status, "won");
  const sameTick = play(138, { ...valid, B: { 6: "R", 9: "D" } });
  assert.equal(sameTick.problem.code, "transfer");
  assert.equal(sameTick.problem.tick, 6);
});

test("TP-0143 requires two boats to take the same lane in adjacent ticks", () => {
  const A = { 0: "H", 1: "R" };
  const B = { 5: "S", 6: "A" };
  const C = { 4: "S", 5: "D" };
  const won = play(143, { A, B, C });
  assert.equal(won.status, "won");
  assert.equal(won.frames.at(-1).tick, 8);
  assert.equal(
    play(143, { A, B: { 4: "S", 6: "A" }, C }).problem.code,
    "collision",
  );
  assert.equal(analyzeRoutes(at(143)).profile.routeFamilies, 1);
});
