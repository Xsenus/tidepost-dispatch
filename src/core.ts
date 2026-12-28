export interface Port {
  id: string;
  name: string;
  xy: [number, number];
}
export interface Lane {
  a: string;
  b: string;
  length: number;
  phases: number[];
}
export interface Boat {
  id: string;
  start: string;
  goal: string;
  due: number;
  from?: string;
}
export interface Level {
  id: string;
  version: number;
  title: string;
  brief: string;
  hint: string;
  period: number;
  horizon: number;
  /** Beacon service may enter the receiving port only on its signal. */
  exact?: boolean;
  ports: Port[];
  lanes: Lane[];
  boats: Boat[];
}
export type Plan = Record<string, string[]>; // One destination per boat and integer tick; '' means wait.
export interface Hull {
  id: string;
  port: string;
  dest: string;
  eta: number;
  lane: number;
  arrived: number | null;
}
export interface Frame {
  tick: number;
  hulls: Hull[];
}
export interface Problem {
  code:
    | "phase"
    | "collision"
    | "early"
    | "late"
    | "transfer"
    | "route"
    | "moving"
    | "finished"
    | "format";
  tick: number;
  boats: string[];
  lane?: number;
}
export interface Run {
  status: "won" | "planned" | "blocked";
  frames: Frame[];
  problem?: Problem;
}
export function empty(l: Level): Plan {
  return Object.fromEntries(
    l.boats.map((b) => [b.id, Array(l.horizon).fill("")]),
  );
}
export function validate(l: Level): void {
  const fail = () => {
      throw Error("Invalid level: " + l.id);
    },
    nat = (x: number) => Number.isSafeInteger(x),
    ids = new Set(l.ports.map((x) => x.id));
  if (
    !/^TP-\d{4}$/.test(l.id) ||
    !nat(l.version) ||
    l.version < 1 ||
    !nat(l.period) ||
    l.period < 1 ||
    l.period > 12 ||
    !nat(l.horizon) ||
    l.horizon < 1 ||
    l.horizon > 12 ||
    ids.size !== l.ports.length ||
    ids.size < 2 ||
    l.boats.length < 1 ||
    l.boats.length > 3
  )
    fail();
  const safe = (id: string) => /^[A-Z][A-Z0-9]{0,3}$/.test(id);
  if (
    l.ports.some(
      (p) =>
        !safe(p.id) ||
        !p.name ||
        p.xy.length !== 2 ||
        p.xy.some((x) => !Number.isFinite(x) || x < 0 || x > 100),
    )
  )
    fail();
  const pairs = new Set<string>();
  for (const e of l.lanes) {
    const k = [e.a, e.b].sort().join("/");
    if (
      !ids.has(e.a) ||
      !ids.has(e.b) ||
      e.a === e.b ||
      pairs.has(k) ||
      !nat(e.length) ||
      e.length < 1 ||
      e.length > l.horizon ||
      !e.phases.length ||
      new Set(e.phases).size !== e.phases.length ||
      e.phases.some((x) => !nat(x) || x < 0 || x >= l.period)
    )
      fail();
    pairs.add(k);
  }
  const names = new Set(l.boats.map((b) => b.id));
  if (names.size !== l.boats.length) fail();
  for (const b of l.boats) {
    if (
      !safe(b.id) ||
      !ids.has(b.start) ||
      !ids.has(b.goal) ||
      b.start === b.goal ||
      !nat(b.due) ||
      b.due < 1 ||
      b.due > l.horizon
    )
      fail();
    let p = b;
    const visited = new Set([p.id]);
    while (p.from) {
      const a = l.boats.find((z) => z.id === p.from);
      if (!a || visited.has(a.id) || a.goal !== p.start)
        throw Error("Invalid transfer: " + p.id);
      visited.add(a.id);
      p = a;
    }
  }
}
export function normalize(l: Level, p: unknown): Plan | null {
  if (
    !p ||
    typeof p !== "object" ||
    Array.isArray(p) ||
    Object.keys(p).length !== l.boats.length
  )
    return null;
  const rec = p as Record<string, unknown>,
    result = empty(l),
    ports = new Set(l.ports.map((p) => p.id));
  for (const b of l.boats) {
    const row = rec[b.id];
    if (!Array.isArray(row) || row.length !== l.horizon) return null;
    for (let i = 0; i < row.length; i++)
      if (typeof row[i] !== "string" || (row[i] !== "" && !ports.has(row[i])))
        return null;
    result[b.id] = [...row];
  }
  return result;
}
/** Completion at t precedes simultaneous departures. No mutation is committed on conflict. */
export function simulate(l: Level, p: Plan, until = l.horizon): Run {
  let hulls: Hull[] = l.boats.map((b) => ({
    id: b.id,
    port: b.start,
    dest: "",
    eta: 0,
    lane: -1,
    arrived: null,
  }));
  const frames: Frame[] = [];
  const bound = Math.max(0, Math.min(l.horizon, Math.floor(until)));
  for (let t = 0; t <= bound; t++) {
    hulls = hulls.map((b, i) =>
      b.lane >= 0 && b.eta === t
        ? {
            ...b,
            port: b.dest,
            dest: "",
            lane: -1,
            arrived: b.dest === l.boats[i].goal ? t : null,
          }
        : b,
    );
    frames.push({ tick: t, hulls: hulls.map((b) => ({ ...b })) });
    const block = (
      code: Problem["code"],
      boats: string[],
      lane?: number,
    ): Run => ({
      status: "blocked",
      frames,
      problem: { code, tick: t, boats: [...boats].sort(), lane },
    });
    if (hulls.every((h) => h.arrived !== null))
      return { status: "won", frames };
    const late = hulls.filter(
      (h, i) => h.arrived === null && l.boats[i].due <= t,
    );
    if (late.length)
      return block(
        "late",
        late.map((h) => h.id),
      );
    if (t === bound) break;
    const claims = new Map<number, string[]>();
    const next = hulls.map((h) => ({ ...h }));
    for (const h of hulls) if (h.lane >= 0) claims.set(h.lane, [h.id]);
    for (const [i, h] of hulls.entries()) {
      const dest = p[h.id]?.[t];
      if (dest === "") continue;
      if (typeof dest !== "string") return block("format", [h.id]);
      if (h.arrived !== null) return block("finished", [h.id]);
      if (h.lane !== -1) return block("moving", [h.id], h.lane);
      const boat = l.boats[i];
      if (boat.from) {
        const src = hulls.find((k) => k.id === boat.from);
        if (src?.arrived == null || src.arrived >= t)
          return block("transfer", [h.id, boat.from]);
      }
      const k = l.lanes.findIndex(
        (e) =>
          (e.a === h.port && e.b === dest) || (e.b === h.port && e.a === dest),
      );
      if (k < 0) return block("route", [h.id]);
      const e = l.lanes[k];
      for (let j = 0; j < e.length; j++)
        if (!e.phases.includes((t + j) % l.period))
          return block("phase", [h.id], k);
      if (l.exact && dest === boat.goal && t + e.length < boat.due)
        return block("early", [h.id], k);
      claims.set(k, [...(claims.get(k) ?? []), h.id]);
      next[i] = { ...h, port: "", dest, eta: t + e.length, lane: k };
    }
    for (const [k, boats] of claims)
      if (boats.length > 1) return block("collision", boats, k);
    hulls = next;
  }
  return { status: "planned", frames };
}
