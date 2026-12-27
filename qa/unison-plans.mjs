import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { levels } from "../src/levels.ts";
import { voyages } from "./commission-plans.mjs";
import { joint, races } from "../src/unison.ts";

export function raceProof({ index }) {
  const level = levels[index];
  let alternate, win, ordinary = 0;
  for (const { plan, run } of voyages(level)) {
    const arrivals = new Set(run.frames.at(-1).hulls.map(h => h.arrived));
    assert.equal(joint(run), arrivals.size === 1, level.id);
    if (arrivals.size > 1) {
      alternate ??= plan;
      ordinary++;
    } else {
      assert.equal(win, undefined, "ambiguous joint finish " + level.id);
      win = plan;
    }
  }
  assert.ok(win && alternate, "need both finishes " + level.id);
  return { id: level.id, win, alternate, ordinary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(races.map(raceProof)));
