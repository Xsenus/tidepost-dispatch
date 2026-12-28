import { test } from "node:test";
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { canSail } from "../src/planning.ts";
import { windows, describe } from "../src/tide-table.ts";

test("every departure on the tide board covers the full channel and fits the chart", t => {
  let cells = 0, pass = 0, cut = 0;
  for (const level of levels) for (const lane of level.lanes) {
    const row = windows(lane, level.period, level.horizon);
    assert.equal(row.length, level.horizon);
    for (const slot of row) {
      const { tick, eta, closed, beyond } = slot;
      assert.equal(eta, tick + lane.length);
      assert.equal(beyond, eta > level.horizon);
      assert.equal(closed === undefined, canSail(lane, level.period, tick), level.id);
      if (closed !== undefined) {
        assert.ok(closed >= tick && closed < eta);
        assert.equal(lane.phases.includes(closed % level.period), false);
        if (closed > tick) cut++;
      } else if (!beyond) pass++;
      cells++;
    }
  }
  assert.ok(cut > 0);
  t.diagnostic(`${cells} cells, ${pass} feasible, ${cut} interrupted by a tide`);
});

test("the board distinguishes late arrivals from rolling closures", () => {
  const row = windows({length:2,phases:[0,2,3]},4,5);
  assert.match(describe(row,0,4), /такте 1 .*выход на такте 2/);
  assert.match(describe(row,3,4), /прибытия на такте 5/);
  assert.match(describe(row,4,4), /за пределами/);
  assert.match(describe(row,5,4), /завершено/);
});
