import test from "node:test";
import assert from "node:assert/strict";
import { plays } from "../qa/beacons.mjs";
import { voyages } from "../qa/commission-plans.mjs";
import { beacons } from "../src/beacons.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { mailOffset, placeMail } from "../src/chart-mail.ts";
import { lanes } from "../src/chart-gates.ts";
import { chart } from "../src/chart.ts";
import { empty, normalize, simulate, validate } from "../src/core.ts";
import { debrief } from "../src/debrief.ts";
import { guide } from "../src/guide.ts";
import { chapter, levels } from "../src/levels.ts";
import { departures } from "../src/planning.ts";
import { solve } from "../src/solver.ts";
import { sounding } from "../src/sounding.ts";

const coasts = ["bay", "fjord", "shower", "moon", "lagoon", "aurora", "volcano", "reef"];
const geography = level => JSON.stringify(level.ports.map(p => p.xy).sort());
const moves = plan => Object.values(plan).flat().filter(Boolean).length;

test("five circuits of all eight coasts with independent, original charts", () => {
  const ids = new Set(levels.map(l => l.id));
  const names = new Set(levels.map(l => l.title));
  const charts = new Set(levels.map(geography));
  assert.equal(beacons.length, 40);
  assert.equal(plays.length, beacons.length);
  for (const [i, level] of beacons.entries()) {
    const { id, title, brief, hint, boats } = level;
    validate(level);
    assert.equal(level.exact, true);
    assert.ok(!ids.has(id) && !names.has(title) && !charts.has(geography(level)), id);
    ids.add(id);
    names.add(title);
    charts.add(geography(level));
    assert.equal((Number(chapter(id).number) - 1) % 8, i % 8);
    assert.ok(title.length <= 24 && brief.trim() && hint.trim() && hint.length <= 90, id);
    assert.equal(level.horizon, Math.max(...boats.map(b => b.due)));
    assert.equal(boats.length, [1, 2, 2, 3, 3, 3, 3, 3, 3, 3][Math.floor(i / 4)]);
    const transfers = i < 8 || i >= 32 ? 0 : [1, 1, 1, 1, 0, 0, 2, 2, 1, 1, 1, 1, 2, 2, 2, 2, 0, 1, 0, 2, 2, 0, 1, 2][i - 8];
    if (i >= 16) assert.equal(new Set(boats.map(b => b.due)).size, i >= 32 ? 1 : 2, id);
    assert.equal(boats.filter(b => b.from).length, transfers);
    assert.deepEqual(normalize(level, plays[i]), plays[i]);
    const run = simulate(level, plays[i]);
    assert.equal(run.status, "won", id);
    assert.deepEqual(run.frames.at(-1).hulls.map(h => h.arrived), boats.map(b => b.due));
    for (const frame of [run.frames[0], run.frames.at(-1)]) {
      const svg = chart(level, frame);
      assert.equal(svg.match(/data-atmosphere="(\w+)"/)?.[1], coasts[i % 8], id);
      assert.doesNotMatch(svg, /NaN|Infinity/, id);
    }
  }
});

function finishWithHints(level, initial) {
  const plan = structuredClone(initial);
  for (let step = 0; ; step++) {
    const { target } = guide(level, plan, "A");
    if (!target) break;
    assert.ok(step < level.horizon * level.boats.length, level.id);
    plan[target.boat][target.tick] = target.destination;
  }
  assert.equal(simulate(level, plan).status, "won", level.id);
}

test("ordinary deadlines admit extra wins on every chart, including relays", t => {
  const counts = [], actions = Array(beacons.length / 4).fill(0);
  let early = 0;
  for (const [i, level] of beacons.entries()) {
    const { id, boats } = level;
    // Enumerate without the new rule, then classify by actual arrival times.
    // No early-exit pruning, solver ordering or authored replay used as an oracle.
    const ordinary = { ...level, exact: false };
    const wins = [];
    let misses = 0;
    for (const { plan, run } of voyages(ordinary)) {
      const onSignal = run.frames.at(-1).hulls.every((h, j) => h.arrived === boats[j].due);
      const exact = simulate(level, plan);
      if (onSignal) {
        assert.equal(exact.status, "won", id);
        if (i >= 24) {
          const log = [];
          for (const { id: boat, start } of boats) {
            let from = start;
            for (const to of plan[boat]) if (to) {
              log.push({ boat, from, to });
              from = to;
            }
          }
          const shared = level.lanes.filter(({ a, b }) =>
            log.some(l => l.from === a && l.to === b &&
              log.some(r => r.boat !== l.boat && r.from === b && r.to === a)));
          if (i < 32) assert.ok(shared.length >= 3, id);
          assert.ok(level.lanes.some(({ a, b, length }) => length > 1 &&
            log.some(({ from, to }) => from === a && to === b || from === b && to === a)), id);
        }
        wins.push(plan);
      } else {
        misses++;
        assert.equal(exact.problem?.code, "early", id);
        const { tick, boats: [boat] } = exact.problem;
        const goal = boats.find(b => b.id === boat).goal;
        assert.equal(plan[boat][tick], goal, id);
        assert.ok(!departures(level, plan, exact.frames.at(-1), boat).has(goal), id);
        assert.ok(debrief(level, plan, exact).issue?.advice, id);
        finishWithHints(level, plan);
      }
    }
    assert.ok(misses > 0, id);
    early += misses;
    counts.push(wins.length);
    const orders = new Set(wins.map(plan => JSON.stringify(plan)));
    assert.ok(orders.has(JSON.stringify(plays[i])), id);
    assert.ok(orders.has(JSON.stringify(solve(level).plan)), id);
    assert.equal(sounding(level, empty(level), 0, "A").total, wins.length, id);
    finishWithHints(level, empty(level));
    const least = Math.min(...wins.map(moves));
    assert.equal(moves(plays[i]), least, id);
    actions[Math.floor(i / 4)] += least + boats.filter(b => b.from).length;
  }
  t.diagnostic(JSON.stringify({ counts, early, actions }));
  assert.deepEqual(counts, [1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 1, 2, 1, 1, 1, 2, 1, 1, 2, 1, 1, 2, 1, 1, 1, 2, 2, 1,
    1, 1, 2, 2, 1, 2, 1, 2]);
  assert.equal(early, 118);
  // Minimum departures plus compulsory handoffs in each quartet.
  assert.deepEqual(actions, [10, 23, 25, 36, 41, 54, 54, 63, 48, 52]);
});

test("triple signals require all three crews to coordinate individually valid orders", t => {
  let collisions = 0;
  for (const [index, level] of beacons.slice(32).entries()) {
    const { id, boats, horizon } = level;
    assert.equal(new Set(boats.map(b => b.goal)).size, [3, 3, 3, 2, 2, 2, 1, 1][index], id);
    const wins = [...voyages(level)];
    assert.ok(wins.length >= 1 && wins.length <= 3, id);
    // Try independently punctual routes with the two other rows left intact.
    // An actual clash demonstrates contention even when a route has no choice.
    const solo = boats.flatMap(boat => [...voyages({ ...level, boats: [boat] })]);
    for (const { plan, run } of wins) {
      assert.ok(run.frames.at(-2).hulls.every(h => h.arrived === null), id);
      assert.ok(run.frames.at(-1).hulls.every(h => h.arrived === horizon), id);
      const involved = new Set();
      for (const alternative of solo) {
        const { problem } = simulate(level, { ...plan, ...alternative.plan });
        if (problem?.code !== "collision") continue;
        collisions++;
        for (const boat of problem.boats) involved.add(boat);
      }
      assert.equal(involved.size, 3, id);
    }
  }
  t.diagnostic(collisions + " conflicting substitutions");
});

// Check the animated view of alternate solutions too. A moored vessel retains
// its orientation, while marks are repositioned when ships change direction.
function checkMovingSigns(level, map, frame, before) {
  const fleet = poses(level, map, frame, before);
  const scale = Math.max(1, map.size);
  for (const pose of fleet) {
    const old = before.find(p => p.hull.id === pose.hull.id);
    if (old) pose.reverse = Math.abs(old.x - pose.x) > 3 ? pose.x < old.x : old.reverse;
  }
  placeMail(level, frame, fleet, map);
  const { signs } = lanes(level, map, frame.tick, fleet, []);
  const marks = signs.tracks.filter((_, i) => level.lanes[i].phases.length < level.period);
  const key = level.id + "/" + frame.tick;
  const letters = [];
  for (const p of fleet) {
    const x = p.x + p.mail[0] * scale, y = p.y + p.mail[1] * scale;
    for (const [u, v] of letters)
      assert.ok(Math.abs(u - x) >= 18 * scale || Math.abs(v - y) >= 18 * scale, key);
    letters.push([x, y]);
    for (const { buoy: [u, v] } of marks) {
      assert.ok(Math.abs(p.x - u) >= 16 * scale + 9 || Math.abs(p.y - 10 * scale - v) >= 19 * scale + 9, key);
      assert.ok(Math.abs(x - u) >= 9 * scale + 9 || Math.abs(y - v) >= 9 * scale + 9, key);
    }
  }
  return fleet;
}

test("all valid voyages keep docks, mail, tide markers and labels legible", t => {
  let frames = 0, positions = 0;
  for (const level of beacons) {
    const map = layout(level), scale = Math.max(1, map.size);
    const clear = (label, x, y, w, h) =>
      Math.abs(x - label.x) >= label.width / 2 + w ||
      Math.abs(y - label.y) >= label.font * .76 + h;
    for (const [i, { buoy, at }] of map.tracks.entries()) {
      const { a, b } = level.lanes[i];
      for (const [j, label] of map.labels.entries()) {
        assert.ok(clear(label, ...buoy, 8, 8), level.id);
        if ([a, b].includes(level.ports[j].id)) continue;
        for (let step = 1; step < 100; step++)
          assert.ok(clear(label, ...at(step / 100), 0, 0), level.id);
      }
    }
    for (const { plan, run } of voyages(level)) {
      let fleet = [], moving = [];
      for (const frame of run.frames) {
        frames++;
        if (level.boats.length === 3 && level.boats.every(b => b.due === level.horizon))
          moving = checkMovingSigns(level, map, frame, moving);
        fleet = poses(level, map, frame, fleet);
        assert.equal(fleet.length, level.boats.length);
        for (const [i, pose] of fleet.entries()) {
          const { x, y, hull } = pose;
          const key = [level.id, frame.tick, hull.id].join(" ");
          positions++;
          const order = plan[hull.id][frame.tick];
          if (order) assert.ok(departures(level, plan, frame, hull.id).has(order), key);
          assert.ok(x >= 17 * scale && x <= 500 - 17 * scale, key);
          assert.ok(y >= 32 * scale && y <= 265 - 11 * scale, key);
          for (const q of fleet.slice(i + 1))
            assert.ok(Math.abs(x - q.x) >= 30 * scale || Math.abs(y - q.y) >= 32 * scale, key);
          if (hull.port) for (const { buoy: [u, v] } of map.tracks)
            assert.ok(Math.abs(x - u) >= 15 * scale + 8 || Math.abs(y - 11 * scale - v) >= 15 * scale + 8, key);
          for (const label of map.labels)
            assert.ok(clear(label, x, y - 11 * scale, 12 * scale, 13 * scale), key);
          for (const reverse of [false, true]) {
            const [dx, dy] = mailOffset({ ...pose, reverse }, map);
            for (const label of map.labels)
              assert.ok(clear(label, x + dx * scale, y + dy * scale, 9 * scale, 9 * scale), key);
          }
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({ frames, positions }));
  assert.deepEqual([frames, positions], [473, 1307]);
});
