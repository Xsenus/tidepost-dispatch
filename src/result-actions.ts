import type { Level, Plan, Problem } from "./core.ts";

/** Target a command whose edit can fix the terminal problem; never change a plan. */
export function reviewTarget(
  level: Pick<Level, "boats" | "horizon">,
  plan: Plan,
  problem: Problem,
  active: string,
) {
  const involved = level.boats.filter(({ id }) => problem.boats.includes(id));
  // A release error names both parties, but only the recipient can correct it.
  const recipient =
    problem.code === "transfer"
      ? involved.find(({ from }) => from && problem.boats.includes(from))
      : undefined;
  const boat =
    recipient ??
    involved.find(({ id }) => id === active) ??
    involved[0] ??
    level.boats.find(({ id }) => id === active) ??
    level.boats[0];
  const beforeDeadline = problem.code === "late" || problem.tick >= level.horizon;
  let tick = Math.max(
    0,
    Math.min(level.horizon - 1, problem.tick - (beforeDeadline ? 1 : 0)),
  );
  if (beforeDeadline) {
    while (tick > 0 && !plan[boat.id]?.[tick]) tick--;
  }
  return { boat: boat.id, tick, beforeDeadline };
}
