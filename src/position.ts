import type { Level, Run } from "./core.ts";

export interface Crossing {
  ms: number;
  started: number;
  phase: "hold" | "launch" | "sail";
  pickup: boolean;
  arriving?: boolean;
  /** All letters have now reached their destination. */
  finished?: boolean;
  /** Other boats in motion, each with its own launch or handoff time. */
  together?: {
    x: number; fromX: number; boat: string;
    phase: "launch" | "sail"; pickup: boolean; arriving: boolean;
  }[];
}

// Prefer the handoff or the delivery when more than one boat is moving.
// The optional clock belongs to the visual transition, not the entire tick.
export function passageSound(level: Level, frames: Run["frames"], tick: number, ms?: number) {
  if (!tick || !frames[tick]) return;
  const now = frames[tick].hulls;
  const before = frames[tick - 1].hulls;
  const pickup = (i: number) => !!level.boats[i].from && !before[i].eta && !!now[i].eta;
  const moving = (i: number) => !now[i].port || before[i].port !== now[i].port;
  const receiver = now.findIndex((_, i) => pickup(i));
  const delivery = now.findIndex(h => h.arrived === tick);
  const active = receiver >= 0 ? receiver : delivery >= 0 ? delivery :
    now.findIndex((_, i) => moving(i));
  const motion: Crossing | undefined = ms === undefined ? undefined : {
    ms, started: performance.now(), pickup: receiver >= 0, arriving: now[active]?.arrived === tick,
    finished: delivery >= 0 && now.every(h => h.arrived !== null),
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
  if (motion) now.forEach((h, i) => {
    if (i === active || !moving(i)) return;
    (motion.together ??= []).push({
      ...point(i), phase: before[i].port ? "launch" : "sail",
      pickup: pickup(i), arriving: h.arrived === tick,
    });
  });
  return { ...point(active), motion };
}
