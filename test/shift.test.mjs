import test from "node:test";
import assert from "node:assert/strict";
import { levels, chapter } from "../src/levels.ts";
import { simulate, normalize } from "../src/core.ts";
import { shifts, schedule, assignTime, shiftLog } from "../src/shift.ts";
import { rescues } from "../src/rescues.ts";
import { lessons } from "../src/training.ts";

// Search a wider domain than the picker, including ticks past a ship's
// deadline. No solution is read from the campaign catalog.
function search(task) {
  const level = levels[task.index];
  assert.deepEqual(normalize(level, task.plan), task.plan);
  assert.ok(Object.values(task.plan).flat().some(Boolean));
  assert.equal(new Set(task.cards).size, task.cards.length);
  const wins = [];
  let complete = 0, partial = 0, selectable = 0;
  function visit(times, valid) {
    if (times.length === task.cards.length) {
      const plan = schedule(task, times);
      if (!plan) return;
      const all = !times.includes(-1);
      if (all) {
        complete++;
        if (valid) selectable++;
      } else partial++;
      const result = simulate(level, plan);
      if (result.status !== "won") return;
      assert.ok(all && valid);
      assert.ok(times.every(t => t < result.frames.at(-1).tick));
      wins.push(times);
      return;
    }
    const [id, dest] = task.cards[times.length];
    const boat = level.boats.find(b => b.id === id);
    assert.ok(boat && level.ports.some(p => p.id === dest));
    for (let t = -1; t < level.horizon; t++)
      if (!task.plan[id][t]) visit([...times, t], valid && t < boat.due);
  }
  visit([], true);
  assert.equal(wins.length, 1, task.title);
  return { times: wins[0], complete, partial, selectable };
}

test("the two captain's shifts cover all coasts with a unique answer per log", () => {
  assert.equal(shifts.length, 16);
  assert.equal(new Set(shifts.map(t => t.index)).size, shifts.length);
  for (const start of [0, 8]) {
    const coasts = shifts.slice(start, start + 8).map(t => (Number(chapter(levels[t.index].id).number) - 1) % 8);
    assert.equal(new Set(coasts).size, 8);
  }
  const data = new Map();
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const book = shiftLog(storage);
  const before = JSON.stringify(shifts);
  let complete = 0, partial = 0, selectable = 0, cards = 0, ticks = 0;
  for (const [i, task] of shifts.entries()) {
    assert.ok(![...rescues, ...lessons].some(t => task.index === t.index));
    assert.ok(!i || shifts[i - 1].cards.length <= task.cards.length);
    const level = levels[task.index];
    const stats = search(task);
    complete += stats.complete;
    partial += stats.partial;
    selectable += stats.selectable;
    cards += task.cards.length;
    const times = stats.times;
    let start = times.map(() => -1);
    assert.equal(book.record(level, task, start), false);
    for (const [j, t] of times.entries()) {
      assert.equal(book.solved(level, task), false);
      const next = assignTime(task, start, j, t);
      assert.equal(start[j], -1);
      start = next;
    }
    assert.deepEqual(start, times);
    const run = simulate(level, schedule(task, start));
    assert.equal(run.status, "won");
    ticks += run.frames.at(-1).tick;
    assert.equal(book.record(level, task, times), true);
    assert.equal(shiftLog(storage).solved(level, task), true);
    assert.equal(shiftLog(storage).solved({ ...level, version: level.version + 1 }, task), false);
  }
  assert.equal(data.size, 16);
  assert.ok([...data.keys()].every(k => k.startsWith("tidepost.shift.v1.")));
  assert.equal(JSON.stringify(shifts), before);
  assert.deepEqual([complete, partial, selectable, cards, ticks], [12878, 19699, 3608, 56, 85]);
});

test("slips exchange times on one boat only and cannot erase the printed log", () => {
  const first = shifts[0], times = [2, 4];
  const moved = assignTime(first, times, 0, 4);
  assert.deepEqual(moved, [4, 2]);
  assert.deepEqual(times, [2, 4]);
  assert.deepEqual(assignTime(first, [2, -1], 1, 2), [-1, 2]);
  assert.deepEqual(assignTime(first, moved, 1, -1), [4, -1]);
  assert.deepEqual(assignTime(shifts[1], [2, 0], 1, 2), [2, 2]);
  for (const bad of [[2, 2], [0, 2], [100, 2], [4], [4, "2"], [4, null], [4, 1.5]])
    assert.equal(schedule(first, bad), undefined);
  const plan = schedule(first, moved);
  assert.deepEqual(plan.A, ["H", "", "K", "", "D"]);
});

test("invalid and unavailable saves preserve prior data and session wins", () => {
  const task = shifts[0], l = levels[task.index];
  for (const raw of ["null", "{}", "{", "[2,4]", "[4,-1]", "[4,2,2]", "0".repeat(600)]) {
    let writes = 0;
    const log = shiftLog({ getItem: () => raw, setItem: () => writes++ });
    assert.equal(log.solved(l, task), false);
    assert.equal(log.record(l, task, [4, 2]), false);
    assert.equal(writes, 0);
    assert.equal(log.solved(l, task), true);
  }
  const limited = shiftLog({ getItem: () => null, setItem: () => { throw Error("storage full"); } });
  assert.equal(limited.record(l, task, [4, 2]), false);
  assert.ok(limited.solved(l, task));
});
