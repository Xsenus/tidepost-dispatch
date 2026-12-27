import { simulate, type Level, type Plan } from "./core.ts";
import type { Change } from "./orders.ts";

export function correct(plan: Plan, change: Change): Plan {
  const row = [...plan[change.boat]];
  row[change.tick] = change.destination;
  return { ...plan, [change.boat]: row };
}

export function validCorrection(l: Level, plan: Plan, input: unknown): input is Change {
  if (!input || typeof input !== "object") return false;
  const edit = input as Change;
  const { boat, tick, destination } = edit;
  return Number.isInteger(tick) && tick >= 0 && tick < l.horizon &&
    l.boats.some(b => b.id === boat) && (destination === "" || l.ports.some(p => p.id === destination)) &&
    destination !== plan[boat][tick] && simulate(l, correct(plan, edit)).status === "won";
}

// A request for help points to a cell. Choosing the destination and running
// the schedule are still left to the player.
export function locate(l: Level, plan: Plan) {
  const choices = ["", ...l.ports.map(p => p.id)];
  for (let tick = 0; tick < l.horizon; tick++) for (const { id: boat } of l.boats)
    if (choices.some(destination => validCorrection(l, plan, { boat, tick, destination })))
      return { boat, tick };
}

export const radioKey = (l: Level) => "tidepost.sos.v1." + l.id + "." + l.version;

export function dispatchLog(store?: Pick<Storage,"getItem"|"setItem">) {
  const session = new Set<Level>();
  function solved(level: Level, draft: Plan) {
    if (session.has(level)) return true;
    try {
      const raw = store?.getItem(radioKey(level));
      return !!raw && raw.length < 512 && validCorrection(level, draft, JSON.parse(raw));
    } catch { return false; }
  }
  function record(level: Level, draft: Plan, change: Change) {
    if (!validCorrection(level, draft, change)) return false;
    session.add(level);
    try {
      if (!store) return false;
      const key = radioKey(level);
      const raw = store.getItem(key);
      if (raw !== null) return raw.length < 512 && validCorrection(level, draft, JSON.parse(raw));
      store.setItem(key, JSON.stringify(change));
      return true;
    } catch { return false; }
  }
  return { solved, record };
}
