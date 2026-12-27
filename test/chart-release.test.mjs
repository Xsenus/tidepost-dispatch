import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { chart } from "../src/chart.ts";
import { levels } from "../src/levels.ts";
import { simulate } from "../src/core.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { replay as stormPlay } from "../qa/storms.mjs";
import { replay as returnPlay } from "../qa/returns.mjs";
import { beacons } from "../src/beacons.ts";
import { plays } from "../qa/beacons.mjs";
import qa from "../qa/catalog.json" with { type: "json" };

test("the release chart preserves every symbol and label at launch and delivery", async t => {
  const bundle = await build({
    logLevel: "silent",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL("../src/chart.ts", import.meta.url)),
        formats: ["es"],
      },
    },
  });
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  assert.equal(output.length, 1);
  const url = "data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64");
  const game = await import(url);
  const rows = levels.map((level, i) => [level, qa.levels[i].replay]).concat(
    storms.map(s => [stormLevel(s), stormPlay(s).plan, { original: levels[s.index], lane: s.lane }]),
    returns.map(s => [returnLevel(s), returnPlay(s).plan, undefined, true]),
    beacons.map((l, i) => [l, plays[i]]));
  assert.equal(rows.length, 1080);
  const compact = text => text.replace(/>\s+</g, "><");
  let count = 0, saved = 0;
  for (const [level, plan, storm, home] of rows) {
    const run = simulate(level, plan);
    assert.equal(run.status, "won");
    for (const frame of [run.frames[0], run.frames.at(-1)]) {
      const args = [level, frame, undefined, level.boats[0].id, undefined, storm, home];
      const source = chart(...args), release = game.chart(...args);
      const label = level.id + " at " + frame.tick;
      assert.ok(compact(source) === compact(release), label);
      assert.equal(release.split('href="#pier-light"').length - 1, level.ports.length, label);
      assert.equal(release.split('href="#landing-crest"').length - 1, 2 * level.ports.length, label);
      assert.doesNotMatch(release, /NaN|Infinity|undefined/, label);
      saved += source.length - release.length;
      count++;
    }
  }
  assert.ok(saved > 0);
  t.diagnostic(count + " SVG comparisons, " + saved + " fewer whitespace characters");
});
