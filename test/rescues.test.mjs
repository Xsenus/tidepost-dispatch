import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { normalize, simulate } from "../src/core.ts";
import { expeditions } from "../src/expeditions.ts";
import { levels, study } from "../src/levels.ts";
import { rescues } from "../src/rescues.ts";
import { lessons } from "../src/training.ts";

test("three SOS series with increasing fleet size use 24 distinct contracts outside the guided routes", () => {
  const used = new Set([...lessons, ...expeditions.flatMap(e => e.stops)].map(s => s.index));
  assert.equal(rescues.length, 24);
  assert.equal(new Set(rescues.map(r => r.message)).size, 24);
  const errors = new Set();
  for (let i = 0; i < 3; i++) {
    let tier = 0;
    for (const rescue of rescues.slice(8 * i, 8 * i + 8)) {
      assert.deepEqual(Object.keys(rescue).sort(), ["index", "message", "plan"]);
      const { index, message, plan } = rescue;
      assert.ok(Number.isInteger(index) && levels[index] && !used.has(index));
      used.add(index);
      const level = levels[index];
      assert.equal(Number(level.id.slice(3)), index + 1);
      assert.ok(message.trim() && message.length <= 100, level.id);
      assert.equal(level.boats.length, i + 1, level.id);
      const next = study.get(level.id).tier;
      assert.ok(next >= tier, level.id);
      tier = next;
      assert.deepEqual(normalize(level, plan), plan, level.id);
      const initial = simulate(level, plan);
      assert.equal(initial.status, "blocked", level.id);
      errors.add(initial.problem.code);
    }
  }
  assert.deepEqual([...errors].sort(), ["collision", "finished", "late", "moving", "phase", "route", "transfer"]);
});

test("only one single-cell replacement wins, including waits and every slot past the fault", t => {
  const script = fileURLToPath(new URL("../qa/rescue-plans.mjs", import.meta.url));
  const answers = JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", script]));
  assert.equal(answers.length, rescues.length);
  const counts = [];
  for (let i = 0; i < 3; i++) {
    const stats = { edits: 0, add: 0, clear: 0, replace: 0, earlier: 0, ticks: 0 };
    for (let j = i * 8; j < i * 8 + 8; j++) {
      const { index, plan } = rescues[j];
      const level = levels[index];
      const fault = simulate(level, plan).problem;
      const answer = answers[j];
      const winners = [];
      // Replay the QA result and every competing edit against a fresh copy.
      for (const [boat, row] of Object.entries(plan)) {
        for (const [tick, original] of row.entries()) {
          for (const destination of [...level.ports.map(p => p.id), ""]) {
            if (original === destination) continue;
            const candidate = structuredClone(plan);
            candidate[boat][tick] = destination;
            const run = simulate(level, candidate);
            stats.edits++;
            if (run.status === "won")
              winners.push({ index, boat, tick, destination, deliveryTick: run.frames.at(-1).tick });
          }
        }
      }
      assert.deepEqual(winners, [answer], level.id);
      const { boat, tick, destination, deliveryTick } = answer;
      stats[!destination ? "clear" : plan[boat][tick] ? "replace" : "add"]++;
      stats.earlier += Number(tick < fault.tick);
      stats.ticks += deliveryTick;
    }
    counts.push(stats);
    t.diagnostic(JSON.stringify(stats));
  }
  assert.deepEqual(counts, [
    { edits: 150, add: 3, clear: 2, replace: 3, earlier: 5, ticks: 27 },
    { edits: 508, add: 2, clear: 3, replace: 3, earlier: 5, ticks: 37 },
    { edits: 1362, add: 2, clear: 3, replace: 3, earlier: 8, ticks: 61 },
  ]);
});
