import assert from "node:assert/strict";
import catalog from "./catalog.json" with { type: "json" };
import { voyages } from "./commission-plans.mjs";
import { replay as stormReplay } from "./storms.mjs";
import { replay as homeReplay } from "./returns.mjs";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { sounding, nextOrder } from "../src/sounding.ts";

const times = [], warm = [];
const reports = {};
const commands = plan => Object.values(plan).flat().filter(Boolean).length;
function report(name, maps, getPlan) {
  const stats = { maps: maps.length, wins: 0, prefixes: 0, positions: 0, courses: 0,
    mutations: 0, repairs: 0, joint: 0, next: 0, finished: 0, guided: 0 };
  reports[name] = stats;
  for (const item of maps) {
    const [level, reference] = getPlan(item);
    const { id, boats, horizon } = level;
    const ids = boats.map(b => b.id);
    const blank = empty(level);
    const start = performance.now();
    const first = sounding(level, blank, 0, ids[0]);
    times.push({ id, name, ms: performance.now() - start, count: first.total });
    const again = performance.now();
    for (let j = 0; j < 20; j++) sounding(level, blank, j % horizon, ids[j % ids.length]);
    warm.push((performance.now() - again) / 20);
    // Independent DFS fills whole boat schedules, reserves lane intervals,
    // and lets the game's simulator reject invalid handoffs and deadlines.
    const wins = Array.from(voyages(level), ({ plan, run }) => ({
      plan, finish: run.frames.at(-1).tick, moves: commands(plan),
    }));
    assert.equal(first.total, wins.length, id);
    assert.ok(first.total > 0, id);
    stats.wins += wins.length;
    const rowAt = (plan, t) => ids.map(boat => plan[boat][t]);
    function verify(got, expected, t) {
      if (got.total !== expected.length || got.repair) throw Error(id + " count at " + t);
      if (expected[0].finish <= t) {
        if (got.finished !== expected[0].finish || got.choices.length) throw Error(id + " finish");
        stats.finished++;
        return;
      }
      const choices = new Map();
      for (const w of expected) {
        const dest = w.plan[active][t];
        let c = choices.get(dest);
        if (!c) choices.set(dest, c = { count: 0, fastest: Infinity, fewest: Infinity });
        c.count++;
        c.fastest = Math.min(c.fastest, w.finish);
        c.fewest = Math.min(c.fewest, w.moves);
      }
      for (const x of got.choices) {
        const c = choices.get(x.destination);
        if (!c || c.count !== x.count || c.fastest !== x.fastest || c.fewest !== x.fewest)
          throw Error([id, active, t, x.destination].join(" "));
        choices.delete(x.destination);
        stats.courses++;
      }
      if (choices.size || got.finished !== undefined) throw Error(id + " missing course");
      stats.positions++;
    }
    let active;
    // Every distinct winning prefix, every active boat, every subset of
    // feasible explicit peers. A free peer also admits non-empty commands.
    function walk(group, t) {
      stats.prefixes++;
      const plan = group[0].plan;
      if (group[0].finish === t) {
        for (active of ids) verify(sounding(level, plan, t, active), group, t);
        return;
      }
      const children = new Map();
      for (const w of group) {
        const key = rowAt(w.plan, t).join("/");
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(w);
      }
      for (active of ids) {
        const peers = ids.filter(b => b !== active);
        const saved = peers.map(b => plan[b][t]);
        const contexts = new Map();
        for (const child of children.values()) {
          const orders = peers.map(b => child[0].plan[b][t]);
          const busy = orders.filter(Boolean).length;
          for (let bits = 0; bits < (1 << busy); bits++) {
            let k = 0;
            const fixed = orders.map(x => x && (bits & (1 << k++)) ? x : "");
            const key = fixed.join("/");
            if (!contexts.has(key)) contexts.set(key, { fixed, list: [] });
            contexts.get(key).list.push(...child);
          }
        }
        for (const { fixed, list } of contexts.values()) {
          peers.forEach((b, i) => { plan[b][t] = fixed[i]; });
          verify(sounding(level, plan, t, active), list, t);
        }
        peers.forEach((b, i) => { plan[b][t] = saved[i]; });
      }
      for (const child of children.values()) walk(child, t + 1);
    }
    walk(wins, 0);
    // Start with every viable first choice, including a committed wait.
    for (const b of ids) for (const course of sounding(level, blank, 0, b).choices) {
      const draft = empty(level);
      draft[b][0] = course.destination;
      let tick = 0, boat = b;
      for (let edits = 0; ; edits++) {
        const next = nextOrder(level, draft, tick, boat);
        if (!next) break;
        assert.ok(edits < ids.length * horizon, id);
        assert.ok(sounding(level, draft, next.tick, next.boat).choices.some(
          c => c.destination === next.destination), id);
        draft[next.boat][next.tick] = next.destination;
        ({ tick, boat } = next);
      }
      assert.equal(simulate(level, draft).status, "won", id);
      stats.guided++;
    }

    function checkRepair(got, group, plan, tick, partial) {
      const fix = got.repair;
      assert.ok(fix && fix.tick === tick && !got.total && !got.choices.length, id);
      const edits = [fix, ...fix.also];
      const fixed = new Map();
      for (const b of ids)
        if (plan[b][tick] && (!partial || b !== active)) fixed.set(b, plan[b][tick]);
      for (const e of edits) {
        assert.notEqual(plan[e.boat][tick], e.destination, id);
        fixed.set(e.boat, e.destination);
      }
      const matches = group.filter(w => Array.from(fixed).every(([b, d]) => w.plan[b][tick] === d));
      assert.ok(matches.length && matches.length === fix.count, id);
      if (edits.length > 1) stats.joint++;
      stats.repairs++;
    }

    // A row of simultaneous invalid orders cannot be repaired by a single
    // edit. Also check an all-wait prefix including a missed sender.
    active = ids[0];
    const invalid = empty(level);
    for (const b of boats) invalid[b.id][0] = b.start;
    const broken = sounding(level, invalid, horizon, active);
    checkRepair(broken, wins, invalid, 0, false);
    assert.equal(broken.repair.also.length, ids.length - 1, id);
    const missed = sounding(level, blank, horizon, active);
    const lastStart = Math.max(...wins.map(w => Math.min(...ids.map(b => w.plan[b].findIndex(Boolean)))));
    const slow = wins.filter(w => ids.every(b => w.plan[b].findIndex(Boolean) >= lastStart));
    checkRepair(missed, slow, blank, lastStart, false);

    // Change every cell of one verified solution to every other port or
    // wait. Keep the real suffix to catch accidental future constraints.
    let prefix = wins;
    for (let tick = 0; tick < horizon; tick++) {
      const finished = prefix[0].finish <= tick;
      for (const boat of ids) for (const dest of ["", ...level.ports.map(p => p.id)]) {
        if (reference[boat][tick] === dest) continue;
        stats.mutations++;
        const plan = { ...reference, [boat]: [...reference[boat]] };
        plan[boat][tick] = dest;
        for (active of ids) {
          const expected = finished ? prefix : prefix.filter(w =>
            ids.every(b => b === active || !plan[b][tick] || plan[b][tick] === w.plan[b][tick]));
          const got = sounding(level, plan, tick, active);
          if (expected.length) verify(got, expected, tick);
          else checkRepair(got, prefix, plan, tick, true);
        }
        active = boat;
        const after = finished ? prefix : prefix.filter(w => ids.every(b => plan[b][tick] === w.plan[b][tick]));
        const committed = structuredClone(plan);
        for (const b of ids) if (tick + 1 < horizon) committed[b][tick + 1] = "";
        const got = sounding(level, committed, tick + 1, active);
        if (after.length) verify(got, after, tick + 1);
        else checkRepair(got, prefix, plan, tick, false);

        const next = nextOrder(level, plan, tick, boat);
        const allowed = finished ? [] : prefix.filter(w => ids.every(b =>
          (b !== boat && !plan[b][tick]) || w.plan[b][tick] === plan[b][tick]));
        if (!allowed.length || simulate(level, plan).status === "won") {
          assert.equal(next, undefined, id);
          continue;
        }
        const min = Math.min(...allowed.map(w => w.finish * 100 + w.moves));
        assert.ok(next && allowed.some(w => {
          if (w.finish * 100 + w.moves !== min) return false;
          for (let t = tick; t < w.finish; t++) {
            const edits = ids.filter(b => w.plan[b][t] !== plan[b][t]);
            if (edits.length) return t === next.tick && edits.includes(next.boat) &&
              w.plan[next.boat][t] === next.destination;
          }
          return false;
        }), id);
        stats.next++;
      }
      if (!finished) prefix = prefix.filter(w => ids.every(b => reference[b][tick] === w.plan[b][tick]));
    }
  }
  console.log(JSON.stringify({ name, ...stats }));
}

report("campaign", levels, l => [l, catalog.levels.find(c => c.id === l.id).replay]);
report("storm", storms, s => [stormLevel(s), stormReplay(s).plan]);
report("return", returns, t => [returnLevel(t), homeReplay(t).plan]);
assert.deepEqual(Object.values(reports).map(r => r.wins), [63735, 115, 69]);

times.sort((a, b) => a.ms - b.ms);
warm.sort((a, b) => a - b);
console.log(JSON.stringify({
  coldMs: { median: times[Math.floor(times.length / 2)].ms,
    p95: times[Math.floor(times.length * .95)].ms, max: times.at(-1) },
  warmMs: { median: warm[Math.floor(warm.length / 2)], p95: warm[Math.floor(warm.length * .95)] },
  most: times.reduce((best, row) => row.count > best.count ? row : best),
}));
