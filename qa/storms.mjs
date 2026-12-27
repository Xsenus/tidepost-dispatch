import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { stormLevel, storms } from "../src/storm.ts";

// Build fixtures offline, preferring solutions without extra round trips.
export function replay(s) {
  const level = stormLevel(s);
  const { plan } = solve(level, undefined, undefined, true);
  assert.ok(plan, level.id);
  const run = simulate(level, plan);
  assert.equal(run.status, "won", level.id);
  return { id: level.id, plan, arrival: run.frames.at(-1).tick };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(storms.map(replay)));
