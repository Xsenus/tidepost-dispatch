import { test } from "node:test";
import assert from "node:assert/strict";
import { levels, study } from "../src/levels.ts";
import { lessons } from "../src/training.ts";
import { empty, simulate } from "../src/core.ts";
import { profile } from "../scripts/campaign-profile.mjs";

const school = lessons.map(({ index }) => levels[index]);

// Small lesson-specific plays test the rule a student is meant to discover.
// Omitted trailing ticks are waits, just like untouched rows in the planner.
function play(number, orders) {
  const level = school[number - 1];
  const plan = empty(level);
  for (const [boat, moves] of Object.entries(orders))
    plan[boat].splice(0, moves.length, ...moves);
  return simulate(level, plan);
}

test("the school revisits permanent contracts in three groups of four", () => {
  assert.deepEqual(school.map(l => l.id), [
    "TP-0001", "TP-0002", "TP-0745", "TP-0145",
    "TP-0031", "TP-0004", "TP-0009", "TP-0709",
    "TP-0499", "TP-0595", "TP-0988", "TP-1000",
  ]);
  assert.equal(new Set(lessons.map(item => item.title)).size, lessons.length);
  lessons.forEach(({ title, advice }, i) => {
    assert.equal(school[i].boats.length, Math.floor(i / 4) + 1);
    assert.ok(title.trim() && title.length <= 24);
    assert.ok(advice.trim() && advice.length <= 120);
    assert.doesNotMatch(advice, /[0-9→]/);
  });
});

test("1–4: inclusive deadline, waiting, crossing phase zero and trading time for fewer departures", () => {
  const [first, tide, wrap, bypass] = school;
  assert.ok(first.lanes.every(e => e.length === 1 && e.phases.length === first.period));
  const onTime = play(1, { A: ["H", "D"] });
  assert.equal(onTime.status, "won");
  assert.equal(onTime.frames.at(-1).tick, first.boats[0].due);
  assert.equal(play(1, { A: ["D"] }).problem.code, "route");
  assert.equal(play(1, { A: ["", "H"] }).problem.code, "late");

  assert.equal(profile(tide).minTotalIdleBeforeDelivery, 1);
  assert.equal(play(2, { A: ["H", "D"] }).problem.code, "phase");
  for (const A of [["", "H", "D"], ["H", "", "D"]])
    assert.equal(play(2, { A }).status, "won");

  assert.ok(wrap.lanes[0].phases.includes(0));
  assert.equal(play(3, { A: ["D"] }).problem.code, "phase");
  const atBoundary = play(3, { A: ["", "", "D"] });
  assert.equal(atBoundary.status, "won");
  assert.equal(atBoundary.frames[wrap.period].hulls[0].dest, "D");
  assert.equal(play(3, { A: ["", "", "D", "A"] }).problem.code, "moving");

  const routes = profile(bypass).representatives;
  assert.equal(routes.length, 3);
  const direct = routes.find(r => r.paths[0][1].length === 2);
  assert.ok(routes[0].finish < direct.finish);
});

test("5–8: a shared port, a shared lane, opposing traffic and the handoff delay", () => {
  const sharedPort = play(5, { A: ["H", "", "D"], B: ["H", "", "E"] });
  assert.equal(sharedPort.status, "won");
  assert.ok(sharedPort.frames[2].hulls.every(h => h.port === "H"));

  assert.notEqual(school[5].boats[0].due, school[5].boats[1].due);
  const first = ["H", "C", "D"];
  assert.equal(play(6, { A: first, B: ["H", "C", "E"] }).problem.code, "collision");
  assert.equal(play(6, { A: first, B: ["H", "", "C", "E"] }).status, "won");
  assert.equal(play(6, { A: [...first, "C"], B: ["H", "", "C", "E"] }).problem.code, "finished");

  const outward = ["H", "C", "", "D"];
  const overlap = play(7, { A: outward, B: ["C", "", "H"] });
  assert.equal(overlap.problem.code, "collision");
  assert.equal(overlap.frames.at(-1).hulls[0].eta, overlap.problem.tick + 1);
  assert.equal(play(7, { A: outward, B: ["C", "", "", "H", "", "A"] }).status, "won");

  assert.equal(play(8, { A: ["H"], B: ["", "", "A"] }).problem.code, "transfer");
  assert.equal(play(8, { A: ["H"], B: ["", "", "", "A"] }).status, "won");
});

test("9–12: chained and split deliveries, a free agent and a final choice of routes", () => {
  const [relay, split, independent, final] = school.slice(8);
  const last = relay.boats[0];
  const middle = relay.boats.find(b => b.id === last.from);
  assert.ok(middle.from && middle.from !== last.id);
  assert.ok(last.due < middle.due && profile(relay).handoffRejected > 0);

  const [a, b] = split.boats.filter(boat => boat.from);
  assert.equal(a.from, b.from);
  assert.equal(a.goal, b.goal);
  assert.notEqual(a.due, b.due);
  const twoLetters = profile(split);
  assert.ok(twoLetters.collisionRejected > 0 && twoLetters.handoffRejected > 0);

  assert.deepEqual(independent.boats.map(b => b.from), [undefined, "A", undefined]);
  const simultaneous = { A: ["H"], B: ["", "", "", "S", "D"], C: ["", "", "K", "", "E"] };
  assert.equal(play(11, simultaneous).status, "won");
  assert.equal(play(11, { ...simultaneous, B: ["", "", "S"] }).problem.code, "transfer");
  assert.equal(play(11, { ...simultaneous, B: ["", "", "", "K"] }).problem.code, "collision");

  const lengths = new Set();
  const exam = profile(final, undefined, families => {
    for (const group of families)
      lengths.add(group.reduce((n, [, ports]) => n + ports.length - 1, 0));
  });
  assert.ok(exam.handoffRejected > 0 && exam.collisionRejected > 0);
  assert.ok(exam.fastestFinish < exam.slowestFinish && lengths.size > 1);
});

// Reproduce docs/training.md from winning schedules validated by the game.
// Keep the range and tier summaries visible without freezing a difficulty curve.
test("campaign balance by position and authored difficulty", t => {
  const rows = levels.map(level => {
    let orders = Infinity;
    const run = profile(level, undefined, families => {
      for (const group of families) {
        const count = group.reduce((sum, [, path]) => sum + path.length - 1, 0);
        orders = Math.min(orders, count);
      }
    });
    assert.ok(orders >= level.boats.length && orders <= run.fastestFinish * level.boats.length);
    return {
      tier: study.get(level.id).tier,
      orders,
      finish: run.fastestFinish,
      unique: run.schedules === 1,
      wait: run.minTotalIdleBeforeDelivery > 0,
      both: run.collisionRejected > 0 && run.handoffRejected > 0,
    };
  });
  function report(name, subset) {
    const median = key => {
      const values = subset.map(row => row[key]).sort((a, b) => a - b);
      const middle = Math.floor(values.length / 2);
      return (values[middle] + values[Math.ceil(values.length / 2) - 1]) / 2;
    };
    const count = key => subset.filter(row => row[key]).length;
    t.diagnostic(`${name}: n=${subset.length}, orders=${median("orders")}, finish=${median("finish")}, unique=${count("unique")}, wait=${count("wait")}, both=${count("both")}`);
  }
  report("All", rows);
  for (let i = 0; i < rows.length; i += 200)
    report(`${i + 1}–${i + 200}`, rows.slice(i, i + 200));
  for (let tier = 1; tier <= 5; tier++)
    report("Tier " + tier, rows.filter(row => row.tier === tier));
});
