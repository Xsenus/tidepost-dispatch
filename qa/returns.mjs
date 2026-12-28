import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { returns, returnLevel } from "../src/return-trip.ts";

export function replay(task) {
  const level = returnLevel(task);
  const { plan } = solve(level, undefined, undefined, true);
  assert.ok(plan, level.id);
  const run = simulate(level, plan);
  assert.equal(run.status, "won", level.id);
  return { id: level.id, plan, arrival: run.frames.at(-1).tick };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(returns.map(replay)));
