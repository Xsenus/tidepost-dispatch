import { simulate, type Level, type Plan, type Run } from "./core.ts";
import { canSail, latestArrival } from "./planning.ts";

export type Passage = { boat: string; from: string; to: string; start: number; end: number };

// Frames show the start of a tick. A one-tick crossing never has a hull
// mid-channel, so read accepted departures, including the entire interval
// of a long crossing that is still underway when a later order fails.
export function bookings(level: Level, plan: Plan, run: Run, lane: number) {
  const { a, b, length } = level.lanes[lane];
  const busy = Array<Passage | undefined>(level.horizon);
  for (let t = 0; t + 1 < run.frames.length; t++) {
    for (const h of run.frames[t].hulls) {
      const to = plan[h.id][t];
      if (!(h.port === a && to === b || h.port === b && to === a)) continue;
      const trip = { boat: h.id, from: h.port, to, start: t, end: t + length };
      busy.fill(trip, t, trip.end);
    }
  }
  return busy;
}

export function traffic(level: Level, plan: Plan, run: Run, lane: number, active: string) {
  const channel = level.lanes[lane];
  const { a, b, length } = channel;
  const busy = bookings(level, plan, run, lane);
  const i = level.boats.findIndex(h => h.id === active);
  const ship = level.boats[i];
  const { frames, problem } = run;
  const row = plan[active];
  const trial = { ...plan, [active]: [...row] };
  const limits = latestArrival(level, i);
  return Array.from({length: level.horizon}, (_, tick) => {
    const trip = busy[tick];
    const h = frames[tick]?.hulls[i];
    const to = h?.port === a ? b : h?.port === b ? a : "";
    const eta = tick + length;
    const conflict = problem?.tick === tick && problem.lane === lane && problem.code === "collision";
    const claimed = trip?.boat === active && trip.start === tick;
    // Suggest only empty cells. A selection changes the forecast, never a
    // command. Check through landing, including orders issued after launch.
    let fits = false;
    if (to && !row[tick] && h.arrived === null && !conflict && !trip &&
        canSail(channel, level.period, tick) && eta <= (limits.get(to) ?? -1) && (!level.exact || to !== ship.goal || eta === ship.due)) {
      trial[active][tick] = to;
      const landing = simulate(level, trial, eta).frames[eta];
      trial[active][tick] = "";
      fits = landing?.hulls[i].port === to && landing.hulls[i].eta === eta;
    }
    const later = !trip && to && !row[tick] && h.arrived === null && !fits
      ? busy.slice(tick + 1, eta).find(p => p && p.boat !== active) : undefined;
    const state = conflict ? "conflict" : claimed ? "planned" : trip ? "busy" :
      !h ? "unknown" : fits ? "free" : later ? "crossing" : "idle";
    return { tick, trip, later, state, to };
  });
}
