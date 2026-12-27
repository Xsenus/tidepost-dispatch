import type { Level } from "./core.ts";
import { goalCodes, goalRevisions } from "./goals-data.ts";

/** Offline targets for this exact authored revision, regardless of atlas order. */
export function goals(level: Level): { fastest: number; fewest: number; together: boolean } {
  const { id, version } = level;
  const offset = (Number(id.slice(3)) - 1) * 2;
  if (
    !/^TP-\d{4}$/.test(id) ||
    offset < 0 || offset >= goalCodes.length || goalCodes[offset] === "-" ||
    version !== (goalRevisions[id] ?? 1)
  ) throw Error("Missing goals for " + id + " revision " + version);

  const finish = parseInt(goalCodes[offset], 36);
  return {
    fastest: finish & 15,
    fewest: parseInt(goalCodes[offset + 1], 36) + 1,
    together: (finish & 16) === 0,
  };
}
