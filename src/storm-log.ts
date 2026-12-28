import { empty, normalize, simulate, type Level, type Plan } from "./core.ts";
import { type Storm, stormLevel } from "./storm.ts";
import { type ReturnTrip, returnLevel } from "./return-trip.ts";
import { levels } from "./levels.ts";

type StorageIO = Pick<Storage, "getItem" | "setItem">;
const prefix = "tidepost.watch.v1.";
export const stormKey = ({index, lane}: Storm, award = false) => {
  const level = levels[index], pass = level.lanes[lane];
  return prefix + level.id + "." + level.version + "." + pass.a + pass.b + (award ? ".light" : ".plan");
};

// Include the phase shift and deadlines. A later puzzle edit cannot
// silently convert a different return route into a souvenir.
export const returnKey = ({index, shift, due}: ReturnTrip, award = false) => {
  const base = levels[index];
  return "tidepost.home.v1." + [base.id, base.version, shift, ...due].join(".") + (award ? ".seal" : ".plan");
};
export function beaconKey(level: Level, award = false) {
  return "tidepost.beacon.v1." + level.id + "." + level.version + (award ? ".light" : ".plan");
}

type Task = Storm | ReturnTrip | Level;
const keyOf = (task: Task, award = false) => "lane" in task ? stormKey(task, award)
  : "shift" in task ? returnKey(task, award) : beaconKey(task, award);
const levelOf = (task: Task) => "lane" in task ? stormLevel(task)
  : "shift" in task ? returnLevel(task) : task;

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
  const lit = new Map<string, Plan>();
  const sessionOnly = new Set<string>();

  function saved(task: Task) {
    const key = keyOf(task, true);
    if (lit.has(key)) return true;
    try {
      const raw = store?.getItem(key);
      if (!raw) return false;
      const level = levelOf(task);
      const proof = read(level, raw);
      if (proof && simulate(level, proof).status === "won") lit.set(key, proof);
    } catch { /* Storage can be blocked. */ }
    return lit.has(key);
  }

  function award(task: Task, plan: Plan) {
    const level = levelOf(task);
    const proof = normalize(level, plan);
    if (!proof || simulate(level, proof).status !== "won") return false;
    const key = keyOf(task, true);
    if (saved(task)) return !sessionOnly.has(key);
    lit.set(key, proof);
    try {
      if (store && store.getItem(key) === null) {
        const raw = JSON.stringify(proof);
        store.setItem(key, raw);
        if (store.getItem(key) === raw) return true;
      }
    } catch { /* Keep the light for this page. */ }
    sessionOnly.add(key);
    return false;
  }

  function open(task: Task) {
    const level = levelOf(task);
    const key = keyOf(task);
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
      local: () => !writable || sessionOnly.has(keyOf(task, true)),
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
  function replay(task: Task) {
    // A visitor can watch the first win after editing or losing a later
    // draft. Never lend the journal's own arrays to the editor.
    return saved(task) ? normalize(levelOf(task), lit.get(keyOf(task, true))) : null;
  }
  return { open, saved, award, replay };
}
