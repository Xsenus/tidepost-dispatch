import test from "node:test";
import assert from "node:assert/strict";
import { referenceVoyages } from "../qa/reference-voyages.mjs";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";
import { chartLayout } from "../src/chart-storm.ts";
import { poses } from "../src/chart-layout.ts";
import { placeMail } from "../src/chart-mail.ts";
import { lanes, traffic } from "../src/chart-gates.ts";

test("Tide signs and occupants stay independent on every reference voyage", t => {
  const rows = referenceVoyages();
  assert.equal(rows.length, 1104);
  let gates = 0, last = 0, busy = 0, busyClosed = 0;
  for (const [level, plan, storm] of rows) {
    const map = chartLayout(level, storm), s = Math.max(1, map.size);
    const original = map.tracks.map(track => track.buoy.slice());
    let before = [];
    for (const frame of simulate(level, plan).frames) {
      const fleet = poses(level, map, frame, before);
      for (const p of fleet) {
        const start = before.find(q => q.hull.id === p.hull.id);
        if (start) p.reverse = Math.abs(start.x - p.x) > 3 ? p.x < start.x : start.reverse;
      }
      placeMail(level, frame, fleet, map);
      const { routeInk, signs } = lanes(level, map, frame.tick, fleet, []);
      const caption = traffic(level, frame);
      const visible = [];
      for (const [i, lane] of level.lanes.entries()) {
        const at = level.id + "/" + frame.tick + "/" + i;
        const permits = tick => Array.from({ length: lane.length }, (_, j) => (tick + j) % level.period)
          .every(phase => lane.phases.includes(phase));
        const open = permits(frame.tick), always = lane.phases.length === level.period;
        const ship = frame.hulls.find(h => h.lane === i);
        const tide = always ? "always" : open ? "open" : "closed";
        const occupied = ship ? ` data-occupied="${ship.id}"` : "";
        assert.ok(routeInk.includes(`data-lane="${i}" data-tide="${tide}"${occupied} d="${map.tracks[i].path}"`), at);
        if (ship) {
          busy++;
          if (!open) busyClosed++;
          assert.ok(caption.includes(`занят лодкой ${ship.id} до такта ${ship.eta}`), at);
        }
        if (always) {
          assert.ok(!routeInk.includes(`data-gate="${i}"`), at);
          continue;
        }
        const state = !open ? "closed" : permits(frame.tick + 1) ? "open" : "last";
        gates++;
        if (state === "last") last++;
        const point = signs.tracks[i].buoy;
        assert.ok(routeInk.includes(`data-gate="${i}" data-state="${state}" transform="translate(${point})"`), at);
        const [x, y] = point;
        for (const l of map.labels)
          assert.ok(Math.abs(l.x - x) >= l.width / 2 + 8 || Math.abs(l.y - y) >= l.font * .76 + 8, at);
        for (const p of fleet) {
          assert.ok(Math.abs(p.x - x) >= 16 * s + 9 || Math.abs(p.y - 10 * s - y) >= 19 * s + 9, at);
          assert.ok(Math.abs(p.x + p.mail[0] * s - x) >= 9 * s + 9 ||
            Math.abs(p.y + p.mail[1] * s - y) >= 9 * s + 9, at);
        }
        for (const [u, v] of visible) assert.ok(Math.hypot(u - x, v - y) >= 17, at);
        visible.push(point);
      }
      assert.equal((routeInk.match(/<circle r="12" fill="transparent"/g) ?? []).length, visible.length);
      before = fleet;
    }
    assert.deepEqual(map.tracks.map(track => track.buoy), original, level.id);
  }
  assert.ok(last && busyClosed);
  t.diagnostic(`${gates} tide signs, ${last} closing windows, ${busy} occupied, ${busyClosed} occupied and closed`);
});

test("A blocked departure replaces the hourglass without changing the underlying tide", () => {
  const level = levels.find(l => l.id === "TP-0217");
  const frame = simulate(level, empty(level)).frames[0], map = chartLayout(level);
  const fleet = poses(level, map, frame);
  placeMail(level, frame, fleet, map);
  const render = problem => lanes(level, map, frame.tick, fleet, [], problem).routeInk;
  assert.match(render(), /data-gate="0" data-state="last"/);
  const marked = render({ lane: 0, tick: 0, code: "collision", boats: ["A", "B"] });
  assert.match(marked, /data-gate="0" data-state="error"/);
  assert.match(marked, /data-lane="0" data-tide="open"/);
  assert.doesNotMatch(marked, /data-occupied=/);
});
