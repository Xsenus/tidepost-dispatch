import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderGoals } from "../scripts/goals-core.mjs";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { goals } from "../src/goals.ts";
import { solve } from "../src/solver.ts";

test("offline goals match every current revision independently of presentation order", () => {
  const file = readFileSync(new URL("../src/goals-data.ts", import.meta.url), "utf8")
    .replaceAll("\r\n", "\n");
  assert.equal(renderGoals([...levels].reverse()), file,
    "Regenerate with node --experimental-strip-types scripts/goals.mjs --write");
});

test("a revised contract cannot silently use another edition's targets", () => {
  const revised = levels.find(level => level.version !== 1) ?? levels[0];
  for (const version of [revised.version > 1 ? 1 : 2, revised.version + 2]) {
    const changed = { ...revised, version };
    assert.throws(() => goals(changed), /Missing goals/);
    assert.notEqual(renderGoals([changed]), renderGoals([revised]));
  }
  assert.throws(() => goals({ ...levels[0], version: levels[0].version + 1 }), /Missing goals/);
  for (const id of ["TP-0000", "TP-9999", "ZZ-0001", "TP-1"])
    assert.throws(() => goals({ ...levels[0], id }), /Missing goals/);
  assert.throws(() => renderGoals([levels[0], levels[0]]), /duplicate/);
});

test("a fast detour and an economical direct sailing can require separate runs", () => {
  const level = levels.find(l => l.id === "TP-0145");
  assert.deepEqual(goals(level), { fastest: 3, fewest: 1, together: false });
  for (const [moves, finish] of [[["H", "K", "D", "", ""], 3], [["", "", "", "", "D"], 5]]) {
    const run = simulate(level, { A: moves });
    assert.equal(run.status, "won");
    assert.equal(run.frames.at(-1).tick, finish);
  }
  // This joint target is absent from the four fastest example routes.
  assert.deepEqual(goals(levels.find(l => l.id === "TP-0215")),
    { fastest: 9, fewest: 5, together: true });
});

function deadline(level, tick) {
  return { ...level, boats: level.boats.map(b => ({ ...b, due: Math.min(b.due, tick) })) };
}

// The reference solver allows revisits and uses an independent lane reservation
// search. A blank draft assigns unit cost to each departure and zero to waiting.
function optimal(level) {
  const { plan } = solve(level, undefined, empty(level));
  assert.ok(plan, level.id);
  const run = simulate(level, plan);
  assert.equal(run.status, "won", level.id);
  const finish = run.frames.at(-1).tick;
  const count = Object.values(plan).reduce(
    (n, moves) => n + moves.slice(0, finish).filter(Boolean).length, 0,
  );
  return { finish, count };
}

test("the independent solver proves both targets, their compatibility and the earliest tick", t => {
  const totals = new Map();
  const extra = new Map();
  for (const level of levels) {
    const { fastest, fewest, together } = goals(level);
    const cheap = optimal(level);
    assert.equal(cheap.count, fewest, level.id);
    const fast = optimal(deadline(level, fastest));
    assert.equal(fast.finish, fastest, level.id);
    assert.equal(fast.count === fewest, together, level.id);
    const n = level.boats.length;
    if (!totals.has(n)) totals.set(n, { joint: 0, separate: 0 });
    totals.get(n)[together ? "joint" : "separate"]++;
    const gap = fast.count - fewest;
    extra.set(gap, (extra.get(gap) ?? 0) + 1);
    if (fastest > 1) {
      const earlier = deadline(level, fastest - 1);
      assert.equal(solve(earlier, undefined, empty(earlier)).plan, null, level.id);
    }
  }
  for (const [n, { joint, separate }] of totals)
    t.diagnostic(`${n} boats: ${joint} joint, ${separate} separate`);
  for (const [gap, count] of extra)
    t.diagnostic(`${gap} extra departures for earliest delivery: ${count}`);
});
