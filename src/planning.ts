import { simulate, type Level, type Frame, type Plan, type Lane, type Run } from "./core.ts";

export function canSail(lane: Lane, period: number, tick: number) {
  for (let j = 0; j < lane.length; j++)
    if (!lane.phases.includes((tick + j) % period)) return false;
  return true;
}

/** Immediate legal departures, without looking ahead to solve the puzzle.
 * Use the same frame as the chart, including simultaneous arrivals and commands. */
export function departures(level: Level, plan: Plan, frame: Frame, boat: string) {
  const { hulls, tick } = frame;
  const hull = hulls.find(h => h.id === boat)!;
  const contract = level.boats.find(b => b.id === boat)!;
  const result = new Map<string, number>();
  if (!hull.port || hull.arrived !== null || tick >= contract.due) return result;
  if (contract.from) {
    const source = hulls.find(h => h.id === contract.from);
    if (source?.arrived == null || source.arrived >= tick) return result;
  }
  for (const [i, lane] of level.lanes.entries()) {
    const dest = lane.a === hull.port ? lane.b : lane.b === hull.port ? lane.a : "";
    const eta = tick + lane.length;
    if (!dest || eta > contract.due || !canSail(lane, level.period, tick)) continue;
    if (level.exact && dest === contract.goal && eta !== contract.due) continue;
    if (hulls.some(h => h.id !== boat && (
      h.lane === i ||
      (h.port === dest && plan[h.id][tick] === hull.port) ||
      (h.port === hull.port && plan[h.id][tick] === dest)
    ))) continue;
    result.set(dest, eta);
  }
  return result;
}

// A partial simulation stops just before departures at the requested tick.
// A missed deadline and a completed delivery are already known at arrival.
export function atTick(full: Run, cursor: number): Run {
  const last = full.frames.length - 1;
  const tick = Math.max(0, Math.floor(cursor));
  if (tick > last || (tick === last && (!full.problem || full.problem.code === "late"))) return full;
  return { status: "planned", frames: full.frames.slice(0, tick + 1) };
}

/** A map edit previews the next decision without awarding a completion stamp. */
export function forecast(level: Level, plan: Plan, cursor: number, boat: string, full?: Run) {
  const run = full ? atTick(full, cursor) : simulate(level, plan, cursor);
  const frame = run.frames.at(-1)!;
  const options = run.status === "planned" ? departures(level, plan, frame, boat) : new Map<string, number>();
  return { frame, options, problem: run.problem, ready: run.status === "won" };
}
