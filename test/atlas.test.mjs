import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, search } from "../src/atlas.ts";
import { fleetForecast } from "../src/fleet.ts";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";

const all = buildIndex();
const find = (text, tag = "", pending = false) =>
  search(all, text, tag, pending, id => id === "TP-0001");
const records = JSON.parse(readFileSync(new URL("../qa/catalog.json", import.meta.url))).levels;

test("atlas uses permanent numbers, chapter names and ports, even for the first and last chapters", () => {
  assert.equal(all.length, 1000);
  for (const [i, level] of levels.entries()) {
    assert.equal(all[i].id, level.id);
    assert.equal(find(level.id)[0]?.index, i);
    assert.ok(find(level.title).some(item => item.id === level.id), level.title);
  }
  assert.equal(find("№1")[0].id, "TP-0001");
  assert.equal(find(" TP-1000 ")[0].id, "TP-1000");
  assert.equal(find("ПЕРВЫЕ   воды").length, 8);
  assert.equal(find("смотрителю Береста")[0].id, "TP-0001");
  assert.equal(find("ШЛЮЗ   1000")[0].id, "TP-1000");
  assert.deepEqual(find("0000"), []);
  assert.deepEqual(find("1001"), []);
});

test("atlas search composes filters and reads the current stamp state", () => {
  assert.deepEqual(find("TP-0001", "", true), []);
  assert.equal(find("", "", true).length, 999);
  assert.equal(find("", "relay").length, levels.filter(l => l.boats.some(b => b.from)).length);
  for (let i = 1; i <= 3; i++) {
    const hits = find("", String(i));
    assert.equal(hits.length, levels.filter(l => l.boats.length === i).length);
    for (const e of hits) assert.equal(levels[e.index].boats.length, i);
  }
  assert.deepEqual(find("TP-0001", "tier5"), []);
  assert.equal(find("TP-0001", "tier1").length, 1);
});

test("fleet forecasts match every delivery of all 1000 replays without mutating drafts", () => {
  let letters = 0;
  for (const [i, level] of levels.entries()) {
    const draft = structuredClone(records[i].replay);
    const hulls = simulate(level, draft).frames.at(-1).hulls;
    const actual = fleetForecast(level, draft);
    assert.equal(actual.length, hulls.length);
    for (const [j, h] of hulls.entries()) {
      assert.deepEqual(actual[j], {id: h.id, tick: 0, arrival: h.arrived}, level.id);
      letters++;
    }
    const blank = fleetForecast(level, empty(level));
    assert.ok(blank.every(b => b.arrival === null && b.tick >= 0 && b.tick < level.horizon));
    assert.deepEqual(draft, records[i].replay);
  }
  assert.equal(letters, levels.reduce((n, l) => n + l.boats.length, 0));
});

test("the next editable tick respects the tide, multi-tick voyage, transfer delay and collision", () => {
  function cursor(number, id, given) {
    const level = levels[number - 1];
    const plan = Object.assign(empty(level), given);
    return fleetForecast(level, plan).find(f => f.id === id).tick;
  }
  assert.equal(cursor(2, "A", {A:["H", "", ""]}), 2);
  assert.equal(cursor(3, "A", {A:["S", "", ""]}), 2);
  assert.equal(cursor(5, "B", {A:["H", "", ""]}), 2);
  assert.equal(cursor(4, "B", {A:["H","C","",""], B:["H","C","",""]}), 1);
});
