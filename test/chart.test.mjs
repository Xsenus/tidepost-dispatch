import test from "node:test";
import assert from "node:assert/strict";
import { chart } from "../src/chart.ts";
import { levels } from "../src/levels.ts";
import { empty, simulate } from "../src/core.ts";

function firstFrame(level) {
  return simulate(level, empty(level)).frames[0];
}

test("TP-0004 leaves the first boat label clear of the masthead at tick zero", () => {
  const level = levels.find((l) => l.id === "TP-0004");
  const svg = chart(level, firstFrame(level));
  assert.match(svg, />A<\/text>/);
  assert.doesNotMatch(svg, /<text x="21" y="29"[^>]*>ПОРТОВАЯ СЛУЖБА/);
  assert.match(svg, />ПОРТОВАЯ СЛУЖБА<\/text>/);
});

test("Map margins and decorative text stay clear of all possible docked boats", () => {
  for (const level of levels) {
    const frame = firstFrame(level);
    const svg = chart(level, frame);
    const title = Number(svg.match(/<text x="(\d+)" y="29"/)?.[1]);
    const stamp = Number(svg.match(/<text x="(\d+)" y="242"/)?.[1]);
    const positions = Array.from(svg.matchAll(/<g transform="translate\(([^ ]+) ([^)]+)\)">/g));
    assert.equal(positions.length, level.ports.length + level.boats.length, level.id);
    for (const [, a, b] of positions.slice(0, level.ports.length)) {
      const x = Number(a), y = Number(b);
      assert.ok(x >= 47.99 && x <= 452.01 && y >= 54.99 && y <= 219.01, level.id);
      if (y < 78 && Number.isFinite(title))
        assert.ok(x + 37 < title || x - 37 > title + 145, level.id);
      if (y > 196 && Number.isFinite(stamp))
        assert.ok(x + 40 < stamp - 44 || x - 40 > stamp, level.id);
    }
  }
});
