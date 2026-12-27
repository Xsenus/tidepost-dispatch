import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { guide, challenge } from "../src/guide.ts";
import { profile } from "../scripts/campaign-profile.mjs";
import { solve } from "../src/solver.ts";

test("both bays and both waiting points survive a request for advice", () => {
  for (const [level, moves] of [
    [levels[1], ["H", "", ""]],
    [levels[1], ["", "H", ""]],
    [levels[2], ["S", "", ""]],
    [levels[2], ["", "H", ""]],
  ]) {
    const draft = { A: moves };
    const suggestion = guide(level, draft, "A");
    assert.deepEqual(suggestion.target, { boat: "A", tick: 2, destination: "D" });
    assert.match(suggestion.action, /→ Маяк/);
    assert.deepEqual(guide(level, draft, "A"), suggestion);
    assert.deepEqual(solve(level, undefined, draft).plan.A, [...moves.slice(0, 2), "D"]);
  }
});

test("distinguish a blocked second phase from a boat already under way", () => {
  const level = structuredClone(levels[2]);
  const draft = { A: ["S", "D", ""] };
  assert.match(guide(level, draft, "A").reason, /Южная.*такте 2/);
  level.lanes.find(lane => lane.length === 2).phases = [0, 2, 3];
  const advice = guide(level, draft, "A");
  assert.match(advice.reason, /такте 1 .*фаза 1/);
  assert.equal(advice.target.tick, 0);
});

test("resolve simultaneous and in-progress lane conflicts, including opposing traffic", () => {
  const crossing = guide(levels[3], { A: ["H", "C", "D", ""], B: ["H", "C", "E", ""] }, "A");
  assert.match(crossing.focus, /Шлюз.*Отмель/);
  assert.deepEqual(crossing.target, { boat: "B", tick: 1, destination: "" });
  const draft = empty(levels[8]);
  draft.A[0] = "H";
  draft.A[1] = "C";
  draft.B[0] = "C";
  draft.B[2] = "H";
  assert.match(guide(levels[8], draft, "B").reason, /Чайка.*освободит.*такте 3/);
});

test("name the real sender and the first possible handoff tick", () => {
  const early = guide(levels[4], { A: ["H", "", ""], B: ["", "D", ""] }, "A");
  assert.match(early.reason, /Чайка.*такте 1.*с такта 2/);
  assert.deepEqual(early.target, { boat: "B", tick: 1, destination: "" });
  const level = levels.find(l => l.id === "TP-0310");
  const draft = empty(level);
  draft.B[0] = "E";
  assert.match(guide(level, draft, "B").reason, /Стриж/);
});

test("each contract can be completed one hint at a time from blank and conflicting drafts", () => {
  const covered = new Set();
  for (const level of levels) {
    const wrong = empty(level);
    for (const b of level.boats) wrong[b.id].fill(b.goal);
    for (const draft of [empty(level), wrong]) {
      let active = level.boats[0].id;
      for (let step = 0; ; step++) {
        assert.ok(step <= level.boats.length * level.horizon, level.id + " loop");
        const before = JSON.stringify(draft);
        const hint = guide(level, draft, active);
        assert.equal(JSON.stringify(draft), before, level.id);
        for (const text of [hint.focus, hint.reason, hint.action]) {
          assert.ok(text.length);
          assert.doesNotMatch(text, /undefined|NaN|null/);
        }
        const run = simulate(level, draft);
        if (run.status === "won") {
          assert.equal(hint.target, undefined);
          break;
        }
        covered.add(run.problem.code);
        assert.ok(hint.target, level.id);
        const { boat, tick, destination } = hint.target;
        assert.ok(tick >= 0 && tick < level.horizon && tick <= run.problem.tick);
        assert.notEqual(draft[boat][tick], destination);
        const label = destination ? level.ports.find(p => p.id === destination).name : "Постой";
        assert.ok(hint.action.includes(label));
        draft[boat][tick] = destination;
        active = boat;
      }
    }
  }
  assert.deepEqual([...covered].sort(), ["collision", "finished", "late", "moving", "phase", "route", "transfer"]);
});

test("replay goal counts departures across boats, not transit or unused commands after victory", () => {
  const level = { ...levels[0], horizon: 5 };
  const draft = { A: ["H", "D", "A", "A", "A"] };
  const run = simulate(level, draft);
  assert.equal(run.status, "won");
  assert.equal(challenge(level, draft, run.frames.at(-1).tick), "Точный курс! Минимум — 2 перехода.");
  assert.equal(challenge(levels[2], { A: ["S", "", "D"] }, 3), "Точный курс! Минимум — 2 перехода.");
  assert.equal(challenge(levels[4], { A: ["H", "", ""], B: ["", "", "D"] }, 3), "Точный курс! Минимум — 2 перехода.");
});

test("every replay goal agrees with the independent simple-route profiler", () => {
  for (const level of levels) {
    let minimum = Infinity;
    // Any loop could be replaced by waiting at its origin for the same
    // amount of time, freeing the lane. Hence a shortest route is simple.
    const report = profile(level, undefined, families => {
      for (const family of families) {
        const total = family.reduce((n, [, route]) => n + route.length - 1, 0);
        minimum = Math.min(minimum, total);
      }
    });
    for (const { plan, finish, paths } of report.representatives) {
      const count = paths.reduce((n, [, route]) => n + route.length - 1, 0);
      const text = challenge(level, plan, finish);
      const numbers = text.match(/\d+/g)?.map(Number);
      assert.deepEqual(numbers, count === minimum ? [minimum] : [count, minimum], level.id);
      // A compatible partial route must never be redirected to the first
      // reference replay. Removing one order leaves a one-edit completion.
      const boat = level.boats.at(-1).id;
      const draft = { ...plan, [boat]: [...plan[boat]] };
      draft[boat][draft[boat].findLastIndex(Boolean)] = "";
      const { target } = guide(level, draft, boat);
      assert.equal(draft[target.boat][target.tick], "", level.id);
      draft[target.boat][target.tick] = target.destination;
      assert.equal(simulate(level, draft).status, "won", level.id);
    }
  }
});
