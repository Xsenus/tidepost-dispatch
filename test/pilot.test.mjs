import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate, validate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { pilot } from "../src/pilot.ts";

function report(level, tick, boat = "A", rows = {}) {
  const plan = { ...empty(level), ...rows };
  return pilot(level, plan, simulate(level, plan), tick, boat);
}

function passage(level, tick, dest, rows, boat) {
  const route = report(level, tick, boat, rows).routes.find(r => r.destination === dest);
  assert.ok(route, level.id + " → " + dest);
  return route;
}

// The passage X–Y takes three ticks in both directions. Z is a third
// port so that arriving at Y need not mean the end of the delivery.
function channel({ phases = [0, 1, 2, 3], boats, tail = [0, 1, 2, 3] } = {}) {
  const level = {
    id: "TP-1234", version: 1, period: 4, horizon: 8,
    ports: ["X", "Y", "Z"].map((id, i) => ({ id, name: id, xy: [i * 20, 50] })),
    boats: boats ?? [{ id: "A", start: "X", goal: "Z", due: 8 }],
    lanes: [
      { a: "X", b: "Y", length: 3, phases },
      { a: "Y", b: "Z", length: 1, phases: tail },
    ],
  };
  validate(level);
  return level;
}

const orders = s => Array.from(s.padEnd(8, "-"), c => c === "-" ? "" : c);
const times = ({ depart, arrive }) => [depart, arrive];

test("a tide must cover transit, including a phase change across the wrap", () => {
  const level = channel({ phases: [0, 1, 3] });
  const option = passage(level, 0, "Y");
  assert.deepEqual(times(option), [3, 6]);
  assert.match(option.reason, /такте 2.*фаза 2/);
  assert.equal(option.warning, "");
  assert.deepEqual(times(passage(level, 3, "Y")), [3, 6]);
  assert.deepEqual(times(passage(level, 4, "Y")), [null, null]);
  const late = passage(level, 6, "Y");
  assert.deepEqual(times(late), [null, null]);
  assert.match(late.reason, /9.*8/);
});

test("an order can be replaced now, never skipped or replaced later", () => {
  const level = channel({ phases: [0, 1, 3] });
  for (const s of ["Z", "---Y", "-Y", "--Z"]) {
    const option = passage(level, 0, "Y", { A: orders(s) });
    assert.deepEqual(times(option), [null, null]);
    assert.match(option.warning, /приказ/);
  }
  const correction = passage(level, 3, "Y", { A: orders("---Z") });
  assert.deepEqual(times(correction), [3, 6]);
  assert.equal(correction.reason, "");
  const next = passage(level, 0, "Y", { A: orders("------Z") });
  assert.deepEqual(times(next), [3, 6]);
  assert.equal(next.warning, "");
});

test("a queued command in transit blocks the crossing, one on landing may be valid or a warning", () => {
  const level = channel();
  const blocked = passage(level, 0, "Y", { A: orders("--Z") });
  assert.deepEqual(times(blocked), [null, null]);
  assert.match(blocked.reason, /в пути.*2/);
  for (const [s, warned] of [["---Z", false], ["---Y", true], ["----Y", true]]) {
    const route = passage(level, 0, "Y", { A: orders(s) });
    assert.deepEqual(times(route), [0, 3]);
    assert.equal(!!route.warning, warned);
  }
});

test("full-lane occupancy includes a later opposing order and reopens at arrival", () => {
  const level = channel({ boats: [
    { id: "A", start: "X", goal: "Z", due: 8 },
    { id: "B", start: "Y", goal: "X", due: 8 },
  ] });
  for (const delay of [0, 1, 2, 3]) {
    const r = passage(level, 0, "Y", { B: orders("-".repeat(delay) + "X") });
    assert.deepEqual(times(r), delay < 3 ? [delay + 3, delay + 6] : [0, 3]);
    assert.equal(!!r.reason, delay < 3);
    if (delay < 3) assert.match(r.reason, /Крачка/);
  }
  assert.deepEqual(times(passage(level, 2, "Y", { B: orders("X") })), [3, 6]);
  assert.deepEqual(times(passage(level, 3, "Y", { B: orders("X") })), [3, 6]);
});

test("a handoff requires one tick after delivery, regardless of where the sender is in the list", () => {
  const base = levels[4];
  for (const level of [base, { ...base, boats: [...base.boats].reverse() }]) {
    const incoming = { A: ["H", "", ""] };
    const r = passage(level, 0, "D", incoming, "B");
    assert.deepEqual(times(r), [2, 3]);
    assert.match(r.reason, /Чайка/);
    assert.match(passage(level, 1, "D", incoming, "B").reason, /с такта 2/);
    assert.equal(passage(level, 2, "D", incoming, "B").reason, "");
    assert.deepEqual(times(passage(level, 0, "D", {}, "B")), [null, null]);
  }
});

test("do not claim a finished plan is required, flag only a provably impossible remaining deadline", () => {
  const l = channel({ tail: [2] });
  assert.equal(passage(l, 0, "Y").warning, "");
  assert.equal(passage(l, 3, "Y").warning, "");
  const nextCycle = passage(l, 4, "Y");
  assert.deepEqual(times(nextCycle), [4, 7]);
  assert.match(nextCycle.warning, /не успеть/);
  const atDeadline = passage(l, 5, "Y");
  assert.deepEqual(times(atDeadline), [5, 8]);
  assert.match(atDeadline.warning, /не успеть/);
  assert.equal(passage(levels[0], 1, "D", { A: ["H", ""] }).warning, "");
});

test("another error before landing blocks an edit, at or after landing it is a warning", () => {
  const level = channel({ boats: [
    { id: "B", start: "Z", goal: "Y", due: 8 },
    { id: "A", start: "X", goal: "Z", due: 8 },
  ] });
  for (const delay of [0, 2, 3, 5]) {
    const r = passage(level, 0, "Y", { B: orders("-".repeat(delay) + "X") });
    assert.deepEqual(times(r), delay < 3 ? [null, null] : [0, 3]);
    assert.match(delay < 3 ? r.reason : r.warning, /Крачка/);
  }
  assert.equal(passage(level, 0, "Y").warning, "");
});

test("the pilot never fabricates an origin after a stop, completion or during transit", () => {
  const l = channel();
  const cases = [
    [1, "Y", /такте 3/],
    [2, "Y-Z", /в пути/],
    [3, "Z", /исправьте/],
    [4, "Y--Z", /доставлено/],
    [6, "Y--Z", /доставлены/],
    [8, "", /ранний/],
  ];
  for (const [tick, str, expected] of cases) {
    const result = report(l, tick, "A", { A: orders(str) });
    assert.deepEqual(result.routes, []);
    assert.match(result.note, expected);
  }
});
