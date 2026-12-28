import { normalize, simulate, type Level, type Plan } from "./core.ts";
import { goals } from "./goals.ts";

export const categories = ["fastest", "fewest"] as const;
export type Category = typeof categories[number];
export type Voyage = { fastest: number; fewest: number; plan: Plan };
export type Records = Partial<Record<Category, Voyage>>;

export function crossings(plan: Plan, finish: number) {
  return Object.values(plan).reduce(
    (sum, row) => sum + row.slice(0, finish).filter(Boolean).length, 0,
  );
}

// Derive every score from a replay, including on reload. A saved completion
// stamp by itself says nothing about the player's current, editable draft.
function voyage(level: Level, input: unknown): Voyage | undefined {
  const plan = normalize(level, input);
  if (!plan) return;
  const run = simulate(level, plan);
  if (run.status !== "won") return;
  const fastest = run.frames.at(-1)!.tick;
  for (const row of Object.values(plan)) row.fill("", fastest);
  return { fastest, fewest: crossings(plan, fastest), plan };
}

export function earned(level: Level, records: Records) {
  const target = goals(level);
  return categories.filter(key => records[key]?.[key] === target[key]);
}

function improves(key: Category, a: Voyage, b?: Voyage) {
  if (!b || a[key] < b[key]) return true;
  const other = key === "fastest" ? "fewest" : "fastest";
  return a[key] === b[key] && a[other] < b[other];
}

type Store = Pick<Storage, "getItem" | "setItem">;
export const recordPrefix = "tidepost.voyage.v1.";
export const recordKey = (l: Level, metric: Category) =>
  recordPrefix + l.id + "." + l.version + "." + metric;

function read(level: Level, raw: string) {
  if (raw.length > 2048) return;
  try { return voyage(level, JSON.parse(raw)); } catch { return; }
}

export function logbook(storage?: Store) {
  // Different slots let two tabs earn the two medals independently, even
  // when the optimal routes are incompatible. Never write the V2 game save.
  const cache = new Map<Level, Records>();
  const temporary = new Map<Level, Records>();
  function personal(level: Level): Records {
    const cached = cache.get(level);
    if (cached) return cached;
    const scores: Records = { ...temporary.get(level) };
    let previous: string | undefined, checked: Voyage | undefined;
    for (const key of categories) {
      try {
        const raw = storage?.getItem(recordKey(level, key));
        if (!raw) continue;
        // The same plan often wins both medals. Replay identical bytes once.
        if (raw !== previous) checked = read(level, raw);
        previous = raw;
        if (checked && improves(key, checked, scores[key])) scores[key] = checked;
      } catch { /* A blocked store still permits in-memory play. */ }
    }
    cache.set(level, scores);
    return scores;
  }
  function submit(level: Level, plan: Plan, writable: boolean) {
    const entry = voyage(level, plan);
    if (!entry) return;
    const local = temporary.get(level) ?? {};
    let saved = true;
    for (const key of categories) {
      const id = recordKey(level, key);
      if (!improves(key, entry, local[key])) continue;
      let persisted = false;
      try {
        if (storage && writable) {
          const raw = storage.getItem(id);
          const prior = raw === null ? undefined : read(level, raw);
          if (prior && !improves(key, entry, prior)) persisted = true;
          // Keep unrecognized bytes and concurrent changes intact.
          else if ((prior || raw === null) && storage.getItem(id) === raw) {
            storage.setItem(id, JSON.stringify(entry.plan));
            persisted = true;
          }
        }
      } catch { /* An optional record must never block a delivery. */ }
      if (persisted) delete local[key];
      else local[key] = entry;
      saved &&= persisted;
    }
    if (Object.keys(local).length) temporary.set(level, local);
    else temporary.delete(level);
    cache.delete(level);
    return { entry, saved: saved && !temporary.has(level) };
  }
  function invalidate(key?: string | null) {
    if (key == null) return cache.clear();
    const id = key.slice(recordPrefix.length).split(".", 1)[0];
    for (const level of cache.keys()) if (level.id === id) cache.delete(level);
  }
  return { personal, submit, invalidate };
}
