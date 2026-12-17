import { normalize, empty, type Plan, type Level } from "./core.ts";
interface Save {
  version: 1;
  selected: string;
  entries: Record<string, { version: number; plan: Plan; completed: boolean }>;
}
export const KEY = "tidepost.dispatch.v1";
export function fresh(ls: Level[]): Save {
  return {
    version: 1,
    selected: ls[0].id,
    entries: Object.fromEntries(
      ls.map((l) => [
        l.id,
        { version: l.version, plan: empty(l), completed: false },
      ]),
    ),
  };
}
export function decode(ls: Level[], raw: string | null): Save {
  const fallback = fresh(ls);
  if (raw === null) return fallback;
  if (raw.length > 2000000) throw Error("size");
  const s = JSON.parse(raw);
  if (
    s?.version !== 1 ||
    !ls.some((l) => l.id === s.selected) ||
    !s.entries ||
    typeof s.entries !== "object"
  )
    throw Error("schema");
  for (const l of ls) {
    const e = s.entries[l.id];
    if (e === undefined) continue;
    const p = normalize(l, e?.plan);
    if (e.version !== l.version || typeof e.completed !== "boolean" || !p)
      throw Error("level schema");
    fallback.entries[l.id] = {
      version: l.version,
      plan: p,
      completed: e.completed,
    };
  }
  fallback.selected = s.selected;
  return fallback;
}
export function loadSave(
  ls: Level[],
  storage: Pick<Storage, "getItem">,
): { value: Save; canWrite: boolean } {
  try {
    return { value: decode(ls, storage.getItem(KEY)), canWrite: true };
  } catch {
    return { value: fresh(ls), canWrite: false };
  }
}
