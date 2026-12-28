import assert from "node:assert/strict";
import test from "node:test";
import { Signal } from "../src/audio.ts";
import { synthesize } from "../src/foley.ts";

function createBuffer(channels, length, sampleRate) {
  assert.equal(channels, 1);
  const samples = new Float32Array(length);
  return {
    length, sampleRate, duration: length / sampleRate,
    getChannelData: () => samples,
    copyFromChannel(dest, ch, start) {
      assert.equal(ch, 0);
      assert.ok(start >= 0 && start + dest.length <= length);
      dest.set(samples.subarray(start, start + dest.length));
    },
  };
}

test("timber, engine and spray remain distinct in mono at matched launch and wake levels", () => {
  let bytes = 0;
  function bands(name) {
    const pcm = synthesize({ createBuffer }, name).getChannelData(0);
    bytes += pcm.byteLength;
    let low = 0, smooth = 0, bass = 0, air = 0, energy = 0;
    for (const v of pcm) {
      low += .072 * (v - low);
      smooth += .35 * (v - smooth);
      bass += low ** 2;
      air += (v - smooth) ** 2;
      energy += v ** 2;
      assert.ok(Math.abs(v) < .15, name);
    }
    return { low: bass / energy, high: air / energy, db: 10 * Math.log10(energy / pcm.length) };
  }
  for (const names of [["step", "strokeB", "strokeC"], ["wake", "wakeB", "wakeC"]]) {
    const [a, b, c] = names.map(bands);
    // The auxiliary engine is strongest in the lows. The narrow bow
    // makes a brighter wake than both of the other boats.
    assert.ok(b.low > a.low * 1.7 && a.low > c.low * 2);
    assert.ok(c.high > a.high * 1.4 && a.high > b.high * 1.7);
    const db = [a.db, b.db, c.db];
    assert.ok(Math.max(...db) - Math.min(...db) < 1.4, db);
  }
  assert.equal(bytes, 86_544);
});

function device(t) {
  const live = new Set(), media = { matches: false };
  const param = () => ({
    cancelScheduledValues() {},
    setValueAtTime(from) { this.from = from; },
    linearRampToValueAtTime(to, end) { this.to = to; this.end = end; },
  });
  const original = globalThis.AudioContext;
  const oldMedia = globalThis.matchMedia;
  t.after(() => {
    if (original) globalThis.AudioContext = original;
    else delete globalThis.AudioContext;
    if (oldMedia) globalThis.matchMedia = oldMedia;
    else delete globalThis.matchMedia;
  });
  t.mock.method(performance, "now", () => 1000);
  globalThis.matchMedia = () => media;
  globalThis.AudioContext = class {
    currentTime = 1;
    createBuffer = createBuffer;
    async resume() { this.state = "running"; }
    async suspend() { this.state = "suspended"; }
    createGain() { return { gain: param(), connect() {} }; }
    createStereoPanner() { return { pan: param(), connect() {}, disconnect() {} }; }
    createBufferSource() {
      return {
        playbackRate: param(),
        connect(node) { this.pan = node.pan; },
        disconnect() {},
        start(at, offset) { Object.assign(this, { at, offset }); live.add(this); },
        stop() { live.delete(this); },
      };
    }
  };
  return { live, media };
}

test("a delayed handoff joins each hull at its current position and finishes at the original tick", async t => {
  const { live } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (const ms of [160, 320]) {
    // A delayed paint consumes 55% of the turn but only part of B's
    // shorter trip. Its first 34% was spent taking the envelope.
    const motion = { ms, started: 1000 - ms * .55, phase: "launch", pickup: true,
      together: [{ boat: "C", phase: "sail", fromX: 0, x: 100 }] };
    sound.play("exchange", { boat: "B", fromX: 0, x: 100, motion });
    assert.equal(live.size, 3);
    const [receiver, other, clasp] = live;
    assert.equal(clasp.at, 1);
    assert.equal(clasp.pan.from, -.68);
    for (const [hull, fraction, rate] of [[receiver, .66, .885], [other, 1, 1.125]]) {
      const { buffer, at, offset, playbackRate: ramp, pan } = hull;
      const progress = 1 - .45 / fraction;
      const expected = buffer.duration * progress * (rate + (1 - rate) * progress);
      assert.ok(Math.abs(expected - offset) < .002);
      const pcm = buffer.getChannelData(0);
      assert.ok(Math.abs(pcm[Math.round(offset * buffer.sampleRate)]) < .01);
      assert.ok(Math.abs(pan.from - .68 * (2 * progress ** 2 * (3 - 2 * progress) - 1)) < 1e-6);
      assert.equal(pan.to, .68);
      assert.equal(at, 1);
      assert.equal(pan.end, ramp.end);
      assert.ok(Math.abs(ramp.end - (1 + ms * .45 / 1000)) < 1e-6);
      assert.ok(Math.abs(offset + (ramp.end - at) * (ramp.from + ramp.to) / 2 - buffer.duration) < 1e-6);
    }
    sound.stopVoyage();
    assert.equal(live.size, 0);
  }
});

test("expired strokes stay silent while reduced motion still gives immediate feedback", async t => {
  const { live, media } = device(t);
  const sound = new Signal(true);
  const point = { x: 80, fromX: 10, boat: "A",
    motion: { ms: 160, started: 700, phase: "launch", pickup: false } };
  await sound.unlock();
  sound.play("step", point);
  assert.equal(live.size, 0);
  sound.stopVoyage();
  media.matches = true;
  sound.play("step", point);
  assert.equal(live.size, 1);
  const [boat] = live;
  assert.equal(boat.offset, 0);
  assert.ok(boat.pan.from > 0);
  sound.silence();
  assert.equal(live.size, 0);
  await sound.resume();
  assert.equal(live.size, 0);
});
