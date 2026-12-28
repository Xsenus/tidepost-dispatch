import { normalize, empty, simulate, type Plan, type Level } from "./core.ts";

interface Save {
  version: 2;
  selected: string;
  entries: Record<string, { revision: number; plan: Plan; completed: boolean }>;
}
export const KEY = "tidepost.dispatch.v2";
export const LEGACY_KEY = "tidepost.dispatch.v1";
const MAX_SAVE_LENGTH = 2_000_000;
type SourceSave = Record<string, unknown> & {
  selected: string;
  entries: Record<string, unknown>;
};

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
): { value: Save; canWrite: boolean; source?: SourceSave } {
  const value = fresh(ls);
  if (raw === null) return { value, canWrite: true };
  if (raw.length > MAX_SAVE_LENGTH) throw Error("size");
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
  return { value, canWrite, source: s as SourceSave };
}
export const decode = (ls: Level[], raw: string | null) =>
  read(ls, raw, 2).value;

export function loadSave(
  ls: Level[],
  storage: Pick<Storage, "getItem">,
): { value: Save; canWrite: boolean } {
  try {
    const current = storage.getItem(KEY);
    const { value, canWrite } = current === null
      ? read(ls, storage.getItem(LEGACY_KEY), 1)
      : read(ls, current, 2);
    return { value, canWrite };
  } catch {
    return { value: fresh(ls), canWrite: false };
  }
}

/** One user gesture, never a copy of a tab's whole state. */
export type SaveChange =
  | { kind: "select"; id: string }
  | {
      kind: "cell";
      id: string;
      revision: number;
      boat: string;
      tick: number;
      before: string;
      after: string;
      wasCompleted: boolean;
    }
  | { kind: "stamp"; id: string; revision: number; winningPlan: Plan };

export type SaveResult =
  | { status: "saved" | "unchanged" | "conflict"; value: Save }
  | { status: "protected" | "historic" | "unavailable" | "raced" | "invalid" };

type StorageIO = Pick<Storage, "getItem" | "setItem">;
type Snapshot = { raw: string; value: Save; source: SourceSave };

/** A writer belongs to one fixed catalog and one storage area. Cache only
 * validated, successfully written bytes. A different tab invalidates the cache
 * by changing the raw string, even without a storage event. Callers replace
 * entries on edit, as the nested records in snapshots are immutable. */
export function createWriter(ls: Level[], storage: StorageIO) {
  const cache: { last?: Snapshot } = {};
  return (change: SaveChange) => commit(ls, storage, change, cache);
}

function freezeEntry(entry: Save["entries"][string]) {
  for (const row of Object.values(entry.plan)) Object.freeze(row);
  Object.freeze(entry.plan);
  Object.freeze(entry);
}

export function writeSave(ls: Level[], storage: StorageIO, change: SaveChange) {
  return commit(ls, storage, change);
}

function commit(
  ls: Level[],
  storage: Pick<Storage, "getItem" | "setItem">,
  change: SaveChange,
  cache?: { last?: Snapshot },
): SaveResult {
  let current: string | null;
  let legacy: string | null = null;
  try {
    current = storage.getItem(KEY);
    if (current === null) legacy = storage.getItem(LEGACY_KEY);
  } catch {
    return { status: "unavailable" };
  }
  const hit = cache?.last?.raw === current ? cache.last : undefined;
  let latest: ReturnType<typeof read>;
  try {
    latest = hit
      ? { value: { ...hit.value, entries: { ...hit.value.entries } }, source: hit.source, canWrite: true }
      : current === null ? read(ls, legacy, 1) : read(ls, current, 2);
  } catch {
    return { status: "protected" };
  }
  if (!latest.canWrite) return { status: "protected" };
  const l = ls.find((entry) => entry.id === change.id);
  if (!l) return { status: "invalid" };

  const value = latest.value;
  // Keep untouched V2 records and optional fields, including hidden older
  // revisions. V1 still migrates solely via its frozen rules; never write V1.
  const source = current === null ? undefined : latest.source;
  const entries: Record<string, unknown> = source
    ? { ...source.entries }
    : Object.fromEntries(
        Object.entries(value.entries).filter(([id, entry]) =>
          !harmlessEmptyEntry(id, entry),
        ),
      );
  let selected = source?.selected ?? value.selected;
  if (change.kind === "select") {
    // Selection is a preference: the last explicit selection wins.
    if (selected === l.id) return { status: "unchanged", value };
    selected = value.selected = l.id;
  } else {
    if (change.revision !== l.version) return { status: "invalid" };
    const entry = value.entries[l.id];
    const original = source?.entries[l.id] as
      | (Record<string, unknown> & { revision: number })
      | undefined;
    if (
      original &&
      original.revision !== l.version &&
      !harmlessEmptyEntry(l.id, original)
    ) return { status: "historic" };

    if (change.kind === "cell") {
      if (
        !l.boats.some((b) => b.id === change.boat) ||
        !Number.isInteger(change.tick) ||
        change.tick < 0 ||
        change.tick >= l.horizon ||
        (change.after !== "" && !l.ports.some((p) => p.id === change.after))
      ) return { status: "invalid" };
      const row = entry.plan[change.boat];
      const now = row[change.tick];
      if (now === change.after) return { status: "unchanged", value };
      // A stale draft must also never modify a route newly stamped elsewhere,
      // even if the selected cell happens to still equal its old value.
      if (now !== change.before || entry.completed !== change.wasCompleted)
        return { status: "conflict", value };
      const moves = [...row];
      moves[change.tick] = change.after;
      value.entries[l.id] = { ...entry, plan: { ...entry.plan, [change.boat]: moves } };
    } else {
      if (entry.completed) return { status: "unchanged", value };
      const plan = normalize(l, change.winningPlan);
      if (!plan || simulate(l, plan).status !== "won")
        return { status: "invalid" };
      // The stamp is earned by the playback. The latest draft is independent:
      // it may already contain another tab's newer edit.
      value.entries[l.id] = { ...entry, completed: true };
    }

    const packed = { ...original, ...value.entries[l.id] };
    if (harmlessEmptyEntry(l.id, packed)) delete entries[l.id];
    else entries[l.id] = packed;
  }

  const next = { ...source, version: 2, selected, entries };
  const encoded = JSON.stringify(next);
  if (encoded.length > MAX_SAVE_LENGTH) return { status: "protected" };
  try {
    // Detect a changed snapshot before writing. This is not a lock or CAS:
    // simultaneous tabs can still interleave between this check and setItem.
    if (
      storage.getItem(KEY) !== current ||
      (current === null && storage.getItem(LEGACY_KEY) !== legacy)
    ) return { status: "raced" };
    storage.setItem(KEY, encoded);
    if (cache) {
      if (!hit) {
        for (const entry of Object.values(value.entries)) freezeEntry(entry);
      } else if (change.kind !== "select") freezeEntry(value.entries[l.id]);
      cache.last = { raw: encoded, source: next, value: { ...value, entries: { ...value.entries } } };
    }
    return { status: "saved", value };
  } catch {
    return { status: "unavailable" };
  }
}
