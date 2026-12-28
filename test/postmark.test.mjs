import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { levels } from "../src/levels.ts";
import { commissions } from "../src/commissions.ts";
import { advice, called, collection, stampKey } from "../src/postmark.ts";
import { coasts, stampArt } from "../src/postage.ts";
import { witnesses, voyages } from "../qa/commission-plans.mjs";

test("each commission can be reached one hint at a time from any winning itinerary and a blank chart", t => {
  let steps = 0, waiting = 0, wins = 0;
  for (const c of commissions) {
    const l = levels[c.index];
    const {replay} = witnesses(c);
    const drafts = [empty(l)];
    for (const {plan,run} of voyages(l)) {
      drafts.push(structuredClone(plan));
      const arrived = run.frames[c.tick]?.hulls.find(h => h.id === c.boat);
      if (arrived?.port === c.port && arrived.eta < c.tick) {
        waiting++;
        assert.equal(called(run, c), false, l.id);
      }
    }
    for (const draft of drafts) {
      const seen = new Set();
      for (;;) {
        const key = JSON.stringify(draft);
        assert.ok(!seen.has(key), l.id + " repeated hint");
        seen.add(key);
        const edit = advice(l, draft, c);
        if (!edit) break;
        assert.equal(replay[edit.boat][edit.tick], edit.destination, l.id);
        assert.notEqual(draft[edit.boat][edit.tick], edit.destination);
        draft[edit.boat][edit.tick] = edit.destination;
        steps++;
      }
      const run = simulate(l, draft);
      assert.equal(run.status, "won", l.id);
      assert.ok(called(run, c), l.id);
      wins++;
    }
  }
  assert.ok(waiting > 0);
  t.diagnostic(wins + " charts, " + steps + " hint steps, " + waiting + " early berths");
});

test("stamp proofs survive draft and medal changes, reject early or ordinary trips and stay versioned", () => {
  const slots = new Map();
  const store = { getItem: k => slots.get(k) ?? null, setItem: (k,v) => slots.set(k,v) };
  for (const c of commissions) {
    const l = levels[c.index], {replay,other} = witnesses(c);
    const book = collection(store);
    assert.equal(book.issue(l, c, empty(l), true), false);
    assert.equal(book.issue(l, c, other, true), false);
    assert.equal(book.state(l, c), "missing");
    assert.equal(book.issue(l, c, replay, true), true);
    assert.equal(book.issue(l, c, replay, true), false);
    assert.equal(book.issue(l, c, other, true), false);
    assert.equal(collection(store).state(l, c), "saved");
    assert.equal(collection(store).state({...l,version:l.version+1}, c), "missing");
    assert.deepEqual(JSON.parse(slots.get(stampKey(l))), replay);
  }
  assert.equal(slots.size, commissions.length);
});

test("missing storage, temporary sessions, full quota and unknown stamp data are non-destructive", () => {
  const c = commissions[0], l = levels[c.index], {replay,other} = witnesses(c);
  for (const raw of ["{", "null", JSON.stringify(other), "x".repeat(2050)]) {
    let writes = 0;
    const store = { getItem: () => raw, setItem() { writes++; } };
    const book = collection(store);
    assert.equal(book.issue(l, c, replay, true), true);
    assert.equal(book.state(l, c), "session");
    assert.equal(book.issue(l, c, replay, true), false);
    assert.equal(collection(store).state(l, c), "missing");
    assert.equal(writes, 0);
  }
  for (const store of [undefined, {getItem() {throw Error("denied")}},
    {getItem: () => null, setItem() {throw Error("quota")}}]) {
    const book = collection(store);
    assert.ok(book.issue(l, c, replay, true));
    assert.equal(book.state(l, c), "session");
  }
  let value = null;
  const book = collection({getItem: () => value, setItem: (_,v) => value = v});
  assert.ok(book.issue(l, c, replay, false));
  assert.equal(value, null);
  assert.equal(book.issue(l, c, replay, true), false);
  assert.equal(book.state(l, c), "saved");
});

test("24 different engravings with and without cancellation, independent of the map SVG", () => {
  const designs = new Set();
  for (const [i,c] of commissions.entries()) {
    assert.equal(Math.floor(c.index / 8) % coasts.length, Math.floor(i/3));
    const first = stampArt(i);
    assert.doesNotMatch(first, /undefined|cancellation|\bid=|url\(|"([SLRP])"/);
    assert.match(stampArt(i,true), /class="cancellation"/);
    designs.add(first.replace(/>\d\d<\/text>/g, "></text>"));
  }
  assert.equal(designs.size, 24);
});
