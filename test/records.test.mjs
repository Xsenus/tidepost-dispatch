import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { levels } from "../src/levels.ts";
import { logbook, earned, categories, recordKey, crossings } from "../src/records.ts";
import { coach } from "../src/guide.ts";
import { goals } from "../src/goals.ts";
import { empty, simulate } from "../src/core.ts";

const manifest = JSON.parse(readFileSync(new URL("../qa/catalog.json", import.meta.url))).levels;
function memory() {
  const items = new Map();
  return {items, getItem: id => items.get(id) ?? null, setItem: (id,val) => items.set(id,val)};
}

function reach(l, key, draft) {
  let active = l.boats[0].id;
  for (let i = 0; i <= l.horizon * l.boats.length; i++) {
    const advice = coach(l, draft, active, key);
    const { edit } = advice;
    if (!edit) {
      const run = simulate(l, draft);
      assert.equal(run.status, "won", l.id + key);
      const t = run.frames.at(-1).tick;
      assert.equal(key === "fastest" ? t : crossings(draft, t), goals(l)[key], l.id);
      return draft;
    }
    active = edit.boat;
    assert.notEqual(draft[active][edit.tick], edit.destination);
    draft[active][edit.tick] = edit.destination;
  }
  assert.fail("Suggestion loop " + l.id + " " + key);
}

test("medal advice converges from the canonical replay to both goals for every contract", () => {
  const storage = memory(), book = logbook(storage);
  for (const [i,l] of levels.entries()) {
    const draft = structuredClone(manifest[i].replay);
    for (const key of categories) {
      reach(l, key, draft);
      assert.ok(book.submit(l,draft,true).saved, l.id);
    }
    assert.deepEqual(earned(l, book.personal(l)), categories, l.id);
  }
  const fresh = logbook(storage);
  for (const l of levels) assert.deepEqual(earned(l, fresh.personal(l)), categories, l.id);
});

test("two tabs preserve different winning routes for a split goal, even after edits", () => {
  const l = levels[144], storage = memory();
  const a = logbook(storage), b = logbook(storage);
  const fast = reach(l, "fastest", empty(l)), short = reach(l, "fewest", empty(l));
  assert.notDeepEqual(fast, short);
  assert.deepEqual(b.personal(l), {});
  a.submit(l, fast, true);
  b.submit(l, short, true);
  a.invalidate();
  assert.deepEqual(a.personal(l).fastest.plan, fast);
  assert.deepEqual(a.personal(l).fewest.plan, short);
  const before = [...storage.items];
  assert.equal(a.submit(l, empty(l), true), undefined);
  assert.deepEqual([...storage.items], before);
  assert.deepEqual([...storage.items.keys()].sort(), categories.map(k => recordKey(l,k)).sort());
});

test("protect inaccessible, damaged and historic records and support session-only wins", () => {
  const l = levels[0], storage = memory();
  const field = recordKey(l, "fastest");
  const draft = manifest[0].replay;
  for (const bytes of ["?", "x".repeat(6000), JSON.stringify(empty(l)), '{"future":true}']) {
    storage.setItem(field,bytes);
    const book = logbook(storage);
    assert.equal(book.personal(l).fastest,undefined);
    assert.ok(!book.submit(l,draft,true).saved);
    assert.equal(storage.getItem(field),bytes);
    assert.equal(book.personal(l).fastest.fastest,2);
  }
  const throwIO = () => { throw Error("denied"); };
  for (const store of [undefined, {getItem: throwIO, setItem: throwIO}, {getItem: () => null, setItem: throwIO}]) {
    const book = logbook(store);
    assert.equal(book.submit(l,draft,true).saved,false);
    assert.deepEqual(earned(l,book.personal(l)),categories);
  }
  const old = memory();
  const book = logbook(old);
  assert.equal(book.submit(l,draft,false).saved,false);
  assert.equal(old.items.size,0);
  assert.deepEqual(book.personal({...l,version:2}),{});
});

test("an intervening tab write is never replaced with a stale personal best", () => {
  const l = levels[144], storage = memory();
  const fastest = reach(l,"fastest",empty(l));
  const exact = reach(l,"fewest",empty(l));
  let calls = 0;
  const book = logbook({...storage, getItem(id) {
    if (id === recordKey(l,"fastest") && ++calls === 2)
      storage.setItem(id, JSON.stringify(fastest));
    return storage.getItem(id);
  }});
  book.submit(l,exact,true);
  assert.deepEqual(book.personal(l).fastest.plan,fastest);
  assert.deepEqual(logbook(storage).personal(l).fastest.plan,fastest);
});

test("a cross-tab update only invalidates the changed level, a clear invalidates all", () => {
  const store = memory();
  const book = logbook(store);
  const [one, two] = levels;
  const cached = book.personal(two);
  book.personal(one);
  const key = recordKey(one, "fastest");
  store.setItem(key, JSON.stringify(manifest[0].replay));
  book.invalidate(key);
  assert.equal(book.personal(one).fastest.fastest, 2);
  assert.equal(book.personal(two), cached);
  store.items.clear();
  book.invalidate(null);
  assert.deepEqual(book.personal(one), {});
  assert.notEqual(book.personal(two), cached);
});
