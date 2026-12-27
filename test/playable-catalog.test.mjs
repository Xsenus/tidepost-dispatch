import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import { fileURLToPath } from "node:url";
import { levels, study } from "../src/levels.ts";

test("the optimized offline catalog preserves every level and difficulty", async () => {
  const bundle = await build({
    logLevel: "silent",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL("../src/levels.ts", import.meta.url)),
        formats: ["es"],
      },
    },
  });
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  assert.equal(output.length, 1);
  const data = Buffer.from(output[0].code).toString("base64");
  const game = await import("data:text/javascript;base64," + data);
  assert.deepEqual(game.levels, levels);
  for (const { id } of levels) {
    const metadata = game.study.get(id);
    assert.equal(metadata.tier, study.get(id).tier, id);
    if (+id.slice(3) > 5) {
      assert.equal(metadata.family, "", id);
      assert.equal(metadata.objective, "", id);
    }
  }
});
