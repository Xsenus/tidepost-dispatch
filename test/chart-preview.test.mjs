import test from "node:test";
import assert from "node:assert/strict";
import catalog from "../qa/catalog.json" with { type: "json" };
import { simulate } from "../src/core.ts";
import { departures } from "../src/planning.ts";
import { levels } from "../src/levels.ts";
import { layout, poses } from "../src/chart-layout.ts";
import { coursePreview, pennant, previewInk } from "../src/chart-preview.ts";

test("Each available departure has the right arrival tick and keeps every label legible", t => {
  const plans = new Map(catalog.levels.map(l => [l.id, l.replay]));
  let previews = 0, compass = 0, flags = 0;
  for (const level of levels) {
    const map = layout(level), s = Math.max(1, map.size), plan = plans.get(level.id);
    const outside = (box, x, y, w, h) =>
      Math.abs(box.x - x) >= box.w + w || Math.abs(box.y - y) >= box.h + h;
    for (const frame of simulate(level, plan).frames) {
      const fleet = poses(level, map, frame);
      for (const { id, goal } of level.boats) {
        const name = [level.id, frame.tick, id].join("/");
        const flag = pennant(level, map, fleet, goal);
        assert.ok(flag, name);
        for (const label of map.labels)
          assert.ok(outside(flag, label.x, label.y, label.width / 2, label.font * .76), name);
        flags++;
        for (const [destination, arrival] of departures(level, plan, frame, id)) {
          const preview = coursePreview(level, map, fleet, frame.tick, id, destination, flag);
          assert.equal(preview.eta, arrival, name);
          const { badge, path, lane } = preview;
          assert.equal(preview.stroke, map.tracks[lane].path);
          assert.ok(badge && badge.x - badge.w >= 10 && badge.x + badge.w <= 490 &&
            badge.y - badge.h >= 10 && badge.y + badge.h <= 255, name);
          for (const l of map.labels)
            assert.ok(outside(badge, l.x, l.y, l.width / 2, l.font * .76), name);
          for (const b of fleet)
            assert.ok(outside(badge, b.x, b.y - 12 * s, 18 * s, 23 * s), name);
          for (const [i, track] of map.tracks.entries())
            if (level.lanes[i].phases.length !== level.period)
              assert.ok(outside(badge, ...track.buoy, 9, 9), name);
          assert.ok(outside(badge, flag.x, flag.y, flag.w, flag.h), name);
          const ink = previewInk(preview);
          assert.ok(ink.label.includes("Такт " + arrival + "<"), name);
          if (path.length) {
            assert.ok(ink.arrow.includes("data-runner"), name);
            for (let i = 1; i < path.length; i++) {
              assert.ok(Math.abs(path[i].angle - path[i - 1].angle) <= 180, name);
              assert.ok(Number.isFinite(path[i].x + path[i].y), name);
            }
          } else {
            assert.ok(ink.label.includes("data-compass"), name);
            compass++;
          }
          previews++;
        }
      }
    }
  }
  t.diagnostic(`${flags} goal flags, ${previews} previews, ${compass} compass arrows in narrow channels`);
});

test("Preview rejects unrelated ports, boats underway and unknown boat IDs", () => {
  const level = levels[0], map = layout(level);
  const fleet = poses(level, map, simulate(level, { A: ["", ""] }).frames[0]);
  assert.equal(coursePreview(level, map, fleet, 0, "A", "D"), undefined);
  assert.equal(coursePreview(level, map, fleet, 0, "Z", "H"), undefined);
  const moving = [{ ...fleet[0], hull: { ...fleet[0].hull, port: "" } }];
  assert.equal(coursePreview(level, map, moving, 0, "A", "H"), undefined);
});
