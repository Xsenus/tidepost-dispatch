import { normalize, empty, type Plan, type Level } from "./core.ts";

interface Save {
  version: 2;
  selected: string;
  entries: Record<string, { revision: number; plan: Plan; completed: boolean }>;
}
export type SaveChange =
  | { kind: "select"; id: string }
  | { kind: "move"; id: string; boat: string; tick: number; port: string }
  | { kind: "complete"; id: string };

export const KEY = "tidepost.dispatch.v2";
export const LEGACY_KEY = "tidepost.dispatch.v1";

// V1 had implicit positional IDs. Only trust the exact published rules behind
// each original ID, even if a future catalog reuses a legacy revision by mistake.
const legacyRules: Readonly<Record<string, string>> = {
  "TP-0001":
    '[4,2,["A","D","H"],[["A/H",1,[0,1,2,3]],["D/H",1,[0,1,2,3]]],[["A","A","D",2,null]]]',
  "TP-0002":
    '[4,3,["A","D","H"],[["A/H",1,[0,1,2,3]],["D/H",1,[2]]],[["A","A","D",3,null]]]',
  "TP-0003":
    '[4,3,["A","D","H","S"],[["A/H",1,[1]],["A/S",2,[0,1,2,3]],["D/H",1,[0,1,2,3]],["D/S",1,[0,1,2,3]]],[["A","A","D",3,null]]]',
  "TP-0004":
    '[4,4,["A","B","C","D","E","H"],[["A/H",1,[0,1,2,3]],["B/H",1,[0,1,2,3]],["C/D",1,[0,1,2,3]],["C/E",1,[0,1,2,3]],["C/H",1,[1,2]]],[["A","A","D",3,null],["B","B","E",4,null]]]',
  "TP-0005":
    '[4,3,["A","D","H"],[["A/H",1,[0,1,2,3]],["D/H",1,[2]]],[["A","A","H",1,null],["B","H","D",3,"A"]]]',
};
function ruleDescriptor(l: Level): string {
  const cmp = <T extends [string, ...unknown[]]>(a: T, b: T) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  const lanes = l.lanes
    .map((e): [string, number, number[]] => [
      [e.a, e.b].sort().join("/"),
      e.length,
      [...e.phases].sort((a, b) => a - b),
    ])
    .sort(cmp);
  const boats = l.boats
    .map((b): [string, string, string, number, string | null] => [
      b.id,
      b.start,
      b.goal,
      b.due,
      b.from ?? null,
    ])
    .sort(cmp);
  return JSON.stringify([
    l.period,
    l.horizon,
    l.ports.map((p) => p.id).sort(),
    lanes,
    boats,
  ]);
}

export function fresh(ls: Level[]): Save {
  return {
    version: 2,
    selected: ls[0].id,
    entries: Object.fromEntries(
      ls.map((l) => [
        l.id,
        { revision: l.version, plan: empty(l), completed: false },
      ]),
    ),
  };
}

function harmlessEmptyEntry(id: string, entry: unknown): boolean {
  if (
    !/^TP-\d{4}$/.test(id) ||
    !entry ||
    typeof entry !== "object" ||
    Array.isArray(entry)
  )
    return false;
  const e = entry as Record<string, unknown>;
  if (
    Object.keys(e).sort().join("/") !== "completed/plan/revision" ||
    e.completed !== false ||
    typeof e.revision !== "number" ||
    !Number.isSafeInteger(e.revision) ||
    e.revision < 1 ||
    !e.plan ||
    typeof e.plan !== "object" ||
    Array.isArray(e.plan)
  )
    return false;
  const boats = Object.entries(e.plan);
  if (boats.length < 1 || boats.length > 3) return false;
  const first = boats[0][1];
  if (!Array.isArray(first) || first.length < 1 || first.length > 12)
    return false;
  return boats.every(
    ([boat, row]) =>
      /^[A-Z][A-Z0-9]{0,3}$/.test(boat) &&
      Array.isArray(row) &&
      row.length === first.length &&
      row.every((move) => move === ""),
  );
}

function read(
  ls: Level[],
  raw: string | null,
  schema: 1 | 2,
): { value: Save; canWrite: boolean } {
  const value = fresh(ls);
  if (raw === null) return { value, canWrite: true };
  if (raw.length > 2000000) throw Error("size");
  const s = JSON.parse(raw);
  if (
    s?.version !== schema ||
    typeof s.selected !== "string" ||
    !s.entries ||
    typeof s.entries !== "object" ||
    Array.isArray(s.entries)
  )
    throw Error("schema");
  const ids = new Set(ls.map((l) => l.id));
  // A rollback may see a later catalog written under the same save schema.
  // Preserve every unknown entry unless we can prove it contains no progress.
  let canWrite =
    schema !== 2 ||
    Object.entries(s.entries).every(
      ([id, entry]) => ids.has(id) || harmlessEmptyEntry(id, entry),
    );
  for (const l of ls) {
    const e = s.entries[l.id];
    if (e === undefined) continue;
    const rev = schema === 1 ? e?.version : e?.revision;
    if (!Number.isSafeInteger(rev) || rev < 1) throw Error("level revision");
    if (rev !== l.version) {
      // An older binary must not overwrite newer progress on this ID.
      if (schema === 2 && rev > l.version) canWrite = false;
      continue;
    }
    if (schema === 1 && (rev !== 1 || legacyRules[l.id] !== ruleDescriptor(l)))
      continue;
    const p = normalize(l, e?.plan);
    if (typeof e.completed !== "boolean" || !p) throw Error("level schema");
    value.entries[l.id] = {
      revision: l.version,
      plan: p,
      completed: e.completed,
    };
  }
  if (ls.some((l) => l.id === s.selected)) value.selected = s.selected;
  return { value, canWrite };
}
export const decode = (ls: Level[], raw: string | null) =>
  read(ls, raw, 2).value;

export function loadSave(
  ls: Level[],
  storage: Pick<Storage, "getItem">,
): { value: Save; canWrite: boolean } {
  try {
    const current = storage.getItem(KEY);
    return current === null
      ? read(ls, storage.getItem(LEGACY_KEY), 1)
      : read(ls, current, 2);
  } catch {
    return { value: fresh(ls), canWrite: false };
  }
}

/**
 * Apply only the user's explicit action to the currently stored V2 state.
 * Reading and writing localStorage are not an atomic transaction across tabs.
 */
export function writeSave(
  ls: Level[],
  storage: Pick<Storage, "getItem" | "setItem">,
  change: SaveChange,
): Save | null {
  try {
    const { value, canWrite } = loadSave(ls, storage);
    if (!canWrite) return null;
    const level = ls.find((l) => l.id === change.id);
    if (!level) return null;
    const entry = value.entries[level.id];
    if (change.kind === "select") {
      value.selected = level.id;
    } else if (change.kind === "complete") {
      // A stamp records a win; the newest draft may differ from that replay.
      entry.completed = true;
    } else if (change.kind === "move") {
      if (
        !level.boats.some((b) => b.id === change.boat) ||
        !Number.isSafeInteger(change.tick) ||
        change.tick < 0 ||
        change.tick >= level.horizon ||
        (change.port !== "" && !level.ports.some((p) => p.id === change.port))
      )
        return null;
      entry.plan[change.boat][change.tick] = change.port;
    } else {
      return null;
    }
    const entries = Object.fromEntries(
      Object.entries(value.entries).filter(
        ([, x]) =>
          x.completed || Object.values(x.plan).some((row) => row.some(Boolean)),
      ),
    );
    storage.setItem(KEY, JSON.stringify({ ...value, entries }));
    return value;
  } catch {
    return null;
  }
}
