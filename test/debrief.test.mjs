import assert from "node:assert/strict";
import { test } from "node:test";
import { empty, simulate } from "../src/core.ts";
import { debrief } from "../src/debrief.ts";
import { levels } from "../src/levels.ts";
import { rescues } from "../src/rescues.ts";

function inspect(l, plan, until) {
  const run = simulate(l, plan, until);
  const before = structuredClone({ plan, run });
  const result = debrief(l, plan, run);
  assert.deepEqual({ plan, run }, before);
  assert.deepEqual(debrief(l, plan, run), result);
  return result;
}

function apply(plan, { boat, tick, destination }) {
  return { ...plan, [boat]: plan[boat].with(tick, destination) };
}

test("a paused stop and a won replay never invent departures from later cells", () => {
  const l = { ...levels[0], horizon: 5 };
  const draft = { A: ["H", "D", "A", "H", "D"] };
  const partial = inspect(l, draft, 1);
  assert.equal(partial.issue, undefined);
  assert.match(partial.summary, /0 из 1 · 1 переход$/);
  assert.deepEqual(partial.frames.map(f => f.events[0].kind), ["depart", "ready"]);
  const result = inspect(l, draft);
  assert.equal(result.issue, undefined);
  assert.match(result.summary, /1 из 1 · 2 перехода/);
  assert.deepEqual(result.frames.map(f => f.events[0].kind), ["depart", "depart", "delivery"]);
  assert.match(result.frames[1].events[0].text, /Береста.*Маяк.*2/);
});

test("a rejected batch counts a simultaneous landing but no new orders or pickups", () => {
  const early = { A: ["H", "", ""], B: ["", "D", ""] };
  const report = inspect(levels[4], early);
  assert.deepEqual(report.frames.at(-1).events.map(e => e.kind), ["delivery", "blocked"]);
  assert.match(report.summary, /1 из 2 · 1 переход$/);
  assert.match(report.issue.reason, /Чайка.*Береста.*1.*Крачка.*2/);
  assert.equal(report.issue.boat, "B");
  assert.equal(report.issue.tick, 1);
  assert.equal(report.issue.destination, "");
  const atomic = inspect(levels[3], { A: ["D", "", "", ""], B: ["H", "", "", ""] });
  assert.match(atomic.summary, /0 из 2 · 0 переходов/);
  assert.deepEqual(atomic.frames[0].events.map(e => e.kind), ["blocked", "ready"]);
  assert.match(atomic.frames[0].events[1].text, /отменён/);
});

test("mail is collected on the first accepted departure even after a wait, once across a loop", () => {
  const level = structuredClone(levels[4]);
  level.horizon = 7;
  level.boats[1].due = 7;
  for (const lane of level.lanes) lane.phases = [0, 1, 2, 3];
  level.boats.reverse();
  const draft = { A: ["H", "", "", "", "", "", ""], B: ["", "", "", "A", "H", "D", ""] };
  const { frames, summary } = inspect(level, draft);
  assert.deepEqual(frames.map(f => f.events[0].kind), [
    "wait", "wait", "wait", "transfer", "depart", "depart", "delivery",
  ]);
  assert.deepEqual(frames.map(f => f.phase), [0, 1, 2, 3, 0, 1, 2]);
  assert.match(frames[2].events[0].text, /готово/);
  assert.match(frames[3].events[0].text, /Чайка.*Береста.*Почта/);
  assert.match(summary, /4 перехода/);
});

test("long passage distinguishes the rejected launch, the closed phase and an extra order at sea", () => {
  const level = structuredClone(levels[2]);
  const draft = { A: ["S", "D", "D"] };
  const underway = inspect(level, draft);
  assert.match(underway.issue.reason, /Почта.*Южная.*2/);
  assert.equal(underway.issue.destination, "");
  assert.equal(underway.frames[1].events[0].kind, "moving");
  assert.equal(simulate(level, apply(draft, underway.issue)).status, "won");
  level.lanes.find(l => l.length === 2).phases = [0, 2, 3];
  const closed = inspect(level, draft);
  assert.match(closed.issue.title, /Такт 0/);
  assert.match(closed.issue.reason, /Почта.*Южная.*такте 1.*фаза 1/);
  assert.equal(closed.frames.length, 1);
  assert.match(closed.summary, /0 переходов/);
});

test("opposing and simultaneous entries name both boats and the relevant interval", () => {
  const together = inspect(levels[3], { A: ["H", "C", "D", ""], B: ["H", "C", "E", ""] });
  assert.match(together.issue.reason, /Чайка.*Крачка.*Шлюз.*Отмель/);
  const draft = empty(levels[8]);
  draft.A[0] = "H";
  draft.A[1] = "C";
  draft.B[0] = "C";
  draft.B[2] = "H";
  const busy = inspect(levels[8], draft);
  assert.match(busy.issue.reason, /Вход.*Выход.*Чайка.*такта 3.*Крачка/);
  assert.deepEqual(busy.frames[2].events.map(e => e.kind), ["moving", "blocked"]);
});

test("after delivery the last command is surplus even while another boat is sailing", () => {
  const draft = { A: ["H", "D", ""], B: ["", "", "D"] };
  const report = inspect(levels[4], draft);
  assert.match(report.issue.reason, /Чайка.*Береста.*такте 1/);
  assert.equal(report.frames[1].events[0].kind, "delivery");
  assert.equal(report.issue.destination, "");
  assert.equal(simulate(levels[4], apply(draft, report.issue)).status, "won");
});

test("deadline advice points at an editable cell and names every late boat", () => {
  const level = structuredClone(levels[3]);
  level.boats[0].due = 4;
  const draft = empty(level);
  const report = inspect(level, draft);
  assert.match(report.issue.reason, /такт 4.*Чайка.*Маяк.*Крачка.*Яр/);
  assert.ok(report.issue.tick < 4);
  assert.ok(report.issue.destination);
  const missing = { A: ["H", ""] };
  const one = inspect(levels[0], missing);
  assert.equal(one.issue.tick, 1);
  assert.equal(one.issue.destination, "D");
  assert.equal(simulate(levels[0], apply(missing, one.issue)).status, "won");
});

test("an unreadable order is reported without attempting to solve malformed data", () => {
  const report = inspect(levels[0], { A: [null, "D"] });
  assert.equal(report.issue.tick, 0);
  assert.equal(report.issue.boat, "A");
  assert.equal(report.issue.destination, undefined);
  assert.match(report.issue.reason, /прочитать приказ/);
});

test("find the single repair in each SOS schedule, even when the visible failure occurs later", () => {
  let earlier = 0;
  for (const { index, plan } of rescues) {
    const level = levels[index];
    const { issue, frames } = inspect(level, plan);
    if (issue.tick < frames.at(-1).tick) earlier++;
    assert.equal(simulate(level, apply(plan, issue)).status, "won", level.id);
  }
  assert.equal(earlier, 18);
});
