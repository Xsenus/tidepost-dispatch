import assert from "node:assert/strict";
import test from "node:test";
import catalog from "../qa/catalog.json" with { type: "json" };
import { levels } from "../src/levels.ts";
import { simulate } from "../src/core.ts";
import { passageSound } from "../src/position.ts";
import { races } from "../src/unison.ts";
import { raceProof } from "../qa/unison-plans.mjs";

test("map sounds follow the active hull on every contract, including handoffs and long crossings", () => {
  const plans = new Map(catalog.levels.map(({ id, replay }) => [id, replay]));
  let passages = 0, holds = 0, handoffs = 0, crossings = 0, triples = 0;
  for (const level of levels) {
    const plan = plans.get(level.id);
    const { frames } = simulate(level, plan);
    const ports = new Map(level.ports.map(({ id, xy }) => [id, xy[0]]));
    assert.equal(passageSound(level, frames, 0), undefined);
    for (const { tick, hulls } of frames.slice(1)) {
      const name = level.id + "/" + tick;
      const before = frames[tick - 1].hulls;
      const point = passageSound(level, frames, tick);
      const timed = passageSound(level, frames, tick, 160);
      assert.equal(timed.motion.ms, 160);
      const movers = hulls.filter((h, i) => !h.port || h.port !== before[i].port);
      if (!movers.length) {
        assert.equal(point, undefined, name);
        assert.equal(timed.motion.phase, "hold", name);
        holds++;
        continue;
      }
      passages++;
      assert.ok(movers.some(h => h.id === point.boat), name);
      assert.equal(timed.motion.phase, before.find(b => b.id === point.boat).port ? "launch" : "sail", name);
      const receivers = level.boats.filter(b => b.from && plan[b.id].findIndex(Boolean) === tick - 1);
      assert.equal(timed.motion.pickup, !!receivers.length, name);
      const companions = timed.motion.together ?? [];
      const group = [timed, ...companions];
      assert.deepEqual(group.map(p => p.boat).sort(), movers.map(h => h.id).sort(), name);
      if (group.length === 3) triples++;
      for (const p of companions) {
        const old = before.find(b => b.id === p.boat);
        const now = hulls.find(b => b.id === p.boat);
        assert.equal(p.phase, old.port ? "launch" : "sail", name);
        assert.equal(p.pickup, receivers.some(b => b.id === p.boat), name);
        assert.equal(p.arriving, now.arrived === tick, name);
        if (old.port) assert.equal(p.fromX, ports.get(old.port), name);
        if (now.port) assert.equal(p.x, ports.get(now.port), name);
      }
      if (receivers.length) {
        assert.ok(receivers.some(b => b.id === point.boat), name);
        handoffs++;
      } else if (hulls.some(h => h.arrived === tick)) {
        assert.ok(hulls.some(h => h.id === point.boat && h.arrived === tick), name);
      }
      // Derive the expected horizontal position from the actual frames at
      // departure and arrival, independently of the lane interpolation code.
      for (const [t, x] of [[tick - 1, point.fromX], [tick, point.x]]) {
        assert.ok(x >= 0 && x <= 100, name);
        const port = n => frames[n].hulls.find(h => h.id === point.boat).port;
        if (port(t)) assert.equal(x, ports.get(port(t)), name);
        else {
          let from = t - 1, to = t + 1;
          while (!port(from)) from--;
          while (!port(to)) to++;
          const a = ports.get(port(from)), b = ports.get(port(to));
          assert.ok(Math.abs(x - (a + (b - a) * (t - from) / (to - from))) < 1e-6, name);
          crossings++;
        }
      }
    }
  }
  assert.ok(passages > 0 && holds > 0 && handoffs > 0 && crossings > 0 && triples > 0);
});

test("each pennant finish locates every wake at the correct destination", () => {
  for (const race of races) {
    const level = levels[race.index];
    const { frames } = simulate(level, raceProof(race).win);
    const point = passageSound(level, frames, frames.at(-1).tick, 320);
    const fleet = [point, ...point.motion.together];
    assert.equal(fleet.length, level.boats.length, level.id);
    for (const boat of level.boats) {
      const arrival = fleet.find(p => p.boat === boat.id);
      const pier = level.ports.find(p => p.id === boat.goal);
      assert.equal(arrival.x, pier.xy[0], level.id);
    }
  }
});
