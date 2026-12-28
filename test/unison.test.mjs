import assert from "node:assert/strict";
import { test } from "node:test";
import { levels } from "../src/levels.ts";
import { simulate, empty } from "../src/core.ts";
import { rescues } from "../src/rescues.ts";
import { commissions } from "../src/commissions.ts";
import { expeditions } from "../src/expeditions.ts";
import { lessons } from "../src/training.ts";
import { bearings, joint, jointHint, pennants, races, watches, unisonPrefix } from "../src/unison.ts";
import { raceProof } from "../qa/unison-plans.mjs";

test("32 distinct, optional races on free contracts with a fleet of two then three", () => {
  const other = new Set([...expeditions.flatMap(e => e.stops), ...rescues, ...commissions, ...lessons].map(t => t.index));
  assert.equal(watches.length, 4);
  assert.ok(watches.every(w => w.numbers.length === 8));
  assert.equal(new Set(races.map(t => t.index)).size, 32);
  for (const { index, group } of races) {
    assert.equal(other.has(index), false);
    assert.ok(bearings[index + 1], String(index));
    const l = levels[index];
    assert.equal(l.boats.length, group === 3 ? 3 : 2);
    assert.equal(l.boats.some(b => b.from), false);
  }
});

test("every pennant admits exactly one simultaneous finish, reachable by incremental hints", () => {
  for (const race of races) {
    const l = levels[race.index], t = raceProof(race);
    const book = pennants();
    assert.equal(book.issue(l, race, t.alternate, false), false);
    assert.equal(book.issue(l, race, t.win, false), true);
    assert.equal(book.issue(l, race, t.win, false), false);
    for (const draft of [empty(l), structuredClone(t.alternate), Object.fromEntries(
      l.boats.map(b => [b.id, Array(l.horizon).fill(b.start)]))]) {
      for (let n = 0; !joint(simulate(l, draft)); n++) {
        assert.ok(n < l.horizon * l.boats.length, l.id);
        const change = jointHint(l, draft, l.boats.at(-1).id);
        assert.ok(change, l.id);
        const { boat, tick, destination } = change;
        assert.equal(t.win[boat][tick], destination);
        assert.notEqual(draft[boat][tick], destination);
        draft[boat][tick] = destination;
      }
    }
  }
});

test("pennants require a winning replay, write independently, and protect incompatible data", () => {
  const race = races[0], l = levels[race.index];
  const { win, alternate } = raceProof(race);
  const key = unisonPrefix + l.id + "." + l.version;
  const slots = new Map();
  const store = { getItem: k => slots.get(k) ?? null, setItem: (k,v) => slots.set(k,v) };
  const book = pennants(store);
  assert.equal(joint(simulate(l, empty(l), 0)), false);
  assert.equal(book.issue(l, race, win, true), true);
  assert.equal(pennants(store).state(l, race), "saved");
  assert.equal(book.issue(l, race, alternate, true), false);
  assert.deepEqual([...slots.keys()], [key]);
  for (const raw of [JSON.stringify(alternate), "{}", "x", "[]", " ".repeat(2049)]) {
    slots.set(key, raw);
    const log = pennants(store);
    assert.equal(log.state(l, race), "missing");
    assert.equal(log.issue(l, race, win, true), true);
    assert.equal(log.state(l, race), "session");
    assert.equal(slots.get(key), raw);
  }
});
