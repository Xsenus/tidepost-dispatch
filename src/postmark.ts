import { normalize, simulate, type Level, type Plan, type Run } from "./core.ts";
import type { Commission } from "./commissions.ts";
import { solve } from "./solver.ts";
import { firstChange } from "./guide.ts";

export function called(run: Run, c: Commission) {
  const h = run.frames[c.tick]?.hulls.find(h => h.id === c.boat);
  // The last ETA is retained while moored. Standing there a tick early
  // cannot stand in for arriving on the designated tide.
  return h?.port === c.port && h.eta === c.tick;
}

export function advice(l: Level, plan: Plan, c: Commission) {
  const run = simulate(l, plan);
  if (run.status === "won" && called(run, c)) return;
  const target = solve(l, undefined, plan, false, c).plan;
  return target && firstChange(l, plan, target, c.boat);
}

export const stampPrefix = "tidepost.stamp.v1.";
export const stampKey = (l: Level) => stampPrefix + l.id + "." + l.version;
type StorageSlot = Pick<Storage, "getItem" | "setItem">;

export function collection(store?: StorageSlot) {
  return proofs(store, stampKey, called);
}

// Each optional task keeps its own proof of delivery. Re-simulate the
// saved plan before showing a reward, never trust a completion bit.
export function proofs<T>(store: StorageSlot | undefined, keyFor: (level: Level) => string,
  eligible: (run: Run, task: T) => boolean) {
  function qualifies(l: Level, c: T, data: unknown) {
    const p = normalize(l, data);
    if (!p) return false;
    const run = simulate(l, p);
    return run.status === "won" && eligible(run, c);
  }

  // Keep the proof of a detour even if a faster or shorter passage replaces
  // both performance records. Never overwrite incompatible stamp records.
  const temporary = new Set<T>();
  function state(l: Level, c: T) {
    try {
      const raw = store?.getItem(keyFor(l));
      if (raw && raw.length <= 2048 && qualifies(l, c, JSON.parse(raw))) return "saved";
    } catch { /* Unreadable data stays untouched. */ }
    return temporary.has(c) ? "session" : "missing";
  }
  function issue(l: Level, c: T, plan: Plan, writable: boolean) {
    if (state(l, c) === "saved" || !qualifies(l, c, plan)) return false;
    const fresh = !temporary.has(c);
    const key = keyFor(l);
    try {
      if (store && writable && store.getItem(key) === null) {
        store.setItem(key, JSON.stringify(plan));
        if (state(l, c) === "saved") {
          temporary.delete(c);
          return fresh;
        }
      }
    } catch { /* The voyage can still be acknowledged in this tab. */ }
    temporary.add(c);
    return fresh;
  }
  return { issue, state };
}
