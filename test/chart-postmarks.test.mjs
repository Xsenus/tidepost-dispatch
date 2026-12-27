import test from "node:test";
import assert from "node:assert/strict";
import manifest from "../qa/catalog.json" with { type: "json" };
import { levels } from "../src/levels.ts";
import { simulate } from "../src/core.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { cargo, marker, mailDescription, mailOffset, mailSymbols, letterFlight, sender, stamping } from "../src/chart-mail.ts";

function separate(level, frame, fleet, map) {
  const s = Math.max(1, map.size), occupied = [];
  for (const pose of fleet) {
    if (cargo(level, frame, pose.hull) === "waiting") continue;
    const [u, v] = mailOffset(pose, map), x = pose.x + u * s, y = pose.y + v * s;
    const location = level.id + "/" + frame.tick + "/" + pose.hull.id;
    for (const [a, b] of occupied)
      assert.ok(Math.abs(x - a) >= 18 * s || Math.abs(y - b) >= 18 * s, location);
    occupied.push([x, y]);
  }
  return occupied.length;
}

test("Mail badges stay separate during playback and direct seeks. Simultaneous stamps persist without motion", t => {
  assert.match(mailSymbols, /id="paired-postmark"/);
  const plans = new Map(manifest.levels.map(row => [row.id, row.replay]));
  let positions = 0, groups = 0, shared = 0, left = 0, right = 0;
  for (const level of levels) {
    const map = layout(level);
    let before = [];
    for (const frame of simulate(level, plans.get(level.id)).frames) {
      const at = level.id + "/" + frame.tick;
      const delivered = frame.hulls.filter(h => h.arrived === frame.tick);
      if (delivered.length > 1) {
        groups++;
        if (new Set(delivered.map(h => h.port)).size < delivered.length) shared++;
      }
      const caption = mailDescription(level, frame);
      const fleet = poses(level, map, frame, before);
      for (const pose of fleet) {
        const { hull } = pose;
        const start = before.find(p => p.hull.id === hull.id);
        if (start) {
          pose.reverse = Math.abs(start.x - pose.x) > 3 ? start.x > pose.x : start.reverse;
          const from = sender(level, before.map(p => p.hull), hull, frame.tick);
          if (from) {
            const source = before.find(p => p.hull.id === from);
            const path = letterFlight(source, start, pose, map);
            const translate = k => k.transform.match(/translate\(([^p]+)px, ([^p]+)px\)/).slice(1).map(Number);
            const [dx, dy] = translate(path[0]);
            const crest = path.find(k => k.offset === .18);
            const [x, y] = translate(crest);
            assert.equal(x, dx / 2, at);
            assert.ok(y < dy / 2 && crest.opacity === 1, at);
            assert.equal(path.find(k => k.offset === .34).transform, "none", at);
            const roll = Number(path[1].transform.match(/rotate\(([-.\d]+)deg\)/)[1]);
            assert.ok(roll * dx > 0, at);
            if (dx > 0) left++;
            else right++;
          }
        }
        const state = cargo(level, frame, hull);
        const badge = marker(pose, state, map, frame);
        const same = frame.hulls.filter(h => h.arrived !== null && h.arrived === hull.arrived);
        assert.equal(badge.includes('href="#paired-postmark"'), same.length > 1, at);
        assert.equal(badge.includes('href="#postmark"'), same.length === 1, at);
        if (same.length > 1)
          assert.ok(caption.includes("на такте " + hull.arrived + " — " + same.map(h => h.id).join(", ")), at);
      }
      positions += separate(level, frame, fleet, map);
      separate(level, frame, poses(level, map, frame), map);
      before = fleet;
    }
  }
  assert.ok(left && right && shared);
  t.diagnostic(`${positions} mail positions, ${groups} simultaneous deliveries, ${shared} at one port, ${left + right} transfers`);
});

function alpha(keys, time) {
  let previous = keys[0];
  for (const key of keys.slice(1)) {
    const a = previous.offset ?? 0, b = key.offset ?? 1;
    if (time <= b) return previous.opacity + (key.opacity - previous.opacity) * (time - a) / (b - a);
    previous = key;
  }
  return previous.opacity;
}

test("The stamp covers the envelope before it fades at either speed", () => {
  // TP-0005 delivers A directly and B on the very tick it receives the mail.
  const level = levels.find(l => l.id === "TP-0005");
  const plan = manifest.levels.find(row => row.id === level.id).replay;
  const { frames } = simulate(level, plan);
  const map = layout(level), fleet = [];
  for (const frame of frames) fleet.push(poses(level, map, frame, fleet.at(-1)));
  const boat = (tick, id) => fleet[tick].find(p => p.hull.id === id);
  const letters = [
    letterFlight(undefined, boat(0, "A"), boat(1, "A"), map),
    letterFlight(boat(2, "A"), boat(2, "B"), boat(3, "B"), map),
  ];
  for (const letter of letters) for (const duration of [320, 160]) {
    for (let ms = duration / 2; ms <= duration; ms++) {
      const ink = alpha(stamping, ms / (duration * 1.2)), paper = alpha(letter, ms / duration);
      assert.ok(ink + (1 - ink) * paper >= .88, `${ms}/${duration}`);
    }
    assert.equal(alpha(letter, 1), 0);
    assert.equal(alpha(stamping, 1 / 1.2), 1);
  }
});
