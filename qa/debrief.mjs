// Offline regression suite. Neither the catalog nor alternative orders
// from this check enter the game bundle.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { empty, simulate } from "../src/core.ts";
import { boatName, levels } from "../src/levels.ts";
import { debrief } from "../src/debrief.ts";

const catalog = JSON.parse(readFileSync(new URL("./catalog.json", import.meta.url))).levels;
assert.equal(levels.length, 1000);
assert.equal(catalog.length, levels.length);
const stats = {
  contracts: 0, frames: 0, events: 0, kinds: {}, attempts: 0, alternateWins: 0,
  repaired: 0, earlierRepairs: 0, causes: {}, guidedRuns: 0, edits: 0, mostEdits: 0,
};
const lengths = { title: 0, reason: 0, advice: 0, text: 0 };
const record = (counts, key) => { counts[key] = (counts[key] || 0) + 1; };
function checkText(key, text, id) {
  assert.ok(text.trim() && !/undefined|NaN|null/.test(text), id + " " + text);
  lengths[key] = Math.max(lengths[key], text.length);
}

function observe(level, replay, deliveryTick) {
  const run = simulate(level, replay);
  const { id } = level;
  assert.equal(run.status, "won", id);
  const report = debrief(level, replay, run);
  assert.equal(report.issue, undefined, id);
  assert.equal(report.frames.length, deliveryTick + 1, id);
  let count = 0;
  for (const [i, boat] of level.boats.entries()) {
    const commands = replay[boat.id];
    const first = commands.findIndex(Boolean);
    const arrival = run.frames.at(-1).hulls[i].arrived;
    for (let t = 0; t <= deliveryTick; t++) {
      const frame = report.frames[t];
      assert.equal(frame.tick, t, id);
      assert.equal(frame.phase, t % level.period, id);
      assert.equal(frame.events.length, level.boats.length, id);
      const action = frame.events[i];
      const hull = run.frames[t].hulls[i];
      const kind = t === arrival ? "delivery" : t > arrival ? "done"
        : boat.from && t === first ? "transfer" : commands[t] ? "depart"
        : hull.port ? "wait" : "moving";
      assert.equal(action.boat, boat.id, id);
      assert.equal(action.kind, kind, id);
      checkText("text", action.text, id);
      const port = code => level.ports.find(p => p.id === code).name;
      if (hull.port) assert.ok(action.text.includes(port(hull.port)), id);
      if (kind === "transfer") assert.ok(action.text.includes(boatName(boat.from)), id);
      if (kind === "transfer" || kind === "depart") {
        count++;
        const eta = run.frames[t + 1].hulls[i].eta;
        assert.ok(action.text.includes(port(commands[t])) && action.text.endsWith(" " + eta), id);
      }
      if (kind === "moving") assert.ok(action.text.includes(port(hull.dest)), id);
      stats.events++;
      record(stats.kinds, kind);
    }
  }
  stats.frames += report.frames.length;
  assert.ok(report.summary.includes(" · " + count + " "), id);
  stats.contracts++;
}

function fix(level, plan, run) {
  const { id } = level;
  const { frames, issue } = debrief(level, plan, run);
  const p = run.problem;
  const { boat, tick, destination } = issue;
  assert.ok(issue.title.includes("Такт " + p.tick + " "), id);
  for (const k of ["title", "reason", "advice"]) checkText(k, issue[k], id);
  assert.ok(p.boats.every(b => issue.reason.includes(boatName(b))), id + " " + issue.reason);
  assert.ok(level.boats.some(b => b.id === boat), id);
  assert.ok(tick >= 0 && tick < level.horizon && tick <= p.tick, id);
  assert.ok(issue.advice.includes(boatName(boat)) && issue.advice.includes("такт " + tick + "."), id);
  const label = destination === "" ? "пустым" : level.ports.find(p => p.id === destination)?.name;
  assert.ok(label && issue.advice.includes(label), id);
  assert.notEqual(plan[boat][tick], destination, id);
  assert.equal(frames.at(-1).tick, p.tick, id);
  for (const action of frames.at(-1).events) {
    checkText("text", action.text, id);
    assert.ok(!["depart", "transfer"].includes(action.kind), id);
  }
  const row = plan[boat].slice();
  row[tick] = destination;
  return { next: { ...plan, [boat]: row }, tick };
}

const perLevel = [];
for (const [index, level] of levels.entries()) {
  const before = { ...stats };
  const guided = [];
  const { id, replay, deliveryTick } = catalog[index];
  assert.equal(level.id, id);
  for (const row of Object.values(replay)) Object.freeze(row);
  observe(level, Object.freeze(replay), deliveryTick);
  const choices = ["", ...level.ports.map(p => p.id)];
  for (const [boat, row] of Object.entries(replay)) {
    for (const [tick, original] of row.entries()) for (const change of choices) {
      if (original === change) continue;
      const draft = { ...replay, [boat]: Object.freeze(row.with(tick, change)) };
      const run = simulate(level, Object.freeze(draft));
      stats.attempts++;
      if (run.status === "won") {
        // Includes commands after completion which the engine ignores.
        assert.equal(debrief(level, draft, run).issue, undefined, id);
        stats.alternateWins++;
        continue;
      }
      record(stats.causes, run.problem.code);
      const answer = fix(level, draft, run);
      if (answer.tick < run.problem.tick) stats.earlierRepairs++;
      assert.equal(simulate(level, answer.next).status, "won", id + " " + boat + tick + " " + change);
      stats.repaired++;
    }
  }

  // On larger mistakes one piece of advice may be only the first correction.
  const wrong = empty(level);
  for (const b of level.boats) wrong[b.id].fill(b.goal);
  for (let draft of [empty(level), wrong]) {
    let count = 0;
    for (;;) {
      const run = simulate(level, draft);
      if (run.status === "won") break;
      assert.ok(++count <= level.horizon * level.boats.length, id + " repeated advice");
      draft = fix(level, draft, run).next;
    }
    guided.push(count);
    stats.guidedRuns++;
    stats.edits += count;
    stats.mostEdits = Math.max(stats.mostEdits, count);
  }
  const fields = ["frames", "events", "attempts", "alternateWins", "repaired", "earlierRepairs"];
  perLevel.push([id, ...fields.map(k => stats[k] - before[k]), ...guided]);
}
assert.equal(stats.attempts, stats.alternateWins + stats.repaired);
assert.deepEqual(Object.keys(stats.causes).sort(), ["collision", "finished", "late", "moving", "phase", "route", "transfer"]);
assert.ok(lengths.title <= 38 && lengths.reason <= 130 && lengths.advice <= 85 && lengths.text <= 65);
const totals = { ...stats, lengths };
console.log(JSON.stringify(process.argv.includes("--levels") ? { totals, levels: perLevel } : totals, null, 2));
