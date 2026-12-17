import { test } from "node:test";
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { simulate, empty, normalize, validate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { audit, signature } from "../scripts/catalog.mjs";
import { decode, fresh, loadSave } from "../src/save.ts";
const run = (i, rows) =>
  simulate(levels[i], Object.assign(empty(levels[i]), rows));
test("tutorial and exact inclusive delivery", () => {
  const r = run(0, { A: ["H", "D"] });
  assert.equal(r.status, "won");
  assert.equal(r.frames.at(-1).tick, 2);
  assert.equal(run(0, { A: ["", "H"] }).problem.code, "late");
});
test("closed phase, alternate waits at origin or hub", () => {
  assert.equal(run(1, { A: ["H", "D", ""] }).problem.code, "phase");
  for (const p of [
    ["", "H", "D"],
    ["H", "", "D"],
  ])
    assert.equal(run(1, { A: p }).status, "won");
});
test("both bays and duration in transit", () => {
  for (const p of [
    ["", "H", "D"],
    ["S", "", "D"],
  ])
    assert.equal(run(2, { A: p }).status, "won");
  assert.equal(run(2, { A: ["S", "D", ""] }).problem.code, "moving");
});
test("all ticks in a multi-tick crossing must be open", () => {
  const l = structuredClone(levels[2]);
  l.lanes.find((e) => e.length === 2).phases = [0];
  const p = empty(l);
  p.A = ["S", "", "D"];
  assert.equal(simulate(l, p).problem.code, "phase");
});
test("snapshot collision blocks both movers deterministically; adjacent reservations accepted", () => {
  const p = { A: ["H", "C", "D", ""], B: ["H", "C", "E", ""] };
  const r = run(3, p);
  assert.equal(r.problem.code, "collision");
  assert.deepEqual(r.problem.boats, ["A", "B"]);
  assert.ok(r.frames.at(-1).hulls.every((h) => h.port === "H"));
  const other = structuredClone(levels[3]);
  other.boats.reverse();
  assert.deepEqual(simulate(other, p).problem, r.problem);
  assert.equal(run(3, { ...p, B: ["", "H", "C", "E"] }).status, "won");
});
test("opposing directions and overlapping crossing intervals share the physical lane", () => {
  const l = structuredClone(levels[0]);
  l.horizon = 3;
  l.lanes[0].length = 2;
  l.boats = [
    { id: "A", start: "A", goal: "H", due: 3 },
    { id: "B", start: "H", goal: "A", due: 3 },
  ];
  for (const t of [0, 1]) {
    const p = empty(l);
    p.A[0] = "H";
    p.B[t] = "A";
    assert.equal(simulate(l, p).problem.code, "collision");
  }
});
test("handoff needs one extra tick", () => {
  assert.equal(
    run(4, { A: ["H", "", ""], B: ["", "D", ""] }).problem.code,
    "transfer",
  );
  assert.equal(run(4, { A: ["H", "", ""], B: ["", "", "D"] }).status, "won");
});
test("no dependence on wall clock or mutated plan and previous frames", () => {
  const p = empty(levels[0]);
  p.A = ["H", "D"];
  const str = JSON.stringify(p),
    a = simulate(levels[0], p);
  assert.equal(JSON.stringify(p), str);
  assert.equal(a.frames[0].hulls[0].port, "A");
  assert.deepEqual(simulate(levels[0], p), a);
});
test("invalid route, bad plan save, deadline conflict and budget are distinct", () => {
  assert.equal(run(0, { A: ["D", ""] }).problem.code, "route");
  assert.equal(normalize(levels[0], { A: [{}, ""] }), null);
  const l = structuredClone(levels[0]);
  l.boats[0].due = 1;
  assert.equal(solve(l).plan, null);
  assert.throws(() => solve(levels[0], 1), /budget/);
});
test("bad/duplicate lane, impossible dependency cycle, out-of-map port rejected", () => {
  for (const mut of [
    (l) => l.lanes.push({ ...l.lanes[0] }),
    (l) => (l.boats[0].from = "A"),
    (l) => (l.ports[0].xy = [101, 2]),
  ]) {
    const l = structuredClone(levels[0]);
    mut(l);
    assert.throws(() => validate(l));
  }
});
test("canonical content ignores labels, map reflection, ordering, identifier names", () => {
  const l = structuredClone(levels[3]);
  l.title = "";
  l.id = "TP-0100";
  l.ports.forEach((p) => (p.xy[0] = 100 - p.xy[0]));
  l.ports.reverse();
  l.boats.reverse();
  for (const e of l.lanes) [e.a, e.b] = [e.b, e.a];
  l.lanes.reverse();
  l.boats[0].id = "Z";
  assert.equal(signature(l), signature(levels[3]));
  assert.throws(() => audit([levels[3], l]), /equivalent/);
});
test("all replay proofs from distinct independently solved levels", () => {
  const m = audit(levels);
  assert.equal(m.length, 5);
  assert.equal(new Set(m.map((x) => x.signature)).size, 5);
});
test("save rejects future/incompatible schema and read-only fallback preserves original", () => {
  const s = fresh(levels);
  s.selected = levels[1].id;
  s.entries[levels[1].id].plan.A = ["H", "", "D"];
  assert.deepEqual(decode(levels, JSON.stringify(s)), s);
  assert.throws(() => decode(levels, "{"));
  assert.throws(() => decode(levels, JSON.stringify({ ...s, version: 99 })));
  assert.equal(
    loadSave(levels, {
      getItem() {
        throw Error("private");
      },
    }).canWrite,
    false,
  );
  assert.equal(
    loadSave(levels, {
      getItem() {
        return "not-json";
      },
    }).canWrite,
    false,
  );
});
