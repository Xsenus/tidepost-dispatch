import { test } from "node:test";
import assert from "node:assert/strict";
import { coordinates, digits, location } from "../src/packing.ts";
import { build } from "vite";
import { fileURLToPath } from "node:url";
import * as original from "./offline-content.mjs";

test("the optimized offline catalog preserves every level, difficulty and side mission", async () => {
  const bundle = await build({
    logLevel: "silent",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL("./offline-content.mjs", import.meta.url)),
        formats: ["es"],
      },
    },
  });
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  assert.equal(output.length, 1);
  const data = Buffer.from(output[0].code).toString("base64");
  const game = await import("data:text/javascript;base64," + data);
  const { levels, study, ...content } = original;
  assert.deepEqual(game.levels, levels);
  for (const [key, data] of Object.entries(content)) assert.deepEqual(game[key], data, key);
  for (const { id } of levels) {
    const metadata = game.study.get(id);
    assert.equal(metadata.tier, study.get(id).tier, id);
    if (+id.slice(3) > 5) {
      assert.equal(metadata.family, "", id);
      assert.equal(metadata.objective, "", id);
    }
  }
});

test("every coordinate and name has a reversible, separator-free three-digit code", () => {
  assert.equal(new Set(digits).size, 72);
  assert.doesNotMatch(digits, /[~|\n"\\]/);
  for (let i = 0; i < 360000; i++) {
    const x = Math.floor(i / 3600), y = Math.floor(i / 36) % 100, name = i % 36;
    const code = coordinates(x, y, name);
    const point = location(code, 0);
    if (code.length !== 3 || point.x !== x || point.y !== y || point.name !== name)
      assert.fail([x, y, name, code].join(" "));
  }
});
