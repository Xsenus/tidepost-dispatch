import test from "node:test";
import assert from "node:assert/strict";
import { levels } from "../src/levels.ts";
import { storms, stormLevel } from "../src/storm.ts";
import { empty, simulate } from "../src/core.ts";
import { chart } from "../src/chart.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { chartLayout } from "../src/chart-storm.ts";
import { coursePreview } from "../src/chart-preview.ts";
import { shoreEffects } from "../src/chart-weather.ts";

const first = level => simulate(level, empty(level)).frames[0];

test("Each permanent closure uses its original fairway, reserves its own sign and never becomes a tide gate", t => {
  let compact = 0, floats = 0, routes = 0;
  for (const task of storms) {
    const level = stormLevel(task);
    const original = levels[task.index], source = layout(original);
    const storm = { original, lane: task.lane };
    const map = chartLayout(level, storm);
    const { x, y, width, label, track } = map.barrier;
    const frame = first(level), fleet = poses(level, map, frame);
    const svg = chart(level, frame, undefined, "A", undefined, storm);
    assert.ok(svg.includes('data-storm="' + task.lane + '"'));
    assert.match(svg, /data-atmosphere="storm"/);
    assert.match(svg, /data-squall=""/);
    assert.match(svg, /data-surf=""/);
    assert.ok(svg.includes(label));
    assert.ok(svg.includes('data-barrier="' + task.lane + '"'));
    assert.ok(svg.includes('d="' + track.path + '" stroke="#3e172a"'));
    assert.equal(svg.match(/data-warning=/g)?.length, 1);
    assert.equal(svg.includes('data-buoys='), width === 23);
    if (width === 23) floats++;
    else compact++;
    assert.equal(svg.match(/data-lane=/g)?.length, original.lanes.length - 1);
    assert.equal(svg.match(/data-port=/g)?.length, original.ports.length);
    assert.doesNotMatch(svg, /undefined|NaN|Infinity|<image|<animate|<filter/);
    const ids = Array.from(svg.matchAll(/ id="([^"]+)"/g), m => m[1]);
    assert.equal(ids.length, new Set(ids).size, level.id);
    for (const [, id] of svg.matchAll(/(?:href="#|url\(#)([\w-]+)/g))
      assert.ok(ids.includes(id), level.id + " missing " + id);

    const safe = (px, py, w, h) => Math.abs(x - px) >= w + width || Math.abs(y - py) >= h + 13;
    assert.equal(track.path, source.tracks[task.lane].path);
    assert.deepEqual(map.labels, source.labels);
    for (const p of map.labels) assert.ok(safe(p.x, p.y, p.width / 2, p.font * .76), level.id);
    for (const b of fleet) assert.ok(safe(b.x, b.y - 11, 17, 21), level.id);
    for (const [i, { path, buoy }] of map.tracks.entries()) {
      const prior = source.tracks[i < task.lane ? i : i + 1];
      assert.equal(path, prior.path);
      assert.deepEqual(buoy, prior.buoy);
      if (level.lanes[i].phases.length !== level.period) assert.ok(safe(...buoy, 8, 8), level.id);
    }
    const closed = original.lanes[task.lane];
    for (const from of [closed.a, closed.b]) {
      const docked = [{ ...fleet[0], hull: { ...fleet[0].hull, port: from } }];
      for (const lane of original.lanes) {
        if (lane.a !== from && lane.b !== from) continue;
        const port = lane.a === from ? lane.b : lane.a;
        const view = coursePreview(level, map, docked, 0, fleet[0].hull.id, port);
        if (lane === closed) assert.equal(view, undefined);
        else {
          assert.equal(view.stroke, source.tracks[original.lanes.indexOf(lane)].path);
          assert.ok(safe(view.badge.x, view.badge.y, view.badge.w, view.badge.h), level.id);
          routes++;
        }
      }
    }
  }
  assert.ok(compact && floats);
  t.diagnostic(`${storms.length} closures, ${floats} pairs of buoys, ${compact} compact signs, ${routes} other courses at the same ports`);
});

test("Each campaign chart rotates the three kinds of headland and keeps the gale out of normal play", () => {
  const details = new Set();
  for (const level of levels) {
    const svg = chart(level, first(level));
    assert.equal(svg.match(/data-coast=/g)?.length, level.ports.length, level.id);
    assert.equal(new Set(Array.from(svg.matchAll(/data-coast="(\d+)"/g), m => m[1])).size, Math.min(3, level.ports.length), level.id);
    assert.equal(svg.match(/href="#shore-roller"/g)?.length, level.ports.length);
    assert.doesNotMatch(svg, /data-barrier=|data-storm=|data-warning=|gale-sky|data-surf=/);
    for (const name of ["smoke", "ensign", "spill", "bell", "rotor", "beacon"]) {
      if (svg.includes("data-" + name + "=")) details.add(name);
    }
  }
  assert.equal(details.size, 6);
});

test("Storm and harbour motion is finite, reusable, and light at double speed", () => {
  const all = ["rays", "surf", "buoys", "breakers", "squall", "rollers", "smoke", "ensign", "spill", "bell"];
  const handles = [];
  const weather = shoreEffects({
    querySelector: () => null,
    querySelectorAll(selector) {
      const key = all.find(name => selector === "[data-" + name + "]");
      return key ? [{
        animate(frames, { duration }) {
          assert.ok(frames.length >= 2 && duration === 1250);
          const handle = { key, play() {}, effect: { updateTiming() {} } };
          handles.push(handle);
          return handle;
        },
      }] : [];
    },
  });
  const entry = [], normal = [], fast = [];
  weather(1250, entry);
  weather(400, normal);
  weather(200, fast);
  assert.equal(handles.length, all.length);
  assert.deepEqual(entry, normal);
  assert.deepEqual(fast.map(h => h.key), ["surf"]);
});
