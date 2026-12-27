import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { forecast, departures } from "../src/planning.ts";

const catalog = JSON.parse(readFileSync(new URL("../qa/catalog.json", import.meta.url))).levels;
test("each real departure in all 1000 replays is selectable from the chart", () => {
  for (const [i,l] of levels.entries()) {
    const { replay, deliveryTick } = catalog[i];
    const run = simulate(l, replay);
    for (const f of run.frames) {
      for (const b of l.boats) {
        const dest = replay[b.id][f.tick];
        if (!dest) continue;
        const options = departures(l, replay, f, b.id);
        assert.ok(options.has(dest), [l.id, f.tick, b.id, dest].join(" "));
        const next = run.frames[options.get(dest)].hulls.find(h => h.id === b.id);
        assert.equal(next.port, dest, l.id);
      }
    }
    assert.equal(forecast(l, replay, deliveryTick, "A").ready, true);
  }
});
test("the map respects a long passage, transfer lag, a busy channel and the tide", () => {
  const ports = (i, t, id, plan) => [...forecast(levels[i], { ...empty(levels[i]), ...plan }, t, id).options.keys()];
  assert.deepEqual(ports(2, 0, "A", {}), ["S"]);
  assert.deepEqual(ports(2, 1, "A", {A:["S","",""]}), []);
  assert.deepEqual(ports(4, 1, "B", {A:["H","",""]}), []);
  assert.ok(ports(4, 2, "B", {A:["H","",""]}).includes("D"));
  assert.ok(!ports(3, 1, "B", {A:["H","C","D",""],B:["H","","",""]}).includes("C"));
  assert.ok(!ports(1, 1, "A", {A:["H","",""]}).includes("D"));
});
