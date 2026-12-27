// Offline only. Check every cell in every boat, even beyond the first error.
// The JSON is for browser tests. No solutions are bundled with the game.
import assert from "node:assert/strict";
import { normalize, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { rescues } from "../src/rescues.ts";

function repair({ index, plan }) {
  const level = levels[index];
  const draft = normalize(level, plan);
  assert.ok(draft, level.id + " malformed radio schedule");
  assert.equal(simulate(level, draft).status, "blocked", level.id);
  const options = ["", ...level.ports.map(port => port.id)];
  const winners = [];
  for (const { id: boat } of level.boats) {
    for (let tick = 0; tick < level.horizon; tick++) {
      const before = draft[boat][tick];
      for (const destination of options) {
        if (destination === before) continue;
        draft[boat][tick] = destination;
        const run = simulate(level, draft);
        if (run.status === "won") {
          winners.push({ index, boat, tick, destination, deliveryTick: run.frames.at(-1).tick });
        }
      }
      draft[boat][tick] = before;
    }
  }
  assert.equal(winners.length, 1, level.id + " must admit exactly one edit");
  return winners[0];
}

console.log(JSON.stringify(rescues.map(repair)));
