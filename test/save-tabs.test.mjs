import test from "node:test";
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { empty } from "../src/core.ts";
import { KEY, LEGACY_KEY, loadSave, writeSave as persist } from "../src/save.ts";

const base = levels.slice(0, 5);
const first = "TP-0001";
const second = "TP-0002";
const move = (id, tick, after, boat = "A") => ({kind:"cell", id, boat, tick, after});
const select = (id) => ({kind:"select", id});
const complete = (id) => ({kind:"stamp", id, revision:1, winningPlan:{A:["H","D"]}});
function writeSave(levels, store, action) {
  if (action.kind === "cell") {
    const view = loadSave(levels, store).value.entries[action.id];
    action = { ...action, revision:view?.revision, before:view?.plan[action.boat]?.[action.tick], wasCompleted:view?.completed };
  }
  const saved = persist(levels, store, action);
  return saved.value ?? null;
}
function memory(entries = {}) {
  const map = new Map(Object.entries(entries));
  let writes = 0;
  return {
    get writes() {
      return writes;
    },
    getItem: (key) => map.get(key) ?? null,
    setItem(key, value) {
      writes++;
      map.set(key, value);
    },
  };
}
const stored = (storage) => JSON.parse(storage.getItem(KEY));
const entry = (plan, completed = false, revision = 1) => ({
  revision,
  plan,
  completed,
});

test("stale selection retains a newer stamp and its exact route", () => {
  const live = memory();
  assert.equal(loadSave(base, live).value.entries[first].completed, false);
  writeSave(base, live, move(first, 0, "H"));
  writeSave(base, live, move(first, 1, "D"));
  writeSave(base, live, complete(first));
  const win = entry({ A: ["H", "D"] }, true);
  const saved = writeSave(base, live, select(second));
  assert.equal(saved.selected, second);
  assert.deepEqual(saved.entries[first], win);
  assert.deepEqual(stored(live), {
    version: 2,
    selected: second,
    entries: { [first]: win },
  });
});

test("patches merge different levels and different boats or ticks of the same level", () => {
  const live = memory();
  const other = "TP-0004";
  assert.equal(writeSave(base, live, select(second)).selected, second);
  writeSave(base, live, move(first, 0, "H"));
  writeSave(base, live, move(second, 0, "H"));
  writeSave(base, live, move(first, 1, "D"));
  writeSave(base, live, move(other, 0, "H"));
  const saved = writeSave(base, live, move(other, 1, "C", "B"));
  assert.deepEqual(saved.entries[first], entry({ A: ["H", "D"] }));
  assert.deepEqual(saved.entries[second], entry({ A: ["H", "", ""] }));
  assert.deepEqual(
    saved.entries[other],
    entry({ A: ["H", "", "", ""], B: ["", "C", "", ""] }),
  );
  assert.equal(saved.selected, second);
});

test("stale completion never restores an older plan or changes the last selection", () => {
  const live = memory();
  writeSave(base, live, move(first, 0, "H"));
  writeSave(base, live, move(first, 1, "D"));
  const playing = loadSave(base, live).value.entries[first].plan;
  writeSave(base, live, move(first, 1, ""));
  writeSave(base, live, select(second));
  writeSave(base, live, complete(first));
  assert.deepEqual(playing, { A: ["H", "D"] });
  assert.deepEqual(stored(live).entries[first], entry({ A: ["H", ""] }, true));
  assert.equal(stored(live).selected, second);
});

test("an explicit clear removes only its own cell and empty drafts disappear, not stamps", () => {
  const live = memory();
  writeSave(base, live, move(first, 0, "H"));
  writeSave(base, live, move(first, 1, "D"));
  writeSave(base, live, move(first, 0, "A")); // Explicit replacement of the same cell.
  assert.deepEqual(stored(live).entries[first], entry({ A: ["A", "D"] }));
  writeSave(base, live, move(first, 0, ""));
  assert.deepEqual(stored(live).entries[first], entry({ A: ["", "D"] }));
  writeSave(base, live, move(first, 1, ""));
  assert.equal(stored(live).entries[first], undefined);
  writeSave(base, live, complete(first));
  writeSave(base, live, move(first, 0, "H"));
  writeSave(base, live, move(first, 0, ""));
  assert.deepEqual(stored(live).entries[first], entry(empty(base[0]), true));
});

test("migration preserves recognized V1 progress without changing the legacy bytes", () => {
  const legacy = JSON.stringify({
    version: 1,
    selected: first,
    entries: {
      [first]: { version: 1, plan: { A: ["H", "D"] }, completed: true },
    },
  });
  const live = memory({ [LEGACY_KEY]: legacy });
  writeSave(base, live, select(second));
  assert.equal(live.getItem(LEGACY_KEY), legacy);
  assert.deepEqual(stored(live), {
    version: 2,
    selected: second,
    entries: { [first]: entry({ A: ["H", "D"] }, true) },
  });
});

test("all action types are fail-closed for a different schema, bad bytes or unknown progress", () => {
  const newest = (entries) =>
    JSON.stringify({ version: 2, selected: first, entries });
  for (const raw of [
    "{broken",
    '{"version":3,"selected":"TP-0001","entries":{}}',
    newest({ "TP-9000": entry({ A: ["H", "D"] }) }),
    newest({ [first]: entry({ A: ["H"] }) }),
  ]) {
    const live = memory({ [KEY]: raw });
    for (const action of [select(second), complete(first), move(first, 0, "H")])
      assert.equal(writeSave(base, live, action), null, raw);
    assert.equal(live.getItem(KEY), raw);
    assert.equal(live.writes, 0);
  }
});

test("invalid payloads and inaccessible storage cannot write progress", () => {
  const live = memory();
  for (const action of [
    select("TP-9000"),
    complete("TP-9000"),
    move(first, 0, "H", "C"),
    move(first, 0, "W"),
    move(first, -1, "H"),
    move(first, Infinity, "H"),
    move(first, 2, "H"),
    { kind: "unknown", id: first },
  ])
    assert.equal(writeSave(base, live, action), null);
  assert.equal(live.writes, 0);
  const denied = {
    getItem: live.getItem,
    setItem() {
      throw Error("Storage is read-only");
    },
  };
  assert.equal(writeSave(base, denied, select(second)), null);
  assert.equal(live.getItem(KEY), null);
});
