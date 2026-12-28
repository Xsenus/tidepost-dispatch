import assert from "node:assert/strict";
import test from "node:test";
import { levels } from "../src/levels.ts";
import { simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { original114 } from "./fixtures/tp-0114-original.mjs";
import { KEY, LEGACY_KEY, loadSave, writeSave } from "../src/save.ts";

const catalog = levels.slice(0, 3);
const one = "TP-0001", two = "TP-0002", three = "TP-0003";
function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  let writes = 0;
  return {
    data,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, bytes) => { writes++; data.set(key, bytes); },
    },
    writes: () => writes,
  };
}
const load = (m, ls = catalog) => loadSave(ls, m.storage).value;
const cell = (view, id, tick, after) => ({
  kind: "cell", id, revision: view.entries[id].revision, boat: "A", tick,
  before: view.entries[id].plan.A[tick], after, wasCompleted: view.entries[id].completed,
});
const stamp = (view, id) => ({
  kind: "stamp", id, revision: view.entries[id].revision,
  winningPlan: view.entries[id].plan,
});
const select = (id) => ({ kind: "select", id });
function save(m, action, ls = catalog) {
  const result = writeSave(ls, m.storage, action);
  assert.ok(["saved", "unchanged"].includes(result.status), result.status);
  return result.value;
}
const winOne = (m, fresh) => {
  let a = save(m, cell(fresh, one, 0, "H"));
  a = save(m, cell(a, one, 1, "D"));
  return save(m, stamp(a, one));
};

test("a stale selection writes only selected and never loses another tab's winning draft", () => {
  const m = memory(), a = load(m), b = load(m);
  const won = winOne(m, a);
  assert.equal(b.entries[one].completed, false);
  assert.equal(save(m, select(two)).selected, two);
  assert.deepEqual(load(m).entries[one], won.entries[one]);
  assert.deepEqual(load(m).entries[one].plan.A, ["H", "D"]);
});

test("a stale draft for another contract keeps stamp, selection and other unfinished draft", () => {
  const m = memory(), a = load(m), b = load(m);
  winOne(m, a);
  const d = save(m, cell(load(m), three, 0, "S"));
  save(m, select(three));
  save(m, cell(b, two, 0, "H"));
  const latest = load(m);
  assert.equal(latest.selected, three);
  assert.equal(latest.entries[one].completed, true);
  assert.deepEqual(latest.entries[three], d.entries[three]);
  assert.deepEqual(latest.entries[two].plan.A, ["H", "", ""]);
  save(m, select(two));
  assert.deepEqual(load(m).entries[two].plan.A, ["H", "", ""]);
});

test("different cells merge; the same cell conflicts until explicitly repeated; clearing works", () => {
  const m = memory(), a = load(m), b = load(m);
  save(m, cell(a, two, 0, "H"));
  save(m, cell(b, two, 2, "D"));
  const raw = m.data.get(KEY), writes = m.writes();
  const conflict = writeSave(catalog, m.storage, cell(b, two, 0, "A"));
  assert.equal(conflict.status, "conflict");
  assert.deepEqual(conflict.value.entries[two].plan.A, ["H", "", "D"]);
  assert.equal(m.data.get(KEY), raw);
  assert.equal(m.writes(), writes);
  assert.equal(writeSave(catalog, m.storage, cell(b, two, 0, "H")).status, "unchanged");
  assert.equal(m.writes(), writes);
  const cleared = save(m, cell(conflict.value, two, 0, ""));
  assert.deepEqual(cleared.entries[two].plan.A, ["", "", "D"]);
});

test("new stamp protects its winning draft against a stale edit to another cell", () => {
  const m = memory(), a = load(m), b = load(m);
  let p = save(m, cell(a, two, 0, "H"));
  p = save(m, cell(p, two, 2, "D"));
  save(m, stamp(p, two));
  const raw = m.data.get(KEY), writes = m.writes();
  const conflict = writeSave(catalog, m.storage, cell(b, two, 1, "A"));
  assert.equal(conflict.status, "conflict");
  assert.equal(conflict.value.entries[two].completed, true);
  assert.equal(m.data.get(KEY), raw);
  assert.equal(m.writes(), writes);
  save(m, cell(conflict.value, two, 1, "A")); // now an intentional newer draft
  assert.equal(load(m).entries[two].completed, true);
});

test("an earned stamp never rewrites a newer draft; an invalid playback cannot earn one", () => {
  const m = memory(), a = load(m);
  assert.equal(writeSave(catalog, m.storage, stamp(a, one)).status, "invalid");
  assert.equal(m.writes(), 0);
  let played = save(m, cell(a, one, 0, "H"));
  played = save(m, cell(played, one, 1, "D"));
  const newer = save(m, cell(load(m), one, 1, ""));
  save(m, stamp(played, one));
  assert.deepEqual(load(m).entries[one].plan, newer.entries[one].plan);
  assert.equal(load(m).entries[one].completed, true);
});

test("newer gameplay revisions, unknown meaningful data and malformed data are byte protected", () => {
  const wrap = (entries) => '  '+JSON.stringify({ version: 2, selected: one, entries });
  for (const raw of [
    "{", '{"version":99,"selected":"TP-0001","entries":{}}',
    wrap({ [one]: { revision: catalog[0].version + 1, completed: true, plan: { A: ["H", "D"] } } }),
    wrap({ "TP-9000": { revision: 1, completed: false, plan: { A: ["H", ""] } } }),
    wrap({ [one]: { revision: catalog[0].version, completed: false, plan: { A: ["H", null] } } }),
  ]) {
    const m = memory({ [KEY]: raw });
    for (const action of [select(two), cell(load(m), one, 0, "H")])
      assert.equal(writeSave(catalog, m.storage, action).status, "protected");
    assert.equal(m.writes(), 0);
    assert.equal(m.data.get(KEY), raw);
  }
});

test("catalog rollback and forward writing do not drop old revisions or foreign harmless records", () => {
  const revised = [{ ...catalog[0], version: catalog[0].version + 1 }, ...catalog.slice(1)];
  const old = memory();
  const won = winOne(old, load(old));
  const raw = JSON.parse(old.data.get(KEY));
  const opaque = { revision: 1, completed: false, plan: { A: ["", ""] } };
  raw.entries["TP-9000"] = opaque;
  raw.opaque = { volume: 12 };
  old.data.set(KEY, JSON.stringify(raw));
  const a = load(old, revised);
  assert.equal(a.entries[one].completed, false);
  save(old, select(two), revised);
  assert.deepEqual(load(old).entries[one], won.entries[one]);
  const before = old.data.get(KEY);
  assert.deepEqual(JSON.parse(before).entries[one], raw.entries[one]);
  assert.deepEqual(JSON.parse(before).entries["TP-9000"], opaque);
  assert.deepEqual(JSON.parse(before).opaque, raw.opaque);
  assert.equal(writeSave(revised, old.storage, cell(a, one, 0, "H")).status, "historic");
  assert.equal(old.data.get(KEY), before);
  assert.equal(save(old, cell(load(old, revised), two, 0, "H"), revised).entries[two].plan.A[0], "H");
});

test("valid V1 is migrated on a real change; legacy bytes and stamps remain", () => {
  const old = '{"version":1,"selected":"TP-0001","entries":{"TP-0001":{"version":1,"plan":{"A":["H","D"]},"completed":true}}}';
  const m = memory({ [LEGACY_KEY]: old });
  assert.equal(load(m).entries[one].completed, true);
  save(m, select(two));
  const saved = JSON.parse(m.data.get(KEY));
  assert.equal(saved.selected, two);
  assert.equal(saved.entries[one].completed, true);
  assert.equal(m.data.get(LEGACY_KEY), old);
});

test("last raw snapshot mismatch refuses the write; read denial and write quota report failure", () => {
  const m = memory(), fresh = load(m), newer = memory();
  winOne(newer, load(newer));
  const recent = newer.data.get(KEY);
  let reads = 0;
  const raced = {
    getItem(k) {
      if (k === KEY && ++reads === 2) m.data.set(KEY, recent);
      return m.storage.getItem(k);
    },
    setItem: m.storage.setItem,
  };
  assert.equal(writeSave(catalog, raced, select(two)).status, "raced");
  assert.equal(m.data.get(KEY), recent);
  assert.equal(m.writes(), 0);
  const denied = { getItem() { throw Error("denied"); }, setItem: m.storage.setItem };
  const quota = {
    getItem: m.storage.getItem,
    setItem() { throw Error("quota"); },
  };
  const a = cell(fresh, two, 0, "H");
  assert.equal(writeSave(catalog, denied, a).status, "unavailable");
  assert.equal(writeSave(catalog, quota, a).status, "unavailable");
  assert.equal(m.data.get(KEY), recent);
});

test("real TP-0114 R1 is protected from cells and stamps without blocking another contract", () => {
  const id = "TP-0114", revised = levels.find((l) => l.id === id);
  assert.equal(revised.version, 2);
  const oldPlan = solve(original114).plan, newPlan = solve(revised).plan;
  assert.equal(simulate(original114, oldPlan).status, "won");
  assert.equal(simulate(revised, newPlan).status, "won");
  const previous = { revision: 1, completed: true, plan: oldPlan };
  const raw = JSON.stringify({ version: 2, selected: id, entries: { [id]: previous } });
  const m = memory({ [KEY]: raw }), ls = [catalog[0], revised];
  const view = load(m, ls);
  assert.equal(view.entries[id].completed, false);
  const boat = revised.boats[0].id, first = newPlan[boat].findIndex(Boolean);
  const draft = { kind: "cell", id, revision: revised.version, boat, tick: first, before: "", after: newPlan[boat][first], wasCompleted: false };
  assert.equal(writeSave(ls, m.storage, draft).status, "historic");
  assert.equal(writeSave(ls, m.storage, { ...stamp(view, id), winningPlan: newPlan }).status, "historic");
  assert.equal(m.writes(), 0);
  assert.equal(m.data.get(KEY), raw);
  save(m, select(one), ls);
  let a = save(m, cell(load(m, ls), one, 0, "H"), ls);
  a = save(m, cell(a, one, 1, "D"), ls);
  save(m, stamp(a, one), ls);
  assert.equal(load(m, ls).entries[one].completed, true);
  assert.deepEqual(JSON.parse(m.data.get(KEY)).entries[id], previous);
});
