import { type Level, type Plan, simulate } from "./core.ts";
import { departures } from "./planning.ts";

// Jump to the first open departure after the latest order in a valid prefix.
// Don't wait beyond the first conflict, manufacture commands, or skip a filled cell.
export function fleetForecast(level: Level, draft: Plan) {
  const { frames, problem } = simulate(level, draft);
  return level.boats.map((boat, i) => {
    const id = boat.id;
    const arrival = frames.at(-1)!.hulls[i].arrived;
    let tick = 0;
    if (arrival === null) {
      for (const f of frames) {
        if (f.tick >= boat.due) break;
        if (draft[id][f.tick]) tick = f.tick;
      }
      // Prefer continuing the route over an immediate return to a port
      // we just left. All legal choices remain available on the chart.
      const visited = new Set([boat.start, ...draft[id].slice(0, tick + 1)]);
      let fallback: number | undefined;
      for (const f of frames) {
        if (f.tick < tick || f.tick >= boat.due) continue;
        if (f.tick === problem?.tick && problem.boats.includes(id)) {
          fallback = f.tick;
          break;
        }
        if (draft[id][f.tick]) continue;
        const options = departures(level, draft, f, id);
        if (options.size) fallback ??= f.tick;
        if (Array.from(options.keys()).some(port => !visited.has(port))) {
          fallback = f.tick;
          break;
        }
      }
      tick = fallback ?? tick;
    }
    return { id, tick, arrival };
  });
}
