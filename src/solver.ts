import { empty, type Level, type Plan } from "./core.ts";
interface Itinerary {
  moves: string[];
  intervals: [number, number, number][];
  first: number;
  arrival: number;
  cost: number;
}
/** Enumerate bounded single-hull itineraries, then join closed-open reservations.
 * The catalog takes the first solution in author order. Only a hint requests
 * the closest solution to a draft. Both searches have a hard node budget. */
export function solve(
  l: Level,
  budget = 100_000,
  draft?: Plan,
  minimizeCrossings = false,
  call?: { boat: string; port: string; tick: number },
  simultaneous = false,
): { plan: Plan | null; explored: number } {
  let explored = 0;
  const step = () => {
    if (++explored > budget) throw Error("solver budget");
  };
  const options = l.boats.map((b) => {
    const out: Itinerary[] = [];
    const stop = call?.boat === b.id ? call : undefined;
    // For interactive hints, discard known dead ends. A single boat's ability
    // to reach its goal depends only on port and tick, not on its earlier path.
    // The reference search retains its exact visited-node manifest.
    const deadEnds = draft ? Array.from({ length: b.due }, () => new Set<string>()) : undefined;
    const row = draft?.[b.id];
    function visit(
      port: string,
      t: number,
      m: string[],
      iv: Itinerary["intervals"],
      first: number,
    ) {
      step();
      // Cross the appointed tick only on a real arrival. Pruning before
      // recursion also keeps the dead-end key (port, tick) sufficient.
      if (port === b.goal) {
        if (l.exact && t !== b.due) return;
        if (stop && t < stop.tick) return;
        // Prefer keeping existing commands, then minimize new ones. A changed
        // command costs more than filling every empty slot in the whole plan.
        let cost = 0;
        if (row) {
          const edit = 1 + l.boats.length * l.horizon;
          for (let i = 0; i < m.length; i++)
            if (row[i] !== m[i]) cost += row[i] ? edit : 1;
        }
        // A single additional departure outweighs every possible edit
        // in the entire fleet. Keep the original catalog search unchanged.
        if (minimizeCrossings) {
          const cells = l.boats.length * l.horizon;
          cost += iv.length * (cells * (cells + 1) + 1);
        }
        out.push({ moves: m, intervals: iv, first, arrival: t, cost });
        return;
      }
      if (t >= b.due || deadEnds?.[t].has(port)) return;
      const before = out.length;
      for (let i = 0; i < l.lanes.length; i++) {
        const e = l.lanes[i],
          dst = e.a === port ? e.b : e.b === port ? e.a : null;
        if (!dst || t + e.length > b.due) continue;
        if (stop && t < stop.tick && t + e.length >= stop.tick &&
          (t + e.length !== stop.tick || dst !== stop.port)) continue;
        let open = true;
        for (let k = t; k < t + e.length; k++)
          if (!e.phases.includes(k % l.period)) {
            open = false;
            break;
          }
        if (!open) continue;
        const moves = [...m];
        moves[t] = dst;
        visit(
          dst,
          t + e.length,
          moves,
          [...iv, [i, t, t + e.length]],
          Math.min(first, t),
        );
      }
      if (!stop || t + 1 !== stop.tick) visit(port, t + 1, m, iv, first);
      if (out.length === before) deadEnds?.[t].add(port);
    }
    visit(b.start, 0, Array(l.horizon).fill(""), [], Infinity);
    if (draft || minimizeCrossings) out.sort((a, b) => a.cost - b.cost);
    return out;
  });
  const floor = new Array<number>(options.length + 1).fill(0);
  for (let i = options.length - 1; i >= 0; i--)
    floor[i] = floor[i + 1] + (options[i][0]?.cost ?? 0);
  let best = Infinity;
  let plan: Plan | null = null;
  function join(selected: Itinerary[], cost: number) {
    step();
    const n = selected.length;
    if (n === options.length) {
      for (const [i, b] of l.boats.entries()) {
        if (
          b.from &&
          selected[i].first <=
            selected[l.boats.findIndex((q) => q.id === b.from)].arrival
        )
          return;
      }
      best = cost;
      plan = empty(l);
      for (const [i, b] of l.boats.entries()) plan[b.id] = selected[i].moves;
      return;
    }
    for (const trial of options[n]) {
      step();
      if (simultaneous && n && trial.arrival !== selected[0].arrival) continue;
      const next = cost + trial.cost;
      // Options are in cost order. Even ideal later boats cannot beat best.
      if (next + floor[n + 1] >= best) break;
      if (
        selected.some((prev) =>
          prev.intervals.some(([k, s, t]) =>
            trial.intervals.some(([j, u, v]) => j === k && u < t && s < v),
          ),
        )
      )
        continue;
      join([...selected, trial], next);
      if (best === 0) return;
    }
  }
  join([], 0);
  return { plan, explored };
}
