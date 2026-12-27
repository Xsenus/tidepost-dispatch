import assert from "node:assert/strict";
import test from "node:test";
import { Signal } from "../src/audio.ts";
import { scenes, synthesize } from "../src/foley.ts";
import { levels } from "../src/levels.ts";
import { simulate } from "../src/core.ts";
import { passageSound } from "../src/position.ts";
import { beacons } from "../src/beacons.ts";
import { plays as beaconPlays } from "../qa/beacons.mjs";
import { storms, stormLevel } from "../src/storm.ts";
import { returns, returnLevel } from "../src/return-trip.ts";
import { replay as stormReplay } from "../qa/storms.mjs";
import { replay as returnReplay } from "../qa/returns.mjs";
import catalog from "../qa/catalog.json" with { type: "json" };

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
      return { gain, connect(target) { this.target = target; } };
    }
    createStereoPanner() {
      const pan = {
        cancelScheduledValues() { this.ramp = undefined; this.path = []; },
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(to, at) {
          this.ramp = { from: this.value, to, at };
          this.path.push(this.ramp);
        },
      };
      panners.push(pan);
      return {
        pan,
        connect(bus) {
          assert.equal(this.bus, undefined);
          assert.ok(bus.gain === gains[0] || bus.target?.gain === gains[0]);
          this.bus = bus;
        },
        disconnect() { this.bus = undefined; },
      };
    }
    createBuffer(channels, length, rate) {
      const samples = Array.from({length: channels}, () => new Float32Array(length));
      buffers.push(...samples);
      return { rate, sampleRate: rate, length, pcm: samples[0], duration: length / rate,
        getChannelData: i => samples[i],
        copyFromChannel(dest, channel, at) {
          dest.set(samples[channel].subarray(at, at + dest.length));
        },
      };
    }
    createBufferSource() {
      return {
        playbackRate: {
          value: 1,
          setValueAtTime(v, t) { this.value = v; this.at = t; },
          linearRampToValueAtTime(to, at) { this.ramp = { to, at }; },
        },
        connect(route) { this.connected = true; this.route = route; },
        disconnect() { this.connected = false; },
        start(at, offset) {
          this.at = at;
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
  const awards = new Set(["chapter", "seal", "souvenir", "rescue", "unison",
    "beacon", "allClear", "welcome", "homecoming"]);
  const long = [], regular = [];
  for (const cue of ["select", "paper", "start", "step", "exchange",
                     "delivery", "win", "error", "rewind", "pause", "hint", "wait",
                     "plot", "speed", "contract", "tide", "collision", "chapter", "expedition", "seal",
                     "radio", "rescue", "erase", "album", "leaf", "souvenir",
                     "navigator", "window", "unison", "wake", "hold", "bridge", "review", "scrub",
                     "redo", "strokeB", "wakeB", "strokeC", "wakeC",
                     "watch", "patrol", "beacon", "allClear",
                     "doorstep", "postbag", "welcome", "homecoming", "chartbook",
                     "fairway", "sounding", "bearing", "shoal", "passage", "mooring"]) {
    advance(.2);
    sound.play(cue);
    const effect = [...live].find(s => !s.loop);
    const pcm = effect.buffer.pcm;
    effects.add(pcm);
    (awards.has(cue) ? long : regular).push(pcm);
    const rmsDb = 10 * Math.log10(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
    const detail = cue.startsWith("wake") || cue === "hold";
    assert.ok(detail ? rmsDb >= -40 && rmsDb < -35 : rmsDb >= -35 && rmsDb <= -28, cue + " " + rmsDb + " dBFS");
    effect.end();
  }
  assert.equal(effects.size, 54);
  assert.equal(buffers.length, 57);
  const bytes = channels => channels.reduce((n, pcm) => n + pcm.byteLength, 0);
  const longest = (set, count) => [...set].sort((a, b) => b.length - a.length).slice(0, count);
  const resident = [...regular, ...longest(long, 4), ...buffers.slice(0, 3)];
  assert.ok(bytes(resident) < 3_100_000);
  assert.equal(scenes.length, 10);
  for (let chapter = 1; chapter < scenes.length; chapter++) {
    sound.scene(chapter);
    advance(.7);
  }
  assert.equal(buffers.length, 75);
  const swell = buffers[0];
  // The fake retains every generated channel for analysis. The real
  // cache keeps three stereo pairs. Bound it using the three longest.
  const coasts = buffers.filter(pcm => !effects.has(pcm) && pcm !== swell);
  assert.equal(coasts.length, 20);
  for (let i = 0; i < coasts.length; i += 2) {
    const left = coasts[i], right = coasts[i + 1];
    assert.equal(left.length, right.length);
    assert.notDeepEqual(left, right);
  }
  assert.ok(bytes([...regular, ...longest(long, 4), swell, ...longest(coasts, 6)]) < 5_000_000);
  for (const pcm of coasts) {
    const rmsDb = 10 * Math.log10(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length);
    assert.ok(rmsDb >= -52 && rmsDb <= -40, rmsDb + " dBFS");
  }
  function peak(pcm) {
    assert.equal(pcm[0], 0);
    assert.equal(pcm.at(-1), 0);
    const value = pcm.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    assert.ok(value > 0.01 && Number.isFinite(value));
    return value;
  }
  const worst = 4 * Math.max(...[...effects].map(peak)) +
    peak(swell) + Math.max(...coasts.map(peak));
  assert.ok(worst < 1);
  for (let i = 0; i < 20; i++) { advance(.05); sound.play("step"); }
  assert.equal(live.size, 6);
  assert.equal(loops().length, 2);
  sound.play("win");
  assert.equal(live.size, 3);
  assert.equal(buffers.length, 75);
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
  sound.scene(7);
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
  for (let i = 0; i < 160; i++) sound.scene(i % 8);
  advance(.64);
  assert.equal(loops().length, 3);
  advance(.02);
  assert.deepEqual(loops().map(s => s.buffer.duration), [11.3, 8.3, 9.7]);
  advance(.66);
  assert.equal(loops()[0], swell);
  assert.equal(loops()[1].buffer.duration, 9.7);
  assert.equal(gains[2].value, .46);
  assert.equal(buffers.length, 7); // No rain buffer was needed.
  sound.scene(2);
  sound.silence();
  assert.equal(loops().length, 0);
  advance(3);
  sound.scene(7);
  await sound.resume();
  assert.deepEqual(loops().map(s => s.buffer.duration), [11.3, 9.7]);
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
  let secondHull;
  for (let i = 0; i < 50; i++) {
    advance(.25);
    sound.play("step", { x: 25, boat: "B" });
    const step = [...live].at(-1);
    assert.equal(step.route.pan, panners[0]);
    assert.equal(step.route.pan.ramp, undefined);
    assert.equal(step.route.pan.value, -.34);
    secondHull ??= step.buffer;
    assert.notEqual(step.buffer, a.buffer);
    assert.equal(step.buffer, secondHull);
    step.end();
  }
  assert.equal(buffers.length, 5);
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

test("the three most recently used coasts survive skips and rebuild deterministically on eviction", async t => {
  const { loops, advance, buffers, gains, stats } = device(t);
  const sound = new Signal(false, true);
  await sound.unlock();
  const [swell, bay] = loops();
  function visit(index) {
    sound.scene(index);
    assert.equal(loops().length, 3);
    advance(.7);
    assert.equal(loops().length, 2);
    assert.equal(loops()[0], swell);
    return loops()[1].buffer;
  }
  const lagoon = visit(4);
  const aurora = visit(5);
  assert.equal(visit(0), bay.buffer); // Refresh the oldest entry.
  visit(6); // Evict lagoon.
  assert.equal(visit(0), bay.buffer);
  assert.equal(visit(5), aurora);
  assert.equal(buffers.length, 9);
  const rebuilt = visit(4);
  assert.notEqual(rebuilt, lagoon);
  assert.deepEqual(rebuilt.pcm, lagoon.pcm);
  assert.equal(buffers.length, 11);
  sound.scene(7);
  await sound.setVolume("sea", 0);
  for (let i = 0; i < 80; i++) sound.scene(i % 8);
  assert.equal(buffers.length, 13);
  assert.equal(loops().length, 0);
  await sound.toggleAmbient();
  assert.equal(loops()[1].buffer.duration, 9.7);
  assert.equal(buffers.length, 13);
  assert.equal(gains.length, 5);
  assert.equal(stats.contexts, 1);
});

test("a newly earned stamp takes priority over simultaneous page turns", async t => {
  const { live, advance } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  sound.play("album");
  for (let i = 0; i < 20; i++) sound.play("leaf");
  assert.equal(live.size, 2);
  advance(.13);
  sound.play("leaf");
  sound.play("step");
  assert.equal(live.size, 4);
  sound.play("souvenir", { x: 85 });
  assert.equal(live.size, 1);
  assert.equal([...live][0].buffer.duration, 1.038);
  assert.ok([...live][0].route.pan.value > 0);
  sound.silence();
  await sound.resume();
  assert.equal(live.size, 0);
});

function crossing(ms, phase = "launch", pickup = false) {
  // A future mark gives the fake device zero UI delay, even on a busy CI host.
  return { x: 85, fromX: 15, boat: "B", motion: { started: performance.now() + 1000, ms, phase, pickup } };
}

test("both speeds fit the wake to the chart and strike the destination as the stamp lands", async t => {
  const { live } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (const ms of [320, 160]) {
    for (const [cue, pre] of [["delivery", 0], ["win", 0], ["rescue", .189], ["souvenir", .159]]) {
      sound.play(cue, crossing(ms));
      const [wake, strike] = live;
      const duration = ms / 1000;
      assert.equal(wake.buffer.duration, .194);
      assert.equal(wake.route.pan.ramp.at, duration);
      assert.ok(wake.route.pan.value < 0 && wake.route.pan.ramp.to > 0);
      const rate = wake.playbackRate;
      assert.equal(rate.ramp.at, duration);
      assert.ok(Math.abs((rate.value + rate.ramp.to) * duration / 2 - wake.buffer.duration) < 1e-6);
      assert.ok(Math.abs(strike.at - Math.max(0, .98 * duration - pre / strike.playbackRate.value)) < 1e-6);
      assert.equal(strike.route.pan.value, wake.route.pan.ramp.to);
      sound.stopVoyage();
      assert.equal(live.size, 0);
    }
    sound.play("exchange", crossing(ms, "launch", true));
    const [wake, transfer] = live;
    assert.ok(Math.abs(wake.at - .34 * ms / 1000) < 1e-6);
    assert.ok(Math.abs(transfer.at + .042 / transfer.playbackRate.value - wake.at) < 1e-6);
    assert.ok(transfer.route.pan.value < 0);
    sound.stopVoyage();
  }
});

test("a late frame trims only the lead-in, and stepping before contact cancels a started strike", async t => {
  t.mock.method(performance, "now", () => 1000);
  const { live, advance } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (const [cue, lead, delay, fraction] of [
    ["exchange", .042, 38, .34], ["souvenir", .159, 0, .98], ["rescue", .189, 30, .98],
  ]) {
    const point = crossing(160, "launch", cue === "exchange");
    point.motion.started = 1000 - delay;
    sound.play(cue, point);
    const [, strike] = live;
    assert.equal(strike.at, 0);
    assert.ok(strike.offset > 0 && strike.offset < lead);
    const hit = (lead - strike.offset) / strike.playbackRate.value;
    assert.ok(Math.abs(hit - (.16 * fraction - delay / 1000)) < .0022, cue);
    sound.stopVoyage();
  }
  sound.play("rescue", crossing(160));
  const [, radio] = live;
  advance(.08);
  sound.play("step", crossing(160));
  assert.ok(!live.has(radio));
  assert.equal(live.size, 1);
  sound.stopVoyage();
});

test("the final stamp wins when a same-tick relay cannot fit both contacts", async t => {
  const { live } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  const point = crossing(160, "launch", true);
  point.motion.arriving = true;
  sound.play("speed");
  sound.play("hint");
  sound.play("exchange", point);
  assert.deepEqual([...live].map(s => s.buffer.duration), [.168, .298, .194, .49]);
  assert.ok([...live].at(-1).route.pan.value > 0);
  sound.stopVoyage();
  assert.equal(live.size, 2);
  sound.silence();
  await sound.resume();
  point.motion.started = performance.now() - 500;
  sound.play("win", point);
  assert.deepEqual([...live].map(s => s.buffer.duration), [.735]);
  sound.silence();
});

test("a simultaneous delivery gives each boat its own wake and places one impact between them", async t => {
  const { live, panners } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  const point = crossing(320);
  point.motion.together = [{ boat: "A", x: 15, fromX: 70 }, { boat: "C", x: 50, fromX: 18 }];
  for (let i = 0; i < 20; i++) {
    sound.play("unison", point);
    assert.equal(live.size, 4);
    const [one, two, three, impact] = live;
    assert.ok(one.route.pan.ramp.to > 0 && two.route.pan.ramp.to < 0);
    assert.equal(three.route.pan.ramp.to, 0);
    assert.equal(impact.route.pan.value, 0);
    assert.equal(impact.buffer.duration, .876);
    sound.stopVoyage();
  }
  assert.equal(panners.length, 4);
});

test("paired and triple salutes fit every reward in mono without masking the original stamp", t => {
  device(t);
  const ctx = new AudioContext();
  const leads = { welcome: 97, homecoming: 97, souvenir: 159, rescue: 189 };
  for (const cue of ["win", "chapter", "seal", "unison", "beacon", "allClear", ...Object.keys(leads)]) {
    const contact = leads[cue] ?? 0;
    const base = synthesize(ctx, cue);
    for (const count of [2, 3]) {
      const { pcm, rate } = synthesize(ctx, cue, count);
      assert.equal(pcm.length, base.pcm.length, cue);
      assert.equal(pcm.at(-1), 0, cue);
      assert.ok(pcm.every(v => Math.abs(v) < .218), cue);
      const stamp = (contact + 80) * rate / 1000;
      assert.deepEqual(pcm.slice(0, stamp), base.pcm.slice(0, stamp), cue);
      const power = samples => samples.reduce((s, v) => s + v * v, 0) / samples.length;
      const db = 10 * Math.log10(power(pcm));
      assert.ok(db >= -35 && db <= -28, cue);
      // Each whistle remains audible above the decay of the original
      // reward. In a paired arrival there must be no third answer.
      for (const [i, ms] of [230, 390, 550].entries()) {
        const a = (contact + ms) * rate / 1000;
        const mean = power(pcm.slice(a, a + 78 * rate / 1000));
        assert.ok(i < count ? mean > .001 : mean < .0004, cue);
      }
    }
  }
});

test("a shared reward cache slot follows actual arrivals and cancels the remaining whistles", async t => {
  const { live, advance, buffers, panners } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  const point = departures(160);
  point.motion.finished = point.motion.arriving = true;
  for (const other of point.motion.together) other.arriving = true;
  const play = () => {
    sound.play("beacon", point);
    const stamp = [...live].at(-1);
    assert.equal(stamp.buffer.duration, .809);
    assert.equal(live.size, 4);
    return stamp;
  };
  const triple = play();
  assert.equal(triple.route.pan.path.length, 8);
  advance(.42);
  sound.play("start");
  assert.ok(!live.has(triple));
  sound.stopVoyage();
  const total = buffers.length;
  for (let i = 0; i < 20; i++) {
    assert.equal(play().buffer, triple.buffer);
    sound.stopVoyage();
  }
  assert.equal(buffers.length, total);
  point.motion.finished = false;
  const intermediate = play();
  assert.equal(intermediate.route.pan.path.length, 0);
  assert.notEqual(intermediate.buffer, triple.buffer);
  sound.stopVoyage();
  point.motion.finished = true;
  point.motion.together.pop();
  sound.play("beacon", point);
  const pair = [...live].at(-1);
  assert.equal(pair.route.pan.path.length, 6);
  assert.notDeepEqual(pair.buffer.pcm, triple.buffer.pcm);
  sound.silence();
  await sound.resume();
  assert.equal(live.size, 0);
  assert.equal(panners.length, 4);
  assert.equal(buffers.length, total + 2);
});

test("reduced motion keeps the triple response centred and mute cancels it", async t => {
  const { live } = device(t);
  const old = globalThis.matchMedia;
  t.after(() => {
    if (old) globalThis.matchMedia = old;
    else delete globalThis.matchMedia;
  });
  globalThis.matchMedia = () => ({ matches: true });
  const sound = new Signal(true);
  await sound.unlock();
  sound.play("unison", departures(160));
  assert.equal(live.size, 1);
  const [s] = live;
  assert.equal(s.at, 0);
  assert.equal(s.route.pan.value, 0);
  assert.equal(s.route.pan.path.length, 0);
  assert.ok(s.buffer.pcm.slice(550 * 18, 628 * 18).some(x => Math.abs(x) > .06));
  await sound.setVolume("effects", 0);
  assert.equal(live.size, 0);
});

test("pausing a crossing cancels future strikes but preserves control feedback and the sea", async t => {
  const { live, loops, advance } = device(t);
  const sound = new Signal(true, true);
  await sound.unlock();
  const waves = loops();
  sound.play("delivery", crossing(320));
  const strike = [...live].at(-1);
  assert.ok(strike.at > .3);
  advance(.08);
  sound.play("step", crossing(320, "sail"));
  assert.ok(!live.has(strike));
  assert.equal([...live].at(-1).buffer.duration, .194);
  sound.play("rewind");
  sound.stopVoyage();
  assert.deepEqual(loops(), waves);
  assert.equal(live.size, 3);
  assert.equal([...live].at(-1).buffer.duration, .18);
  sound.play("win", crossing(320));
  await sound.setVolume("effects", 0);
  assert.deepEqual([...live], waves);
  await sound.setVolume("effects", 50);
  sound.play("win", crossing(320));
  sound.silence();
  await sound.resume();
  assert.equal(live.size, 2);
  assert.equal(loops().length, 2);
});

test("a pause during permission cancels the pending voyage and expired motion is never replayed", async t => {
  const { live } = device(t);
  const sound = new Signal(true);
  const activation = sound.unlock();
  sound.play("win", crossing(320));
  sound.stopVoyage();
  await activation;
  assert.equal(live.size, 0);
  const slow = crossing(160);
  slow.motion.started = performance.now() - 500;
  sound.play("win", slow);
  assert.equal(live.size, 1);
  assert.equal([...live][0].at, 0);
  sound.stopVoyage();
  sound.play("step", crossing(320, "hold"));
  const [clock] = live;
  assert.equal(clock.buffer.duration, .127);
  assert.equal(clock.route.pan, undefined);
});

function departures(ms) {
  const point = crossing(ms);
  point.motion.together = [
    { boat: "A", x: 15, fromX: 70, phase: "launch", pickup: false, arriving: false },
    { boat: "C", x: 50, fromX: 18, phase: "launch", pickup: false, arriving: false },
  ];
  return point;
}

test("fleet launches use distinct samples, one reusable mix and one common arrival time", async t => {
  const { live, panners, gains, buffers } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (let i = 0; i < 30; i++) {
    const ms = i % 2 ? 160 : 320;
    const point = departures(ms);
    sound.play("step", point);
    assert.deepEqual([...live].map(s => s.buffer.duration), [.221, .235, .187]);
    assert.equal(gains.length, 3);
    assert.equal(gains[2].value, 1 / Math.sqrt(3));
    for (const s of live) {
      assert.equal(s.route.bus.gain, gains[2]);
      assert.equal(s.route.pan.ramp.at, ms / 1000);
      assert.equal(s.playbackRate.ramp.at, ms / 1000);
    }
    sound.stopVoyage();
    sound.play("step", crossing(ms));
    assert.equal([...live][0].route.bus.gain, gains[0]);
    sound.stopVoyage();
  }
  assert.equal(panners.length, 3);
  assert.equal(buffers.length, 3);
  const point = departures(320);
  point.motion.pickup = true;
  point.motion.together[0].phase = "sail";
  sound.play("exchange", point);
  const [b, a, c, handoff] = live;
  assert.deepEqual([...live].map(s => s.buffer.duration), [.194, .207, .187, .36]);
  assert.equal(b.at, .32 * .34);
  assert.equal(a.at, 0);
  assert.equal(c.at, 0);
  assert.equal(handoff.route.bus.gain, gains[0]);
  assert.equal(panners.length, 4);
  sound.silence();
  assert.equal(live.size, 0);
});

test("reduced motion anchors all three departures and cancels them before the next task", async t => {
  const { live, advance, gains } = device(t);
  const media = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  t.after(() => {
    if (media) globalThis.matchMedia = media;
    else delete globalThis.matchMedia;
  });
  const sound = new Signal(true);
  await sound.unlock();
  sound.play("step", departures(160));
  const [b, a, c] = live;
  assert.ok(b.route.pan.value > 0 && a.route.pan.value < 0 && c.route.pan.value === 0);
  for (const s of live) {
    assert.equal(s.at, 0);
    assert.equal(s.playbackRate.ramp, undefined);
    assert.equal(s.route.pan.ramp, undefined);
  }
  advance(.06);
  sound.play("win", departures(160));
  assert.equal(live.size, 1);
  assert.equal([...live][0].route.bus.gain, gains[0]);
});

test("the four-voice limit preserves a delivery under traffic, even without panning", async t => {
  const { live, gains } = device(t);
  delete AudioContext.prototype.createStereoPanner;
  const sound = new Signal(true);
  await sound.unlock();
  sound.play("speed");
  sound.play("delivery", departures(320));
  assert.deepEqual([...live].map(s => s.buffer.duration), [.168, .194, .235, .49]);
  assert.equal(gains[2].value, 1 / Math.sqrt(2));
  assert.equal([...live].at(-1).route.gain, gains[0]);
  sound.stopVoyage();
  assert.equal(live.size, 1);
});

test("the bridge and review stay opt-in and a scrub never replays a passage", async t => {
  const { live, stats, advance, buffers } = device(t);
  const sound = new Signal();
  await sound.unlock();
  for (const name of ["bridge", "review", "scrub", "redo"]) sound.play(name);
  assert.equal(stats.contexts, 0);
  await sound.setVolume("effects", 60);
  sound.play("bridge");
  sound.play("review");
  sound.play("redo", { x: 5, boat: "A" });
  sound.play("scrub", departures(320));
  assert.deepEqual([...live].map(s => s.buffer.duration), [.319, .254, .136, .078]);
  const scrub = [...live].at(-1);
  assert.ok(scrub.route.pan.value > 0);
  assert.equal(scrub.route.pan.ramp, undefined);
  assert.equal(scrub.at, 0);
  for (const source of [...live]) source.end();
  advance(.05);
  for (let i = 0; i < 100; i++) sound.play("scrub", departures(320));
  assert.equal(live.size, 0);
  advance(.03);
  sound.play("scrub", departures(320));
  assert.equal(live.size, 1);
  assert.equal(buffers.length, 4);
  sound.silence();
  await sound.resume();
  assert.equal(live.size, 0);
});

test("all campaign, storm, return and beacon hulls stay audible at both speeds under the four-voice limit", async t => {
  const { live, advance, stats, panners, gains } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  const plans = new Map(catalog.levels.map(r => [r.id, r.replay]));
  const routes = levels.map(level => ({ level, plan: plans.get(level.id), reward: "win" }));
  storms.forEach((task, i) => routes.push({
    level: stormLevel(task), plan: stormReplay(task).plan,
    reward: i === storms.length - 1 ? "allClear" : "beacon",
  }));
  returns.forEach((task, i) => routes.push({
    level: returnLevel(task), plan: returnReplay(task).plan,
    reward: i === returns.length - 1 ? "homecoming" : "welcome",
  }));
  beacons.forEach((level, i) => routes.push({
    level, plan: beaconPlays[i], reward: i === beacons.length - 1 ? "allClear" : "beacon",
  }));
  let now = 0;
  for (const speed of [1, 2]) {
    for (const { level, plan, reward } of routes) {
      const { frames, status } = simulate(level, plan);
      assert.equal(status, "won", level.id);
      sound.stopVoyage();
      sound.play("start");
      for (const { tick, hulls } of frames.slice(1)) {
        advance(.43 / speed);
        now += .43 / speed;
        // Emulate the browser's natural end events between ticks. A
        // previously struck bell can still occupy a voice at 2x.
        for (const s of [...live]) {
          const end = s.playbackRate.ramp?.at ?? s.at + s.buffer.duration / s.playbackRate.value;
          if (end <= now) s.end();
        }
        const point = passageSound(level, frames, tick, 320 / speed);
        point.motion.started = performance.now() + 1000;
        const arrival = level.exact ? "beacon" : "delivery";
        const cue = tick === frames.length - 1 ? reward : point.motion.pickup ? "exchange"
          : hulls.some(h => h.arrived === tick) ? arrival : "step";
        sound.play(cue, point);
        const movers = hulls.filter((h, i) => !h.port || h.port !== frames[tick - 1].hulls[i].port);
        const name = level.id + "/" + tick + " at " + speed + "x (" + reward + ")";
        assert.equal([...live].filter(s => s.playbackRate.ramp).length, movers.length, name);
        assert.ok(live.size <= 4, name);
        const arrivals = hulls.filter(h => h.arrived === tick);
        assert.equal(point.motion.finished, tick === frames.length - 1, name);
        if (!arrivals.length) continue;
        const strikes = [...live].filter(s => !s.playbackRate.ramp && s.at >= now);
        assert.equal(strikes.length, point.motion.pickup ? 2 : 1, name);
        const centre = arrivals.reduce((sum, h) =>
          sum + level.ports.find(p => p.id === h.port).xy[0], 0) / arrivals.length;
        const pan = x => .68 * (x - 50) / 50;
        assert.ok(Math.abs(strikes.at(-1).route.pan.value - pan(centre)) < 1e-6, name);
        const mark = strikes.at(-1);
        const path = mark.route.pan.path;
        if (arrivals.length > 1 && tick === frames.length - 1) {
          const rate = mark.playbackRate.value;
          const hit = now + .98 * .32 / speed;
          assert.equal(path.length, arrivals.length * 2 + 2, name);
          assert.equal(path.at(-1).to, mark.route.pan.value, name);
          for (const [i, h] of arrivals.entries()) {
            const x = level.ports.find(p => p.id === h.port).xy[0];
            const reply = path[1 + 2 * i];
            assert.ok(Math.abs(reply.to - pan(x)) < 1e-6, name);
            assert.ok(Math.abs((reply.at - hit) * rate - (.22 + i * .16)) < 1e-6, name);
          }
        } else assert.equal(path.length, 0, name);
        if (point.motion.pickup) {
          const [clasp] = strikes;
          assert.equal(clasp.buffer.duration, .36, name);
          assert.ok(Math.abs(clasp.route.pan.value - pan(point.fromX)) < 1e-6, name);
          const hit = clasp.at + (.042 - clasp.offset) / clasp.playbackRate.value;
          assert.ok(Math.abs(hit - now - .34 * .32 / speed) < 1e-6, name);
        }
      }
    }
  }
  sound.stopVoyage();
  assert.equal(live.size, 0);
  assert.equal(stats.contexts, 1);
  assert.equal(panners.length, 4);
  assert.equal(gains.length, 3);
});

test("storm surf is balanced, seamless and has a diffuse low rumble without impulse peaks", async t => {
  const { stats, loops, buffers } = device(t);
  const sound = new Signal(false, true);
  sound.scene(8);
  await sound.resume();
  sound.play("watch");
  assert.equal(stats.contexts, 0);
  await sound.unlock();
  assert.deepEqual(loops().map(s => s.buffer.duration), [11.3, 15.7]);
  const [, left, right] = buffers;
  const { rate } = loops()[1].buffer;
  const energy = [];
  for (const pcm of [left, right]) {
    let low = 0, thunder = 0, reference = 0, sum = 0, maxJump = 0;
    for (let i = 0; i < pcm.length; i++) {
      // Monitor the bass on either side of the pressure front.
      low += .035 * (pcm[i] - low);
      const at = i / rate;
      if (at >= 5 && at < 7) thunder += low * low;
      if (at >= 9 && at < 11) reference += low * low;
      if (i) maxJump = Math.max(maxJump, Math.abs(pcm[i] - pcm[i-1]));
      sum += pcm[i] ** 2;
    }
    assert.equal(pcm[0], 0);
    assert.equal(pcm.at(-1), 0);
    assert.ok(maxJump < .06, maxJump);
    assert.ok(thunder > 2 * reference && thunder < 12 * reference, thunder / reference);
    for (let from = 0; from + rate <= pcm.length; from += rate / 4) {
      const power = pcm.subarray(from, from + rate).reduce((n, x) => n + x * x, 0) / rate;
      assert.ok(10 * Math.log10(power) < -36);
    }
    energy.push(sum);
  }
  const dot = left.reduce((n, x, i) => n + x * right[i], 0);
  assert.ok(Math.abs(dot / Math.sqrt(energy[0] * energy[1])) < .25);
  assert.ok(Math.abs(10 * Math.log10(energy[0] / energy[1])) < 1);
});

test("entering and leaving a storm reuses the last coast across fades, pause and mute", async t => {
  const { live, loops, stats, buffers, gains, advance } = device(t);
  const sound = new Signal(true, true);
  sound.scene(5);
  await sound.unlock();
  const [swell, home] = loops();
  sound.scene(8);
  const storm = loops().at(-1);
  assert.equal(storm.buffer.duration, 15.7);
  for (let i = 0; i < 32; i++) {
    sound.scene(8);
    sound.scene(5);
    advance(.7);
    advance(.7);
    assert.equal(loops().length, 2);
    assert.equal(loops()[0], swell);
    assert.equal(loops()[1].buffer, home.buffer);
  }
  sound.scene(8);
  sound.silence();
  assert.equal(live.size, 0);
  advance(7);
  await sound.resume();
  assert.equal(loops()[1].buffer, storm.buffer);
  await sound.setVolume("sea", 0);
  sound.scene(5);
  assert.equal(live.size, 0);
  await sound.toggleAmbient();
  assert.equal(loops()[1].buffer, home.buffer);
  assert.equal(buffers.length, 5);
  assert.equal(gains.length, 5);
  assert.equal(stats.contexts, 1);
});

test("lighting a beacon or completing a watch always leaves room for the final contact", async t => {
  const { live } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (const [cue, length] of [["beacon", .809], ["allClear", 1.234]]) {
    sound.play("watch");
    sound.play("patrol");
    sound.play("speed");
    sound.play("paper");
    assert.equal(live.size, 4);
    sound.play(cue, departures(320));
    assert.equal(live.size, 4);
    const finish = [...live].at(-1);
    assert.equal(finish.buffer.duration, length);
    assert.equal(finish.at, .98 * .32);
    sound.stopVoyage();
    assert.equal(live.size, 0);
  }
});

test("the evening launch travels across the jetty with no abrupt edges or dominant ear", async t => {
  const { buffers, loops } = device(t);
  const sound = new Signal(false, true);
  sound.scene(9);
  await sound.unlock();
  assert.deepEqual(loops().map(source => source.buffer.duration), [11.3, 13.7]);
  const { rate } = loops()[1].buffer;
  const [, left, right] = buffers;
  function analyse(pcm) {
    let low = 0, before = 0, after = 0, energy = 0, jump = 0;
    for (let i = 0; i < pcm.length; i++) {
      low += .11 * (pcm[i] - low);
      if (i >= 3 * rate && i < 4 * rate) before += low * low;
      if (i >= 5 * rate && i < 6 * rate) after += low * low;
      energy += pcm[i] * pcm[i];
      if (i) jump = Math.max(jump, Math.abs(pcm[i] - pcm[i - 1]));
    }
    assert.ok(jump < .04);
    return { before, after, energy };
  }
  const a = analyse(left), b = analyse(right);
  assert.ok(a.before > 1.4 * b.before && b.after > 1.4 * a.after);
  assert.ok(Math.abs(10 * Math.log10(a.energy / b.energy)) < 1);
  const dot = left.reduce((sum, x, i) => sum + x * right[i], 0);
  assert.ok(Math.abs(dot / Math.sqrt(a.energy * b.energy)) < .25);
});

test("four long rewards stay hot independently of the waves, common win and controls", async t => {
  const { live, loops, advance, buffers } = device(t);
  const sound = new Signal(true, true);
  await sound.unlock();
  function play(cue) {
    advance(.2);
    sound.play(cue);
    const effect = [...live].find(s => !s.loop);
    effect.end();
    return effect.buffer;
  }
  const chart = play("chartbook"), win = play("win");
  const first = play("welcome"), second = play("homecoming");
  play("beacon");
  play("allClear");
  assert.equal(play("welcome"), first); // Promote the oldest.
  const initialSea = loops()[1].buffer;
  const count = buffers.length;
  play("souvenir");
  assert.equal(play("chartbook"), chart);
  assert.equal(play("win"), win);
  assert.equal(play("welcome"), first);
  assert.equal(buffers.length, count + 1);
  const regenerated = play("homecoming");
  assert.notEqual(regenerated, second);
  assert.deepEqual(regenerated.pcm, second.pcm);
  assert.equal(buffers.length, count + 2);
  for (const scene of [8, 9, 0]) {
    sound.scene(scene);
    advance(.7);
  }
  assert.equal(loops()[1].buffer, initialSea);
  assert.equal(play("homecoming"), regenerated);
});

test("the return envelope starts before landfall so the wooden flap lands on both speeds", async t => {
  const { live } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (const ms of [320, 160]) {
    for (const [cue, length] of [["welcome", .823], ["homecoming", 1.263]]) {
      for (const control of ["doorstep", "postbag", "chartbook", "select"]) sound.play(control);
      assert.equal(live.size, 4);
      sound.play(cue, crossing(ms, "sail"));
      assert.equal(live.size, 2);
      const [wake, letter] = live;
      assert.equal(wake.playbackRate.ramp.at, ms / 1000);
      assert.equal(letter.buffer.duration, length);
      assert.ok(letter.route.pan.value > 0);
      assert.ok(Math.abs(letter.at + .097 / letter.playbackRate.value - .98 * ms / 1000) < .0001);
      sound.stopVoyage();
      assert.equal(live.size, 0);
    }
  }
});

test("holding a picker key leaves voices for the launch and a hull", async t => {
  const { live, advance } = device(t);
  const sound = new Signal(true);
  await sound.unlock();
  for (const cue of ["contract", "leaf", "patrol", "postbag"]) {
    // Repeated input every 25 ms within a page turn must not stack more
    // than two copies of the same sound.
    for (let i = 0; i < 8; i++) {
      sound.play(cue);
      advance(.025);
    }
    assert.equal(live.size, 2);
    sound.play("start");
    sound.play("step", crossing(320));
    assert.equal(live.size, 4);
    for (const source of [...live]) source.end();
  }
});

test("soundings keep a clear mono rhythm for risk even when the map cannot pan", async t => {
  const { live, advance, buffers, stats } = device(t);
  delete AudioContext.prototype.createStereoPanner;
  const sound = new Signal(true);
  for (const cue of ["sounding", "bearing", "shoal", "passage"]) sound.play(cue);
  assert.equal(stats.contexts, 0);
  await sound.unlock();
  function play(cue, ms) {
    advance(.5);
    sound.play(cue, { x: 12 });
    const [source] = live;
    assert.equal(live.size, 1);
    assert.equal(source.buffer.duration * 1000, ms);
    source.end();
    return source.buffer;
  }
  play("sounding", 347);
  const safe = play("bearing", 141), risk = play("shoal", 173);
  play("passage", 288);
  assert.equal(buffers.length, 4);
  const energy = ({ pcm, rate }, a, b) => pcm.subarray(rate * a / 1000, rate * b / 1000)
    .reduce((n, x) => n + x * x, 0);
  // The safe sound is one onset. Risk has a second, distinct knock,
  // without using increased volume to signal the difference.
  assert.ok(energy(safe, 0, 40) > energy(safe, 82, 122) * 12);
  assert.ok(energy(risk, 82, 122) > energy(risk, 45, 82) * 5);
  const power = b => energy(b, 0, 1000) / b.pcm.length;
  assert.ok(Math.abs(10 * Math.log10(power(safe) / power(risk))) < 1);
});

test("alternating pilot previews share a repeat limit, application never queues behind it", async t => {
  const { live, advance, loops, panners, stats, buffers } = device(t);
  const sound = new Signal(true, true);
  await sound.unlock();
  const sea = loops();
  sound.play("sounding");
  sound.play("bearing", { x: 10, fromX: 95, boat: "B" });
  for (let i = 0; i < 180; i++) {
    advance(.001);
    sound.play(i % 2 ? "bearing" : "shoal", { x: 95 });
  }
  assert.equal(live.size, 4);
  const ping = [...live].at(-1);
  assert.equal(ping.buffer.duration, .141);
  assert.equal(ping.playbackRate.value, 1);
  assert.ok(ping.route.pan.value < 0);
  assert.equal(ping.route.pan.ramp, undefined);
  ping.end();
  advance(.011);
  sound.play("shoal", { x: 95 });
  assert.ok([...live].at(-1).route.pan.value > 0);
  sound.play("passage", { x: 95 });
  sound.play("passage", { x: 95 });
  assert.deepEqual([...live].slice(2).map(s => s.buffer.duration), [.347, .173, .288]);
  await sound.toggle();
  assert.deepEqual([...live], sea);
  sound.play("shoal");
  assert.deepEqual([...live], sea);
  await sound.toggle();
  sound.silence();
  sound.play("bearing");
  assert.equal(live.size, 0);
  await sound.resume();
  assert.equal(live.size, 2);
  assert.equal(loops()[1].buffer, sea[1].buffer);
  assert.equal(stats.contexts, 1);
  assert.equal(panners.length, 2);
  assert.equal(buffers.length, 8);
});

test("departure slots give two quiet taps or one low impact even on mono speakers", async t => {
  const { live, advance, buffers } = device(t);
  delete AudioContext.prototype.createStereoPanner;
  const sound = new Signal(true);
  await sound.unlock();
  const play = (cue, ms) => {
    advance(.25);
    sound.play(cue, { x: 10 });
    const [source] = live;
    assert.equal(live.size, 1);
    const { pcm, duration, sampleRate } = source.buffer;
    assert.equal(duration, ms / 1000);
    const energy = (a, b) => pcm.subarray(a * sampleRate / 1000, b * sampleRate / 1000)
      .reduce((sum, v) => sum + v * v, 0);
    const db = 10 * Math.log10(energy(0, ms) / pcm.length);
    assert.ok(db >= -35 && db <= -32, cue);
    assert.ok(pcm.every(x => Math.abs(x) < .12));
    source.end();
    return { db, first: energy(0, 30), middle: energy(44, 74), last: energy(83, 113) };
  };
  const open = play("fairway", 201), closed = play("mooring", 179);
  assert.ok(Math.min(open.first, open.last) > open.middle * 8);
  assert.ok(closed.middle > Math.max(closed.first, closed.last) * 5);
  assert.ok(Math.abs(open.db - closed.db) < .75);
  assert.equal(buffers.length, 2);
});

test("rapid changes of departure slot share a limit and respect position, mute and sleep", async t => {
  const { live, advance, buffers, gains, stats, panners } = device(t);
  const sound = new Signal(true);
  sound.play("fairway", { x: 12 });
  assert.equal(stats.contexts, 0);
  await sound.unlock();
  await sound.setVolume("effects", 40);
  for (const boat of ["A", "B", "C"]) {
    for (let i = 0; i < 8; i++) {
      const x = i % 2 ? 95 : 5;
      sound.play(i % 2 ? "mooring" : "fairway", { x, fromX: 50, boat });
      const [voice] = live;
      assert.equal(voice.route.bus.gain, gains[0]);
      assert.equal(gains[0].value, .4 ** 1.5);
      assert.ok(Math.abs(voice.route.pan.value - .68 * (x - 50) / 50) < 1e-6);
      assert.equal(voice.route.pan.ramp, undefined);
      assert.ok(voice.buffer.duration / voice.playbackRate.value < .25);
      voice.end();
      for (let j = 0; j < 249; j++) {
        advance(.001);
        sound.play(j % 2 ? "fairway" : "mooring", { x });
      }
      assert.equal(live.size, 0);
      advance(.002);
    }
  }
  assert.equal(buffers.length, 2);
  assert.equal(panners.length, 1);
  sound.play("mooring", { x: 6 });
  sound.play("bearing", { x: 94 });
  assert.equal(live.size, 2);
  await sound.setVolume("effects", 0);
  sound.play("fairway");
  assert.equal(live.size, 0);
  await sound.toggle();
  sound.play("fairway");
  assert.equal(live.size, 2);
  sound.silence();
  sound.play("mooring");
  await sound.resume();
  assert.equal(live.size, 0);
  assert.equal(stats.contexts, 1);
});

test("distant details across all ten shores need no extra sources or gain stages over time", async t => {
  const { loops, live, gains, panners, advance, buffers } = device(t);
  const sound = new Signal(false, true);
  await sound.unlock();
  const [swell] = loops();
  for (let i = 0; i < scenes.length; i++) {
    sound.scene(i);
    advance(.7);
    const [, layer] = loops();
    const [left, right] = [0, 1].map(ch => layer.buffer.getChannelData(ch));
    let a = 0, b = 0, dot = 0, jump = 0;
    for (let j = 1; j < left.length; j++) {
      a += left[j] ** 2;
      b += right[j] ** 2;
      dot += left[j] * right[j];
      jump = Math.max(jump, Math.abs(left[j] - left[j - 1]), Math.abs(right[j] - right[j - 1]));
    }
    const label = scenes[i].sample;
    assert.ok(Math.abs(10 * Math.log10(a / b)) < 1.6, label);
    assert.ok(Math.abs(dot / Math.sqrt(a * b)) < .2, label);
    assert.ok(jump < .065, label);
    for (let n = 0; n < 120; n++) {
      advance(1);
      sound.scene(i);
      sound.play("step");
    }
    assert.deepEqual([...live], [swell, layer]);
    assert.equal(buffers.length, 1 + 2 * (i + 1));
  }
  assert.equal(gains.length, 5);
  assert.equal(panners.length, 0);
  sound.silence();
  assert.equal(live.size, 0);
});
