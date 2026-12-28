import assert from "node:assert/strict";
import test from "node:test";
import { Music } from "../src/music.ts";

function media(t, start = () => Promise.resolve()) {
  const original = globalThis.Audio;
  t.after(() => {
    if (original === undefined) delete globalThis.Audio;
    else globalThis.Audio = original;
  });
  const players = [];
  globalThis.Audio = class {
    paused = true;
    starts = 0;
    constructor() { players.push(this); }
    play() {
      this.starts++;
      this.paused = false;
      return start();
    }
    pause() { this.paused = true; }
  };
  return players;
}

function store(initial) {
  const values = new Map([["tidepost.music.v1", initial]]);
  return {
    getItem: name => values.get(name) ?? null,
    setItem: (name, value) => values.set(name, value),
  };
}

test("no music download until opt-in, including after restoring preferences", async t => {
  const players = media(t);
  const storage = store('{"enabled":true,"level":101}');
  const track = new Music("harbor.mp3", storage);
  track.unlock();
  track.resume();
  assert.equal(players.length, 0);
  assert.equal(track.level, 24);
  track.setVolume(25);
  track.save();
  await Promise.resolve();
  const [player] = players;
  assert.equal(player.volume, .125);
  assert.equal(player.loop, true);
  assert.equal(player.preload, "none");
  assert.equal(player.src, "harbor.mp3");
  const restored = new Music("harbor.mp3", storage);
  assert.ok(restored.enabled);
  assert.equal(restored.level, 25);
  restored.resume();
  assert.equal(players.length, 1);
  restored.unlock();
  assert.equal(players.length, 2);
  assert.equal(storage.getItem("tidepost.mix.v1"), null);
});

test("30 host pauses, duplicate notifications and live volume edits reuse one loop", async t => {
  const players = media(t);
  const track = new Music("harbor.mp3");
  track.setVolume(22);
  await Promise.resolve();
  const [player] = players;
  for (let i = 0; i < 30; i++) {
    track.setVolume(20 + i);
    player.currentTime = i + .25;
    track.silence();
    track.silence();
    track.unlock();
    assert.ok(player.paused);
    track.resume();
    track.resume();
    track.unlock();
    await Promise.resolve();
    assert.equal(player.currentTime, i + .25);
    assert.equal(player.starts, i + 2);
    assert.ok(!player.paused);
  }
  track.setVolume(0);
  track.silence();
  track.resume();
  track.unlock();
  assert.equal(track.level, 49);
  assert.ok(player.paused);
  assert.equal(players.length, 1);
});

test("a late play resolution never resumes a muted or hidden page", async t => {
  const pending = Promise.withResolvers();
  const players = media(t, () => pending.promise);
  const track = new Music("harbor.mp3");
  track.setVolume(24);
  track.silence();
  players[0].paused = false;
  pending.resolve();
  await Promise.resolve();
  assert.ok(players[0].paused);
  assert.equal(players[0].starts, 1);
});

test("an aborted pre-pause play cannot invalidate a later successful resume", async t => {
  const pending = Promise.withResolvers();
  let first = true;
  const players = media(t, () => {
    if (!first) return Promise.resolve();
    first = false;
    return pending.promise;
  });
  const track = new Music("harbor.mp3");
  track.setVolume(24);
  track.silence();
  track.resume();
  pending.reject(new Error("interrupted by pause"));
  await Promise.resolve();
  assert.ok(track.enabled);
  assert.equal(track.message, "");
  assert.equal(players.length, 1);
  assert.equal(players[0].starts, 2);
  assert.ok(!players[0].paused);
});

test("denied playback is silent until an explicit retry even with storage unavailable", async t => {
  let denied = true;
  const players = media(t, () => denied ? Promise.reject(new Error("blocked")) : Promise.resolve());
  const fail = () => { throw Error("storage unavailable"); };
  const track = new Music("harbor.mp3", { getItem: fail, setItem: fail });
  track.setVolume(20);
  track.save();
  await Promise.resolve();
  assert.ok(!track.enabled && players[0].paused);
  assert.match(track.message, /Не удалось/);
  track.unlock();
  track.resume();
  assert.equal(players.length, 1);
  denied = false;
  track.setVolume(track.level);
  await Promise.resolve();
  assert.ok(track.enabled && !players[1].paused);
  players[1].onerror();
  assert.ok(!track.enabled && players[1].paused);
});
