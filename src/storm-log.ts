import { empty, normalize, simulate, type Level, type Plan } from "./core.ts";
import { type Storm, stormLevel } from "./storm.ts";
import { levels } from "./levels.ts";

type StorageIO = Pick<Storage, "getItem" | "setItem">;
const prefix = "tidepost.watch.v1.";
export const stormKey = ({index, lane}: Storm, award = false) => {
  const level = levels[index], pass = level.lanes[lane];
  return prefix + level.id + "." + level.version + "." + pass.a + pass.b + (award ? ".light" : ".plan");
};

function read(level: Level, raw: string | null) {
  if (raw && raw.length <= 1024) {
    try { return normalize(level, JSON.parse(raw)); } catch { /* Ignore unreadable plans. */ }
  }
  return null;
}

// Each chart has two independent keys. Only a winning replay can light
// a beacon, and a subsequent draft can never overwrite that proof.
export function stormLog(store?: StorageIO) {
  const drafts = new Map<string, Plan>();
  const lit = new Set<string>();
  const sessionOnly = new Set<string>();

  function saved(task: Storm) {
    const key = stormKey(task, true);
    if (lit.has(key)) return true;
    try {
      const raw = store?.getItem(key);
      if (!raw) return false;
      const level = stormLevel(task);
      const proof = read(level, raw);
      if (proof && simulate(level, proof).status === "won") lit.add(key);
    } catch { /* Storage can be blocked. */ }
    return lit.has(key);
  }

  function award(task: Storm, plan: Plan) {
    const level = stormLevel(task);
    if (!normalize(level, plan) || simulate(level, plan).status !== "won") return false;
    const key = stormKey(task, true);
    if (saved(task)) return !sessionOnly.has(key);
    lit.add(key);
    try {
      if (store && store.getItem(key) === null) {
        const raw = JSON.stringify(plan);
        store.setItem(key, raw);
        if (store.getItem(key) === raw) return true;
      }
    } catch { /* Keep the light for this page. */ }
    sessionOnly.add(key);
    return false;
  }

  function open(task: Storm) {
    const level = stormLevel(task);
    const key = stormKey(task);
    let previous: string | null = null;
    let writable = !!store && !sessionOnly.has(key);
    let plan = drafts.get(key) ?? empty(level);
    if (writable) {
      try {
        previous = store!.getItem(key);
        const copy = read(level, previous);
        if (copy) plan = copy;
        else if (previous !== null) writable = false;
      } catch { writable = false; }
    }
    return {
      plan,
      local: () => !writable || sessionOnly.has(stormKey(task, true)),
      save(next: Plan) {
        const valid = normalize(level, next);
        if (!valid) return false;
        drafts.set(key, valid);
        if (writable) {
          try {
            const raw = JSON.stringify(valid);
            if (store!.getItem(key) === previous) {
              store!.setItem(key, raw);
              if (store!.getItem(key) === raw) {
                previous = raw;
                return true;
              }
            }
          } catch { /* Preserve a playable local draft on quota errors. */ }
        }
        writable = false;
        sessionOnly.add(key);
        return false;
      },
    };
  }
  return { open, saved, award };
}
