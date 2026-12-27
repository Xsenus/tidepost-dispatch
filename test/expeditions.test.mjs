import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { expeditions, satisfied } from "../src/expeditions.ts";
import { goals } from "../src/goals.ts";
import { guide, coach } from "../src/guide.ts";
import { levels, study } from "../src/levels.ts";
import { earned, logbook } from "../src/records.ts";
import { lessons } from "../src/training.ts";
import { profile } from "../scripts/campaign-profile.mjs";

test("a stamp and the two distinct medals have separate requirements", () => {
  for (const stamp of [false, true]) {
    for (const medals of [[], ["unknown"], ["fastest"], ["fewest"], ["fastest", "fastest"], ["fewest", "fastest"]]) {
      assert.equal(satisfied("stamp", stamp, medals), stamp);
      assert.equal(satisfied("fastest", stamp, medals), medals.includes("fastest"));
      assert.equal(satisfied("fewest", stamp, medals), medals.includes("fewest"));
      assert.equal(satisfied("both", stamp, medals), medals.includes("fewest") && medals.includes("fastest"));
    }
  }
});

test("ten separate routes progress from introductory levels to two-run challenges", () => {
  const used = new Set(lessons.map(item => item.index));
  assert.equal(expeditions.length, 10);
  assert.equal(new Set(expeditions.map(item => item.name)).size, expeditions.length);
  let lastTier = 0;
  for (const { name, intro, stops } of expeditions) {
    assert.ok(name.length && name.length <= 25 && intro.length && intro.length <= 120);
    assert.equal(stops.length, 5);
    let tier = 0;
    let sum = 0;
    for (const { index, tip } of stops) {
      assert.ok(Number.isInteger(index) && levels[index] && !used.has(index), name);
      used.add(index);
      const id = levels[index].id;
      assert.equal(Number(id.slice(3)), index + 1, name);
      assert.ok(tip.trim() && tip.length <= 110, id);
      const next = study.get(id).tier;
      assert.ok(next >= tier, id);
      tier = next;
      sum += tier;
    }
    assert.ok(sum / stops.length >= lastTier, name);
    lastTier = sum / stops.length;
  }
  assert.ok(expeditions[0].stops.every(s => s.goal === "stamp"));
  assert.ok(expeditions.at(-1).stops.every(s => s.goal === "both"));
});

test("each route exercises its mechanic and each medal distinguishes winning plans", () => {
  for (const [i, expedition] of expeditions.entries()) {
    for (const { index, goal } of expedition.stops) {
      const level = levels[index];
      const { boats, id } = level;
      const { fastest, fewest, together } = goals(level);
      const senders = boats.map(b => b.from).filter(Boolean);
      const lengths = new Set();
      const report = profile(level, undefined, groups => {
        for (const paths of groups)
          lengths.add(paths.reduce((count, [, ports]) => count + ports.length - 1, 0));
      });
      if (goal === "fastest" || goal === "both")
        assert.ok(report.slowestFinish > fastest, id);
      if (goal === "fewest" || goal === "both")
        assert.ok(Math.max(...lengths) > fewest, id);

      assert.equal(boats.length, i < 3 ? 1 : i < 5 ? 2 : 3, id);
      assert.equal(together, i !== 2 && i !== 9, id);
      if (i === 1) {
        assert.ok(report.minTotalIdleBeforeDelivery > 0, id);
        assert.ok(level.lanes.some(lane => lane.length > 1), id);
      }
      if (i === 3 || i === 5) {
        assert.equal(senders.length, 0, id);
        assert.ok(report.collisionRejected > 0, id);
      }
      if (i === 4 || i === 8) assert.equal(senders.length, 1, id);
      if (i === 6 || i === 7) {
        assert.equal(senders.length, 2, id);
        assert.equal(new Set(senders).size, i === 6 ? 2 : 1, id);
      }
      if (senders.length) assert.ok(report.handoffRejected > 0, id);
      if (i === 7 || i === 8) assert.ok(report.collisionRejected > 0, id);
    }
  }
});

// Follow one actual user-facing suggestion at a time. For split goals keep
// the first winning draft as the starting point for the second attempt.
function sail(level, plan, goal) {
  let active = level.boats[0].id;
  for (let i = 0; i <= level.horizon * level.boats.length; i++) {
    const change = goal === "stamp"
      ? guide(level, plan, active).target
      : coach(level, plan, active, goal).edit;
    if (!change) break;
    active = change.boat;
    plan[active][change.tick] = change.destination;
  }
  assert.equal(simulate(level, plan).status, "won", level.id);
}

test("complete every expedition and reopen the log after each delivery", t => {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  let total = 0;
  for (const { name, stops } of expeditions) {
    let ticks = 0, orders = 0, wins = 0;
    for (const { index, goal } of stops) {
      const level = levels[index];
      const plan = empty(level);
      const separate = goal === "both" && !goals(level).together;
      const targets = goal === "both" ? (separate ? ["fastest", "fewest"] : ["fastest"]) : [goal];
      for (const [i, target] of targets.entries()) {
        sail(level, plan, target);
        const result = logbook(storage).submit(level, plan, true);
        assert.ok(result.saved, level.id);
        const medals = earned(level, logbook(storage).personal(level));
        assert.ok(satisfied(target, true, medals), level.id);
        assert.equal(satisfied(goal, true, medals), i === targets.length - 1, level.id);
        wins++;
        ticks += result.entry.fastest;
        orders += result.entry.fewest;
      }
    }
    total += wins;
    t.diagnostic(`${name}: ${wins} wins, ${ticks} ticks, ${orders} departures`);
  }
  assert.equal(total, 56);
});
