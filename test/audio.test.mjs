import assert from "node:assert/strict";
import test from "node:test";
import { Signal } from "../src/audio.ts";

// Capture real PCM and source lifetimes, including a delayed browser unlock.
function device(t, permission = () => Promise.resolve()) {
  const original = globalThis.AudioContext;
  t.after(() => {
    if (original === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = original;
  });
  const live = new Set(), buffers = [], gains = [], panners = [];
  let now = 0;
  const stats = { contexts: 0, resumes: 0, suspends: 0 };
  globalThis.AudioContext = class {
    constructor() { stats.contexts++; }
    state = "suspended";
    get currentTime() { return now; }
    async resume() {
      stats.resumes++;
      this.state = "running";
      await permission();
    }
    async suspend() {
      stats.suspends++;
      this.state = "suspended";
    }
    createGain() {
      const gain = {
        cancelScheduledValues() {},
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(value, at) {
          this.ramp = { from: this.value, to: value, at };
          this.value = value;
        },
        setTargetAtTime(value, time, smoothing) {
          assert.ok(value > 0 && value <= 1 && smoothing > 0);
          this.value = value;
        },
      };
      gains.push(gain);
      return { gain, connect() {} };
    }
    createStereoPanner() {
      const pan = {
        cancelScheduledValues() { this.ramp = undefined; },
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(to, at) { this.ramp = { from: this.value, to, at }; },
      };
      panners.push(pan);
      return { pan, connect(bus) { assert.equal(bus.gain, gains[0]); } };
    }
    createBuffer(channels, length, rate) {
      const samples = Array.from({length: channels}, () => new Float32Array(length));
      buffers.push(...samples);
      return { rate, pcm: samples[0], duration: length / rate, getChannelData: i => samples[i] };
    }
    createBufferSource() {
      return {
        playbackRate: { value: 1 },
        connect(route) { this.connected = true; this.route = route; },
        disconnect() { this.connected = false; },
        start(at, offset) {
          this.offset = offset;
          assert.ok(this.connected);
          live.add(this);
        },
        stop(when = 0) {
          if (when > now) {
            this.stopsAt = when;
            return;
          }
          assert.equal(this.connected, false);
          assert.ok(live.delete(this));
        },
        end() {
          this.onended();
          this.stop();
        },
      };
    }
  };
  function advance(dt) {
    now += dt;
    for (const source of [...live])
      if (source.stopsAt <= now) source.end();
  }
  return { live, stats, buffers, gains, panners, advance,
    loops: () => [...live].filter(s => s.loop) };
}

test("no context until both consent and a gesture, then independent controls", async t => {
  const { live, stats, loops } = device(t);
  const sound = new Signal();
  await sound.unlock();
  sound.play("start");
  const restored = new Signal(true, true);
  await restored.resume();
  restored.play("start");
  assert.equal(stats.contexts, 0);
  await restored.unlock();
  assert.equal(loops().length, 2);
  restored.play("step");
  assert.equal(live.size, 3);
  assert.equal(await restored.toggle(), false);
  restored.play("win");
  assert.equal(live.size, 2);
  assert.equal(loops().length, 2);
  assert.equal(await restored.toggle(), true);
  assert.equal(await restored.toggleAmbient(), false);
  assert.equal(live.size, 1);
  assert.equal(loops().length, 0);
  assert.equal(await restored.toggle(), false);
  assert.equal(live.size, 0);
  assert.equal(stats.suspends, 1);
});

test("30 background cycles release every source and reuse one pair of wave buffers", async t => {
  const { live, stats, buffers, loops } = device(t);
  const sound = new Signal(true, true);
  await sound.unlock();
  for (let i = 0; i < 30; i++) {
    sound.play("paper");
    assert.equal(live.size, 3);
    sound.silence();
    sound.silence();
    await sound.unlock();
    sound.play("win");
    assert.equal(live.size, 0);
    await Promise.all([sound.resume(), sound.resume(), sound.unlock()]);
    assert.equal(live.size, 2);
    assert.equal(loops().length, 2);
  }
  assert.deepEqual(stats, { contexts: 1, resumes: 31, suspends: 30 });
  assert.equal(buffers.length, 4);
});

test("a pending unlock cannot resurrect a hidden or muted source", async t => {
  let allow;
  const pending = new Promise(resolve => { allow = resolve; });
  const { live, buffers } = device(t, () => pending);
  const sound = new Signal();
  const effects = sound.toggle();
  const sea = sound.toggleAmbient();
  sound.play("start");
  sound.silence();
  allow();
  assert.equal(await effects, true);
  assert.equal(await sea, true);
  assert.equal(buffers.length, 0);
  await sound.resume();
  assert.equal(live.size, 2);
  const muted = new Signal();
  const opening = muted.toggle();
  await muted.toggle();
  assert.equal(await opening, false);
  assert.equal(live.size, 2);
});

test("the cue cache stays small, with silent seams and headroom at maximum overlap", async t => {
  const { live, buffers, loops, advance } = device(t);
  const sound = new Signal(true, true);
  await sound.unlock();
  const effects = new Set();
  for (const cue of ["select", "paper", "start", "step", "exchange",
                     "delivery", "win", "error", "rewind", "pause", "hint", "wait",
                     "plot", "speed", "contract", "tide", "collision", "chapter", "expedition", "seal",
                     "radio", "rescue", "erase"]) {
    sound.play(cue);
    const effect = [...live].find(s => !s.loop);
    const pcm = effect.buffer.pcm;
    effects.add(pcm);
    const rmsDb = 10 * Math.log10(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
    assert.ok(rmsDb >= -35 && rmsDb <= -28, cue + " " + rmsDb + " dBFS");
    effect.end();
  }
  assert.equal(effects.size, 23);
  assert.equal(buffers.length, 26);
  assert.ok(buffers.reduce((n, pcm) => n + pcm.byteLength, 0) < 2_550_000);
  for (let chapter = 1; chapter <= 8; chapter++) {
    sound.scene(chapter % 4);
    advance(.7);
  }
  assert.equal(buffers.length, 32);
  assert.ok(buffers.reduce((n, pcm) => n + pcm.byteLength, 0) < 5_000_000);
  function peak(pcm) {
    assert.equal(pcm[0], 0);
    assert.equal(pcm.at(-1), 0);
    const value = pcm.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    assert.ok(value > 0.01 && Number.isFinite(value));
    return value;
  }
  const worst = 4 * Math.max(...[...effects].map(peak)) +
    peak(buffers[0]) + Math.max(...buffers.filter(pcm => pcm.length > 90000).map(peak));
  assert.ok(worst < 1);
  for (let i = 0; i < 20; i++) { advance(.05); sound.play("step"); }
  assert.equal(live.size, 6);
  assert.equal(loops().length, 2);
  sound.play("win");
  assert.equal(live.size, 3);
  assert.equal(buffers.length, 32);
});

test("failure to resume leaves the board usable and silent", async t => {
  const { live } = device(t, () => Promise.reject(new Error("audio blocked")));
  const sound = new Signal();
  assert.equal(await sound.toggle(), false);
  assert.equal(await sound.toggleAmbient(), false);
  sound.play("delivery");
  assert.equal(live.size, 0);
});

test("smooth gain changes reuse both buses and three layer gains and preserve the exact wave position", async t => {
  const { live, stats, gains, loops, advance, buffers } = device(t);
  const sound = new Signal();
  await sound.setVolume("effects", 42);
  await sound.setVolume("sea", 65);
  const waves = loops();
  assert.equal(gains.length, 5);
  assert.equal(gains[0].value, .42 ** 1.5);
  assert.equal(gains[1].value, .65 ** 1.5);
  assert.notDeepEqual(buffers[1].slice(20, 90), buffers[2].slice(20, 90));
  for (let n = 1; n <= 100; n++) await sound.setVolume("sea", n);
  assert.deepEqual(loops(), waves);
  assert.equal(gains.length, 5);
  advance(13);
  await sound.setVolume("sea", 0);
  assert.equal(live.size, 0);
  sound.play("start");
  assert.equal(live.size, 1);
  await sound.setVolume("effects", 0);
  assert.equal(live.size, 0);
  assert.equal(stats.suspends, 1);
  assert.deepEqual(sound.levels, { effects: 42, sea: 100 });
  advance(7);
  await sound.toggleAmbient();
  for (const source of loops()) assert.equal(source.offset, 13 % source.buffer.duration);
  assert.equal(stats.contexts, 1);
  assert.equal(gains.length, 5);
});

test("a burst of repeated input produces one cue with variation between gestures", async t => {
  const { live, advance } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  const rates = new Set();
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 30; j++) sound.play("plot");
    assert.equal(live.size, 1);
    const [effect] = live;
    rates.add(effect.playbackRate.value);
    effect.end();
    advance(.35);
  }
  assert.equal(rates.size, 4);
});

test("the first restored tap plays once, even when media permission arrives later", async t => {
  let allow;
  const pending = new Promise(resolve => { allow = resolve; });
  const { live } = device(t, () => pending);
  const sound = new Signal(true);
  const startup = sound.unlock();
  sound.play("start");
  sound.play("start");
  assert.equal(live.size, 0);
  allow();
  await startup;
  assert.equal(live.size, 1);
  sound.silence();
  await sound.resume();
  assert.equal(live.size, 0);
});

test("a common swell continues across scenes, only the latest weather change queues", async t => {
  const { stats, loops, advance, gains, buffers } = device(t);
  const sound = new Signal(false, true);
  sound.scene(1);
  sound.scene(0);
  assert.equal(stats.contexts, 0);
  await sound.unlock();
  const [swell, bay] = loops();
  assert.equal(swell.buffer.duration, 11.3);
  assert.equal(bay.buffer.duration, 11.9);
  advance(2);
  sound.scene(1);
  assert.deepEqual(gains[3].ramp, { from: 1, to: 0, at: 2.65 });
  assert.deepEqual(gains[4].ramp, { from: 0, to: 1, at: 2.65 });
  assert.equal(loops().length, 3);
  for (let i = 0; i < 40; i++) sound.scene(i % 4);
  advance(.64);
  assert.equal(loops().length, 3);
  advance(.02);
  assert.deepEqual(loops().map(s => s.buffer.duration), [11.3, 8.3, 9.1]);
  advance(.66);
  assert.equal(loops()[0], swell);
  assert.equal(loops()[1].buffer.duration, 9.1);
  assert.equal(gains[2].value, .52);
  assert.equal(buffers.length, 7); // No rain buffer was needed.
  sound.scene(2);
  sound.silence();
  assert.equal(loops().length, 0);
  advance(3);
  sound.scene(3);
  await sound.resume();
  assert.deepEqual(loops().map(s => s.buffer.duration), [11.3, 9.1]);
  assert.equal(gains.length, 5);
  assert.equal(buffers.length, 9);
  sound.scene(1);
  await sound.setVolume("sea", 0);
  advance(1);
  assert.equal(loops().length, 0);
});

test("boat sounds traverse the map, respect polyphony and recycle their own stereo routes", async t => {
  const { live, panners, buffers, advance } = device(t);
  const sound = new Signal(true);
  sound.play("step", { x: 100 });
  assert.equal(panners.length, 0);
  await sound.unlock();
  sound.play("step", { fromX: -2, x: 104, boat: "A" });
  sound.play("delivery", { fromX: 90, x: 10, boat: "B" });
  sound.play("exchange", { x: 50, boat: "C" });
  sound.play("erase", { x: 50 });
  const [a, b, c] = live;
  assert.equal(panners.length, 4);
  assert.equal(a.route.pan.ramp.from, -.68);
  assert.equal(a.route.pan.ramp.to, .68);
  assert.ok(a.route.pan.ramp.at > 0 && a.route.pan.ramp.at < a.buffer.duration);
  assert.ok(b.route.pan.ramp.from > 0 && b.route.pan.ramp.to < 0);
  assert.equal(c.route.pan.value, 0);
  assert.ok(b.playbackRate.value < a.playbackRate.value && a.playbackRate.value < c.playbackRate.value);
  a.end();
  for (let i = 0; i < 50; i++) {
    advance(.25);
    sound.play("step", { x: 25, boat: "B" });
    const step = [...live].at(-1);
    assert.equal(step.route.pan, panners[0]);
    assert.equal(step.route.pan.ramp, undefined);
    assert.equal(step.route.pan.value, -.34);
    assert.equal(step.buffer, a.buffer);
    step.end();
  }
  assert.equal(buffers.length, 4);
  sound.play("start", { x: 5 });
  sound.play("rescue", { x: 95 });
  assert.equal(live.size, 1);
  assert.ok([...live][0].route.pan.value > 0);
  assert.equal(panners.length, 4);
  sound.silence();
  await sound.resume();
  sound.play("radio");
  assert.equal(live.size, 1);
  assert.equal(panners.length, 4);
});

test("pending boat cues retain their position, unsupported panning falls back to mono", async t => {
  const { live, panners, gains } = device(t);
  const sound = new Signal(true);
  const activation = sound.unlock();
  sound.play("step", { x: 0 });
  await activation;
  assert.equal(panners[0].value, -.68);
  sound.silence();
  delete AudioContext.prototype.createStereoPanner;
  const legacy = new Signal(true);
  await legacy.unlock();
  legacy.play("step", { fromX: 50, x: 99 });
  legacy.play("rescue", { x: NaN });
  assert.equal(live.size, 2);
  for (const source of live) assert.equal(source.route.gain, gains[2]);
  assert.equal(panners.length, 1);
});
