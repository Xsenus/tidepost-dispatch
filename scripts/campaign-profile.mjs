import { simulate, empty } from "../src/core.ts";

/**
 * Offline curation metric, not a release acceptance gate. A solution stops each
 * boat on first delivery and has a simple route (no retry loops). Plans that
 * only vary by waits count as schedules, not independent route families.
 */
export function profile(level, budget = 100_000, collectRoutes) {
  let examined = 0;
  const spend = () => {
    if (++examined > budget) throw Error("curation budget " + level.id);
  };
  const lookup = new Map(level.boats.map((b, i) => [b.id, i]));
  const choices = level.boats.map((boat) => {
    const out = [];
    function visit(place, t, route, moves, occupied, taken) {
      spend();
      if (place === boat.goal) {
        out.push({ route, moves, occupied, t, wait: t - taken });
        return;
      }
      if (t >= boat.due) return;
      visit(place, t + 1, route, moves, occupied, taken);
      for (const [i, lane] of level.lanes.entries()) {
        const dest =
          lane.a === place ? lane.b : lane.b === place ? lane.a : null;
        if (!dest || route.includes(dest) || t + lane.length > boat.due)
          continue;
        if (
          Array.from(
            { length: lane.length },
            (_, offset) => (t + offset) % level.period,
          ).some((phase) => !lane.phases.includes(phase))
        )
          continue;
        visit(
          dest,
          t + lane.length,
          [...route, dest],
          [...moves, [t, dest]],
          [...occupied, [i, t, t + lane.length]],
          taken + lane.length,
        );
      }
    }
    visit(boat.start, 0, [boat.start], [], [], 0);
    return out;
  });
  const rows = new Map();
  let schedules = 0,
    handoffRejected = 0,
    collisionRejected = 0;
  let minimumIdle = Infinity,
    fastest = Infinity,
    slowest = 0;
  function join(selected) {
    spend();
    if (selected.length < choices.length) {
      for (const next of choices[selected.length]) join([...selected, next]);
      return;
    }
    if (
      level.boats.some(
        (boat, i) =>
          boat.from &&
          selected[i].moves[0][0] <= selected[lookup.get(boat.from)].t,
      )
    ) {
      handoffRejected++;
      return;
    }
    if (
      selected.some((x, i) =>
        selected
          .slice(0, i)
          .some((prev) =>
            prev.occupied.some(([a, s, t]) =>
              x.occupied.some(([b, u, v]) => a === b && u < t && s < v),
            ),
          ),
      )
    ) {
      collisionRejected++;
      return;
    }
    const plan = empty(level);
    const paths = selected.map((x, i) => [level.boats[i].id, x.route]);
    for (const [i, boat] of level.boats.entries())
      for (const [t, dest] of selected[i].moves) plan[boat.id][t] = dest;
    const replay = simulate(level, plan);
    const arrival = Math.max(...selected.map((x) => x.t));
    if (replay.status !== "won" || replay.frames.at(-1).tick !== arrival)
      throw Error("curation replay mismatch " + level.id);
    schedules++;
    const idle = selected.reduce((sum, x) => sum + x.wait, 0);
    minimumIdle = Math.min(minimumIdle, idle);
    fastest = Math.min(fastest, arrival);
    slowest = Math.max(slowest, arrival);
    const key = JSON.stringify(paths),
      prior = rows.get(key);
    if (
      !prior ||
      prior.finish > arrival ||
      (prior.finish === arrival && prior.idle > idle)
    )
      rows.set(key, { finish: arrival, idle, paths, plan });
  }
  join([]);
  if (!schedules) throw Error("no simple-route winning plan " + level.id);
  if (collectRoutes) collectRoutes([...rows.values()].map((row) => row.paths));
  return {
    id: level.id,
    schedules,
    routeFamilies: rows.size,
    minTotalIdleBeforeDelivery: minimumIdle,
    fastestFinish: fastest,
    slowestFinish: slowest,
    collisionRejected,
    handoffRejected,
    examined,
    representatives: [...rows.values()]
      .sort((a, b) => a.finish - b.finish || a.idle - b.idle)
      .slice(0, 4),
  };
}
