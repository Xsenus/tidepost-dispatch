import type { Level, Run } from "./core.ts";

// A handoff, arrival or active sailing boat locates the cue. In a long
// crossing interpolate the position at the actual tick of the simulation.
export function passageSound(level: Level, frames: Run["frames"], tick: number) {
  if (!tick || !frames[tick]) return;
  const ar = frames[tick].hulls;
  const before = frames[tick-1].hulls;
  const target = ar.findIndex((h,i) => level.boats[i].from && !before[i].eta && h.eta);
  const arrival = ar.findIndex(h => h.arrived === tick);
  const i = target >= 0 ? target : arrival >= 0 ? arrival :
    ar.findIndex((h,i) => h.port !== before[i].port || !h.port);
  if (i < 0) return;
  const xAt = (t: number) => {
    const h = frames[t].hulls[i];
    const x = (id: string) => level.ports.find(p => p.id === id)!.xy[0];
    if (h.port) return x(h.port);
    const lane = level.lanes[h.lane];
    const origin = lane.a === h.dest ? lane.b : lane.a;
    return x(h.dest) + (x(origin) - x(h.dest)) * (h.eta - t) / lane.length;
  };
  return { boat: ar[i].id, fromX: xAt(tick-1), x: xAt(tick) };
}
