import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { commissions } from "../src/commissions.ts";
import { normalize, simulate } from "../src/core.ts";
import { expeditions } from "../src/expeditions.ts";
import { chapter, levels, study } from "../src/levels.ts";
import { rescues } from "../src/rescues.ts";
import { lessons } from "../src/training.ts";
import { voyages, witnesses } from "../qa/commission-plans.mjs";

const catalog = JSON.parse(readFileSync(new URL("../qa/catalog.json", import.meta.url))).levels;

test("each coast has three increasingly difficult letters on distinct campaign contracts", () => {
  const reserved = new Set([...lessons, ...rescues, ...expeditions.flatMap(e => e.stops)].map(x => x.index));
  assert.equal(commissions.length, 24);
  for (const field of ["title", "message", "tip"])
    assert.equal(new Set(commissions.map(c => c[field])).size, 24);
  let tier = 0;
  for (const [i, { index, boat, port, tick, title, message, tip }] of commissions.entries()) {
    const level = levels[index];
    assert.ok(Number.isInteger(index) && level && !reserved.has(index), title);
    reserved.add(index);
    assert.equal(Number(level.id.slice(3)), index + 1);
    assert.equal((Number(chapter(level.id).number) - 1) % 8, Math.floor(i / 3), title);
    assert.equal(level.boats.length, i % 3 + 1, title);
    assert.equal(boat, "ABC"[i % 3], title);
    const next = study.get(level.id).tier;
    if (i % 3) assert.ok(next > tier, title);
    tier = next;
    const vessel = level.boats.find(b => b.id === boat);
    assert.ok(level.ports.some(p => p.id === port), title);
    assert.ok(port !== vessel.start && port !== vessel.goal, title);
    assert.ok(Number.isInteger(tick) && tick > 0 && tick < vessel.due, title);
    assert.ok(title.trim() && title.length <= 20, title);
    for (const text of [message, tip]) assert.ok(text.trim() && text.length <= 110, title);
  }
});

// A single-tick crossing departs on the preceding frame. A longer one
// already has an ETA on that frame. Waiting at the pier satisfies neither.
function arrives({ boat, tick, port }, { run, plan }) {
  const before = run.frames[tick - 1]?.hulls.find(h => h.id === boat);
  const now = run.frames[tick]?.hulls.find(h => h.id === boat);
  return run.status === "won" && now?.port === port &&
    (plan[boat][tick - 1] === port || (before.dest === port && before.eta === tick));
}

test("only one winning schedule per stamp, including loops and alternative arrival times", t => {
  let schedules = 0, loops = 0, waiting = 0, missingPort = 0, deliveryTicks = 0;
  for (const c of commissions) {
    const { index, boat, port, tick } = c;
    const level = levels[index];
    const sample = witnesses(c);
    const wins = [];
    let nearMiss = false;
    const unique = new Set();
    for (const { plan, run } of voyages(level)) {
      schedules++;
      unique.add(JSON.stringify(plan));
      if (level.boats.some(b => {
        const path = [b.start, ...plan[b.id].filter(Boolean)];
        return new Set(path).size < path.length;
      })) loops++;
      const moored = run.frames[tick]?.hulls.find(h => h.id === boat).port === port;
      if (arrives(c, { run, plan })) wins.push(plan);
      else if (moored) nearMiss = true;
    }
    assert.deepEqual(wins, [sample.replay], level.id);
    assert.ok(unique.size > 1 && unique.has(JSON.stringify(sample.other)), level.id);
    for (const [plan, finish, earns] of [
      [sample.replay, sample.deliveryTick, true],
      [sample.other, sample.otherTick, false],
    ]) {
      assert.deepEqual(normalize(level, plan), plan, level.id);
      const run = simulate(level, plan);
      assert.equal(run.status, "won", level.id);
      assert.equal(run.frames.at(-1).tick, finish, level.id);
      assert.equal(arrives(c, { plan, run }), earns, level.id);
      if (!earns && nearMiss) {
        assert.equal(run.frames[tick].hulls.find(h => h.id === boat).port, port, level.id);
        waiting++;
      }
    }
    const entry = catalog[index];
    assert.equal(entry.id, level.id);
    const run = simulate(level, entry.replay);
    assert.equal(run.status, "won", level.id);
    assert.equal(arrives(c, { plan: entry.replay, run }), false, level.id);
    assert.notDeepEqual(sample.replay[boat].filter(Boolean), entry.replay[boat].filter(Boolean), level.id);
    if (!entry.replay[boat].includes(port)) missingPort++;
    deliveryTicks += sample.deliveryTick;
  }
  const summary = { schedules, loops, waiting, missingPort, deliveryTicks };
  t.diagnostic(JSON.stringify(summary));
  assert.deepEqual(summary, { schedules: 162, loops: 5, waiting: 10, missingPort: 23, deliveryTicks: 131 });
});
