import type { Level, Run } from "./core.ts";

export interface Crossing {
  ms: number;
  started: number;
  phase: "hold" | "launch" | "sail";
  pickup: boolean;
  /** Additional hulls that dock on the same tick as this one. */
  together?: { x: number; fromX: number; boat: string }[];
}

// Prefer the handoff or the delivery when more than one boat is moving.
// The optional clock belongs to the visual transition, not the entire tick.
export function passageSound(level: Level, frames: Run["frames"], tick: number, ms?: number) {
  if (!tick || !frames[tick]) return;
  const now = frames[tick].hulls;
  const before = frames[tick - 1].hulls;
  const receiver = now.findIndex((h, i) => level.boats[i].from && !before[i].eta && h.eta);
  const delivery = now.findIndex(h => h.arrived === tick);
  const active = receiver >= 0 ? receiver : delivery >= 0 ? delivery :
    now.findIndex((h, i) => h.port !== before[i].port || !h.port);
  const motion: Crossing | undefined = ms === undefined ? undefined : {
    ms, started: performance.now(), pickup: receiver >= 0,
    phase: active < 0 ? "hold" : before[active].port ? "launch" : "sail",
  };
  if (active < 0) return motion && { x: 50, motion };
  const x = (id: string) => level.ports.find(p => p.id === id)!.xy[0];
  const xAt = (i: number, t: number) => {
    const h = frames[t].hulls[i];
    if (h.port) return x(h.port);
    const lane = level.lanes[h.lane];
    const origin = lane.a === h.dest ? lane.b : lane.a;
    return x(h.dest) + (x(origin) - x(h.dest)) * (h.eta - t) / lane.length;
  };
  const point = (i: number) => ({ boat: now[i].id, fromX: xAt(i, tick - 1), x: xAt(i, tick) });
  if (motion && now[active].arrived === tick) {
    now.forEach((h, i) => {
      if (i !== active && h.arrived === tick) (motion.together ??= []).push(point(i));
    });
  }
  return { ...point(active), motion };
}
