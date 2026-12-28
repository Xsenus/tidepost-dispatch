// Feed independent winning plans to the browser. Never insert these into saves.
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { expeditions } from "../src/expeditions.ts";
import { goals } from "../src/goals.ts";
import { levels } from "../src/levels.ts";
import { solve } from "../src/solver.ts";

function route(level, timed) {
  const { fastest, fewest } = goals(level);
  const limit = timed ? {
    ...level,
    boats: level.boats.map(b => ({ ...b, due: Math.min(b.due, fastest) })),
  } : level;
  const { plan } = solve(limit, undefined, empty(level));
  assert.ok(plan, level.id);
  const run = simulate(level, plan);
  assert.equal(run.status, "won", level.id);
  const finish = run.frames.at(-1).tick;
  const count = Object.values(plan).flatMap(row => row.slice(0, finish)).filter(Boolean).length;
  const medals = [];
  if (finish === fastest) medals.push("fastest");
  if (count === fewest) medals.push("fewest");
  return { plan, finish, medals };
}

let split = 0;
function fixture({ index, tip, goal }) {
  const level = levels[index];
  const target = goals(level);
  const runs = [route(level, goal === "fastest" || goal === "both")];
  if (goal === "both" && !target.together) {
    runs.push(route(level, false));
    if (++split % 2 === 0) runs.reverse(); // Exercise both retry buttons.
    assert.ok(runs.every(r => r.medals.length === 1), level.id);
  }
  const medals = new Set(runs.flatMap(r => r.medals));
  if (goal === "both") assert.equal(medals.size, 2, level.id);
  else if (goal !== "stamp") assert.ok(medals.has(goal), level.id);
  return { id: level.id, goal, tip, target, runs };
}

console.log(JSON.stringify(expeditions.map(({ name, stops }) => ({
  name, stops: stops.map(fixture),
}))));
