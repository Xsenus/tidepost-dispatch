import { test } from "node:test";
import assert from "node:assert/strict";
import { coordinates, digits, location, passageCode, passageAt } from "../src/packing.ts";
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
  const { levels, study, chapter, ...content } = original;
  assert.deepEqual(game.levels, levels);
  for (const [key, data] of Object.entries(content)) assert.deepEqual(game[key], data, key);
  for (const { id } of levels) {
    assert.deepEqual(game.chapter(id), chapter(id), id);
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

test("one or two symbols recover every duration and phase mask without consuming the next lane", () => {
  for (let period = 3; period <= 6; period++) {
    let encoded = "";
    const rows = [];
    for (let mask = 1; mask < 1 << period; mask++) for (let length = 1; length <= 3; length++) {
      const word = passageCode(length, mask, period);
      assert.equal(word.length, mask < 23 || mask === (1 << period) - 1 ? 1 : 2);
      encoded += word;
      rows.push({length, mask, next: encoded.length});
    }
    let offset = 0;
    for (const row of rows) {
      const actual = passageAt(encoded, offset, period);
      assert.deepEqual(actual, row);
      offset = actual.next;
    }
    assert.equal(offset, encoded.length);
  }
  for (const [duration, mask] of [[0,1],[4,1],[1,0],[3,64]]) {
    assert.throws(() => passageCode(duration, mask, 6));
  }
});
