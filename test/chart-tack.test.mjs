import test from "node:test";
import assert from "node:assert/strict";
import { rigging, tack, wakeFrames } from "../src/chart-boats.ts";

const width = key => Number(key.transform.match(/^scaleX\(([-\d.]+)\)/)[1]);

// The compositor interpolates both attributes linearly. Check the entire
// turn, not only the middle frame where the incoming bow is fully visible.
function at(keys, t) {
  const i = Math.max(1, keys.findIndex(k => k.offset >= t));
  const a = keys[i - 1], b = keys[i], f = (t - a.offset) / (b.offset - a.offset);
  return {
    x: (1 - f) * width(a) + f * width(b),
    alpha: (1 - f) * a.opacity + f * b.opacity,
  };
}

test("The bow covers the turn through both headings without a flattened or transparent hull", () => {
  for (const reverse of [false, true]) {
    const { side, bow } = tack(reverse);
    const d = reverse ? -1 : 1;
    assert.equal(width(side[0]), -d);
    assert.equal(width(side.at(-1)), d);
    for (let k = 0; k <= 200; k++) {
      const a = at(side, k / 200), b = at(bow, k / 200);
      const visible = a.alpha + (1 - a.alpha) * b.alpha;
      assert.ok(visible >= .88 && visible <= 1);
      if (Math.abs(a.x) < .52) {
        assert.equal(a.alpha, 0);
        assert.equal(b.alpha, 1);
        assert.ok(b.x >= .97);
      }
    }
  }
});

test("Long reaches build their wake progressively and the sail settles at the berth after pickup", () => {
  for (const pickup of [true, false]) {
    const hold = pickup ? .34 : 0;
    const samples = Array.from({ length: 17 }, (_, i) => ({
      offset: hold + (1 - hold) * i / 16, x: i * 20, y: 0, roll: i % 2 ? 3 : -3,
    }));
    if (pickup) samples.unshift({ ...samples[0], offset: 0 });
    const wake = wakeFrames(samples, 1).slice(Number(pickup));
    const span = key => Number(key.transform.match(/scale\([^,]+,([.\d]+)\)/)[1]);
    assert.equal(wake[0].opacity, 0);
    assert.equal(wake[16].opacity, 0);
    assert.ok(wake[1].opacity <= .24 && wake[15].opacity <= .24);
    assert.ok(wake[8].opacity > .9);
    assert.ok(span(wake[15]) > span(wake[1]));
    for (const id of "ABC") {
      const docked = { hull: { id, port: "D" } };
      const { sails } = rigging(docked, docked, pickup);
      assert.equal(width(sails[0]), width(sails.at(-1)));
      assert.ok(width(sails.at(-1)) < 1);
      const gust = sails.filter(k => k.offset > hold && k.offset < 1);
      assert.ok(width(gust[0]) > width(gust[1]) && width(gust[1]) > width(gust[2]));
    }
  }
});
