import { empty, type Level, type Plan } from "./core.ts";
interface Itinerary {
  moves: string[];
  intervals: [number, number, number][];
  first: number;
  arrival: number;
}
/** Offline reference: enumerate bounded single-hull itineraries, then join closed-open reservations.
 * Does not use the UI interpreter to decide reachability. Stop distinctly on budget exhaustion. */
export function solve(
  l: Level,
  budget = 100_000,
): { plan: Plan | null; explored: number } {
  let explored = 0;
  const step = () => {
    if (++explored > budget) throw Error("solver budget");
  };
  const options = l.boats.map((b) => {
    const out: Itinerary[] = [];
    function visit(
      port: string,
      t: number,
      m: string[],
      iv: Itinerary["intervals"],
      first: number,
    ) {
      step();
      if (port === b.goal) {
        out.push({ moves: m, intervals: iv, first, arrival: t });
        return;
      }
      if (t >= b.due) return;
      for (let i = 0; i < l.lanes.length; i++) {
        const e = l.lanes[i],
          dst = e.a === port ? e.b : e.b === port ? e.a : null;
        if (!dst || t + e.length > b.due) continue;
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
      visit(port, t + 1, m, iv, first);
    }
    visit(b.start, 0, Array(l.horizon).fill(""), [], Infinity);
    return out;
  });
  function join(selected: Itinerary[]): Plan | null {
    step();
    const n = selected.length;
    if (n === options.length) {
      for (const [i, b] of l.boats.entries()) {
        if (
          b.from &&
          selected[i].first <=
            selected[l.boats.findIndex((q) => q.id === b.from)].arrival
        )
          return null;
      }
      const plan = empty(l);
      l.boats.forEach((b, i) => (plan[b.id] = selected[i].moves));
      return plan;
    }
    for (const trial of options[n]) {
      step();
      if (
        selected.some((prev) =>
          prev.intervals.some(([k, s, t]) =>
            trial.intervals.some(([j, u, v]) => j === k && u < t && s < v),
          ),
        )
      )
        continue;
      let found = join([...selected, trial]);
      if (found) return found;
    }
    return null;
  }
  return { plan: join([]), explored };
}
