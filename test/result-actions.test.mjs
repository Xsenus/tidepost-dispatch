import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewTarget } from "../src/result-actions.ts";

const level = {
  horizon: 6,
  boats: [{ id: "A" }, { id: "B", from: "A" }, { id: "C", from: "B" }],
};
const plan = {
  A: ["H", "", "R", "", "", ""],
  B: ["", "", "", "", "D", ""],
  C: ["", "", "", "", "", ""],
};

test("a handoff error opens the recipient, not the active sender", () => {
  assert.deepEqual(
    reviewTarget(level, plan, { code: "transfer", boats: ["A", "B"], tick: 2 }, "A"),
    { boat: "B", tick: 2, beforeDeadline: false },
  );
  assert.deepEqual(
    reviewTarget(level, plan, { code: "transfer", boats: ["B", "C"], tick: 4 }, "B"),
    { boat: "C", tick: 4, beforeDeadline: false },
  );
});

test("a collision keeps the selected participant if possible and never edits the draft", () => {
  const previous = structuredClone(plan);
  const issue = { code: "collision", boats: ["A", "C"], tick: 3 };
  assert.deepEqual(reviewTarget(level, plan, issue, "C"), {
    boat: "C", tick: 3, beforeDeadline: false,
  });
  assert.deepEqual(reviewTarget(level, plan, issue, "B"), {
    boat: "A", tick: 3, beforeDeadline: false,
  });
  assert.deepEqual(plan, previous);
});

test("a late result focuses an editable earlier order or the empty beginning", () => {
  assert.deepEqual(
    reviewTarget(level, plan, { code: "late", boats: ["A"], tick: 6 }, "A"),
    { boat: "A", tick: 2, beforeDeadline: true },
  );
  assert.deepEqual(
    reviewTarget(level, plan, { code: "late", boats: ["C"], tick: 4 }, "C"),
    { boat: "C", tick: 0, beforeDeadline: true },
  );
});
