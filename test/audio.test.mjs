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
  const live = new Set(), buffers = [];
  const stats = { contexts: 0, resumes: 0, suspends: 0 };
  globalThis.AudioContext = class {
    constructor() { stats.contexts++; }
    state = "suspended";
    async resume() {
      stats.resumes++;
      this.state = "running";
      await permission();
    }
    async suspend() {
      stats.suspends++;
      this.state = "suspended";
    }
    createBuffer(channels, length, rate) {
      assert.equal(channels, 1);
      const pcm = new Float32Array(length);
      buffers.push(pcm);
      return { rate, pcm, getChannelData: () => pcm };
    }
    createBufferSource() {
      return {
        playbackRate: { value: 1 },
        connect() { this.connected = true; },
        disconnect() { this.connected = false; },
        start() {
          assert.ok(this.connected);
          live.add(this);
        },
        stop() {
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
  return { live, stats, buffers, loops: () => [...live].filter(s => s.loop) };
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
  assert.equal(buffers.length, 3);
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
  const { live, buffers, loops } = device(t);
  const sound = new Signal(true, true);
  await sound.unlock();
  const effects = new Set();
  for (const cue of ["select", "paper", "start", "step", "exchange",
                     "delivery", "win", "error", "rewind"]) {
    sound.play(cue);
    const effect = [...live].find(s => !s.loop);
    effects.add(effect.buffer.pcm);
    effect.end();
  }
  assert.equal(effects.size, 9);
  assert.equal(buffers.length, 11);
  assert.ok(buffers.reduce((n, pcm) => n + pcm.byteLength, 0) < 1_300_000);
  function peak(pcm) {
    assert.equal(pcm[0], 0);
    assert.equal(pcm.at(-1), 0);
    const value = pcm.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    assert.ok(value > 0.01 && Number.isFinite(value));
    return value;
  }
  const worst = 4 * Math.max(...[...effects].map(peak)) +
    loops().reduce((sum, s) => sum + peak(s.buffer.pcm), 0);
  assert.ok(worst < 1);
  for (let i = 0; i < 20; i++) sound.play("step");
  assert.equal(live.size, 6);
  sound.play("win");
  assert.equal(live.size, 3);
  assert.equal(buffers.length, 11);
});

test("failure to resume leaves the board usable and silent", async t => {
  const { live } = device(t, () => Promise.reject(new Error("audio blocked")));
  const sound = new Signal();
  assert.equal(await sound.toggle(), false);
  assert.equal(await sound.toggleAmbient(), false);
  sound.play("delivery");
  assert.equal(live.size, 0);
});
