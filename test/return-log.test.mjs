import { test } from "node:test";
import assert from "node:assert/strict";
import catalog from "../qa/catalog.json" with { type: "json" };
import { replay } from "../qa/returns.mjs";
import { replay as stormReplay } from "../qa/storms.mjs";
import { empty, normalize, simulate } from "../src/core.ts";
import { returnKey, stormKey, stormLog } from "../src/storm-log.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { storms } from "../src/storm.ts";

function storage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    data,
  };
}

test("all 32 return trips keep drafts and verified deliveries separate from the storm series", () => {
  const store = storage(), book = stormLog(store);
  for (const s of storms) {
    const { plan } = stormReplay(s);
    assert.equal(book.open(s).save(plan), true);
    assert.equal(book.award(s, plan), true);
  }
  const watch = new Map(store.data);
  assert.equal(watch.size, 64);
  for (const task of returns) {
    const { id, plan } = replay(task);
    const level = returnLevel(task), blank = empty(level);
    const forward = catalog.levels.find(l => l.id === id).replay;
    const draft = book.open(task);
    assert.deepEqual(draft.plan, blank);
    assert.equal(book.award(task, forward), false, id);
    assert.equal(book.award(task, blank), false, id);
    assert.equal(draft.save(plan), true);
    assert.deepEqual(stormLog(store).open(task).plan, plan);
    assert.equal(stormLog(store).saved(task), false);
    assert.equal(book.award(task, plan), true, id);
    assert.equal(draft.save(blank), true);
    assert.deepEqual(JSON.parse(store.getItem(returnKey(task, true))), plan);
    assert.deepEqual(JSON.parse(store.getItem(returnKey(task))), blank);
  }
  assert.equal(store.data.size, 128);
  for (const [key, value] of watch) assert.equal(store.getItem(key), value);
  const reopened = stormLog(store);
  for (const task of [...storms, ...returns]) assert.equal(reopened.saved(task), true);
});

test("a new tide or deadline has independent drafts and must revalidate any copied proof", () => {
  // Only the earlier deadline changes, so both revisions accept exactly the
  // same input shape. A length check alone cannot reject this obsolete plan.
  const original = returns[8];
  const { plan } = replay(original);
  const tightened = { ...original, due: [3, 1] };
  const retimed = { ...original, shift: 1 };
  const store = storage(), book = stormLog(store);
  assert.equal(book.open(original).save(plan), true);
  assert.equal(book.award(original, plan), true);
  for (const task of [tightened, retimed]) {
    const level = returnLevel(task);
    assert.deepEqual(normalize(level, plan), plan);
    assert.equal(simulate(level, plan).problem?.code, task === tightened ? "late" : "phase");
    for (const award of [false, true])
      assert.notEqual(returnKey(original, award), returnKey(task, award));
    assert.deepEqual(book.open(task).plan, empty(level));
    assert.equal(book.saved(task), false);
    store.setItem(returnKey(task, true), JSON.stringify(plan));
    assert.equal(stormLog(store).saved(task), false);
    assert.equal(book.award(task, plan), false);
  }
  assert.equal(stormLog(store).saved(original), true);
  assert.deepEqual(stormLog(store).open(original).plan, plan);
});

test("foreign and damaged return proofs cannot award a letter or replace another tab's data", () => {
  const task = returns[0], level = returnLevel(task);
  const { plan } = replay(task);
  const blank = empty(level);
  for (const raw of ["{", "null", "x".repeat(1025), JSON.stringify(blank), JSON.stringify(stormReplay(storms[0]).plan)]) {
    const store = storage(), book = stormLog(store);
    const draft = book.open(task);
    store.setItem(returnKey(task), raw);
    store.setItem(returnKey(task, true), raw);
    assert.equal(book.saved(task), false);
    assert.equal(draft.save(plan), false);
    assert.equal(book.award(task, plan), false);
    assert.equal(book.saved(task), true);
    assert.equal(book.open(task).local(), true);
    assert.deepEqual(book.open(task).plan, plan);
    assert.equal(store.getItem(returnKey(task)), raw);
    assert.equal(store.getItem(returnKey(task, true)), raw);
    assert.equal(stormLog(store).saved(task), false);
    assert.equal(store.getItem(stormKey(storms[0], true)), null);
  }
});
