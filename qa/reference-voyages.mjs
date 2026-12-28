import { levels } from "../src/levels.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { replay as stormPlay } from "../qa/storms.mjs";
import { replay as returnPlay } from "../qa/returns.mjs";
import { beacons } from "../src/beacons.ts";
import { plays } from "../qa/beacons.mjs";
import qa from "../qa/catalog.json" with { type: "json" };

// One known winning plan per playable chart, in the same order as the
// in-game collections. Storm charts also need the original closed lane.
export function referenceVoyages() {
  return levels.map((level, i) => [level, qa.levels[i].replay]).concat(
    storms.map(s => [stormLevel(s), stormPlay(s).plan, { original: levels[s.index], lane: s.lane }]),
    returns.map(s => [returnLevel(s), returnPlay(s).plan, undefined, true]),
    beacons.map((l, i) => [l, plays[i]]));
}
