import { test } from "node:test";
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { KEY, createWriter, writeSave } from "../src/save.ts";

const cell = (tick, after, before = "") => ({
  kind: "cell", id: "TP-0001", revision: 1, boat: "A", tick, after, before, wasCompleted: false,
});
test("a warm writer isolates previous plans and detects another tab without events", () => {
  const data = new Map();
  const store = { getItem: key => data.get(key) ?? null, setItem: (k,v) => data.set(k,v) };
  const write = createWriter(levels, store);
  const first = write(cell(0,"H")).value;
  const old = first.entries["TP-0001"];
  first.entries["TP-0001"] = { ...old, completed: true };
  assert.throws(() => { old.plan.A[0] = "D"; }, TypeError);
  const second = write(cell(1,"D")).value;
  assert.deepEqual(old.plan.A, ["H",""]);
  assert.deepEqual(second.entries["TP-0001"].plan.A, ["H","D"]);
  assert.equal(writeSave(levels, store, cell(0,"","H")).status, "saved");
  const changed = data.get(KEY);
  assert.equal(write(cell(0,"D","H")).status, "conflict");
  assert.equal(data.get(KEY),changed);
  data.set(KEY,"newer data");
  assert.equal(write(cell(1,"","D")).status,"protected");
  assert.equal(data.get(KEY),"newer data");
});
test("even a cache hit checks the exact snapshot again before writing", () => {
  let raw = null, reads = 0;
  const write = createWriter(levels, {
    getItem: () => ++reads === 2 && raw ? "external" : raw,
    setItem: (_,v) => { raw = v; },
  });
  assert.equal(write(cell(0,"H")).status, "saved");
  reads = 0;
  assert.equal(write(cell(1,"D")).status, "raced");
  assert.deepEqual(JSON.parse(raw).entries["TP-0001"].plan.A, ["H",""]);
});
