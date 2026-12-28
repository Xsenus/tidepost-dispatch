import { test } from "node:test";
import assert from "node:assert/strict";
import catalog from "../qa/catalog.json" with { type: "json" };
import { empty } from "../src/core.ts";
import { stormLog, stormKey } from "../src/storm-log.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { replay } from "../qa/storms.mjs";

const storage = () => {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    data,
  };
};
const first = storms[0], level = stormLevel(first);
const win = replay(first).plan;
const blank = empty(level);

test("beacons require winning the detour and survive editing the next draft", () => {
  const store = storage(), book = stormLog(store);
  for (const task of storms) {
    const { id, plan } = replay(task);
    const draft = book.open(task);
    assert.equal(draft.local(), false);
    assert.equal(book.award(task, {}), false);
    assert.equal(book.award(task, catalog.levels.find(row => row.id === id).replay), false);
    assert.equal(draft.save(plan), true);
    assert.equal(book.saved(task), false);
    assert.equal(book.award(task, plan), true);
    assert.equal(draft.save(empty(stormLevel(task))), true);
  }
  assert.equal(store.data.size, 64);
  const reopened = stormLog(store);
  for (const task of storms) {
    assert.equal(reopened.saved(task), true);
    assert.deepEqual(reopened.open(task).plan, empty(stormLevel(task)));
  }
});

test("corrupted or losing proofs cannot light the beacon at load", () => {
  for (const raw of ["", "[", "x".repeat(1025), "null", "{}", JSON.stringify(blank)]) {
    const store = storage();
    store.setItem(stormKey(first, true), raw);
    const book = stormLog(store);
    assert.equal(book.saved(first), false);
    assert.equal(book.award(first, win), false);
    assert.equal(book.saved(first), true);
    assert.equal(book.open(first).local(), true);
    assert.equal(store.getItem(stormKey(first, true)), raw);
  }
});

test("a different tab's draft and unreadable data are never replaced", () => {
  for (const raw of [JSON.stringify(blank), "broken"]) {
    const store = storage(), book = stormLog(store);
    const stale = book.open(first);
    store.setItem(stormKey(first), raw);
    assert.equal(stale.save(win), false);
    assert.equal(stale.local(), true);
    assert.deepEqual(book.open(first).plan, win);
    assert.equal(store.getItem(stormKey(first)), raw);
    const newer = stormLog(store).open(first);
    assert.equal(newer.local(), raw === "broken");
    assert.equal(newer.save({A: []}), false);
    assert.equal(store.getItem(stormKey(first)), raw);
  }
});

test("blocked, full and silently failing storage keep the voyage playable", () => {
  const fail = () => { throw Error("storage unavailable"); };
  for (const store of [undefined, { getItem: fail, setItem: fail },
    { getItem: () => null, setItem: fail }, { getItem: () => null, setItem() {} }]) {
    const book = stormLog(store), draft = book.open(first);
    assert.equal(draft.save(win), false);
    assert.equal(book.award(first, win), false);
    assert.equal(book.saved(first), true);
    assert.equal(draft.local(), true);
    assert.deepEqual(book.open(first).plan, win);
    assert.equal(book.saved(storms[1]), false);
  }
});
