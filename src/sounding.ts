import { simulate, type Level, type Plan } from "./core.ts";
import { canSail } from "./planning.ts";

export interface Course {
  destination: string;
  count: number;
  fastest: number;
  fewest: number;
}
interface Change {
  boat: string;
  destination: string;
}
export interface Sounding {
  total: number;
  choices: Course[];
  finished?: number;
  repair?: Change & { tick: number; count: number; also: Change[] };
}

// A vessel's possible futures form a small acyclic graph indexed by port and
// tick. A long crossing adds forced empty cells that still reserve its lane.
interface Position {
  id: number;
  delivered: boolean;
  ready: boolean;
  moves: Move[];
}
interface Move {
  destination: string;
  lane: number;
  next: Position;
}
interface State {
  count: number;
  fastest: number;
  fewest: number;
  atFastest: number;
  exits: Exit[];
}
interface Exit {
  orders: string[];
  moves: number;
  next: State;
}

function build(level: Level) {
  let serial = 0;
  const position = (delivered = false, ready = false): Position =>
    ({ id: ++serial, delivered, ready, moves: [] });
  // Mail arriving now is available to the next boat only one tick later.
  const done = position(true, true);
  done.moves.push({ destination: "", lane: -1, next: done });
  const starts = level.boats.map(boat => {
    const memo = Array.from({ length: boat.due + 1 }, () => new Map<string, Position>());
    function visit(port: string, t: number): Position {
      const known = memo[t].get(port);
      if (known) return known;
      const p = position(port === boat.goal);
      memo[t].set(port, p);
      if (p.delivered) {
        if (!level.exact || t === boat.due) p.moves = done.moves;
      }
      else if (t < boat.due) {
        const wait = visit(port, t + 1);
        if (wait.moves.length) p.moves.push({ destination: "", lane: -1, next: wait });
        for (const [lane, e] of level.lanes.entries()) {
          const dest = e.a === port ? e.b : e.b === port ? e.a : "";
          if (!dest || t + e.length > boat.due || !canSail(e, level.period, t)) continue;
          let next = visit(dest, t + e.length);
          if (!next.moves.length) continue;
          for (let j = 1; j < e.length; j++) {
            const transit = position();
            transit.moves.push({ destination: "", lane, next });
            next = transit;
          }
          p.moves.push({ destination: dest, lane, next });
        }
      }
      return p;
    }
    return visit(boat.start, 0);
  });

  // Merge equivalent fleet positions, never histories. Different prefixes
  // leading to the same state still contribute separately to their parent.
  const senders = level.boats.map(b => level.boats.findIndex(q => q.id === b.from));
  const states = new Map<string, State>();
  function fleet(hulls: Position[], t: number): State {
    if (hulls.every(h => h.delivered))
      return { count: 1, fastest: t, fewest: 0, atFastest: 0, exits: [] };
    const key = hulls.map(h => h.id).join(",");
    const known = states.get(key);
    if (known) return known;
    const state: State = { count: 0, fastest: Infinity, fewest: Infinity, atFastest: Infinity, exits: [] };
    states.set(key, state);
    const row: Move[] = [];
    function combine(i: number, moves: number) {
      if (i === hulls.length) {
        const next = fleet(row.map(m => m.next), t + 1);
        if (!next.count) return;
        state.count += next.count;
        if (next.fastest < state.fastest) state.atFastest = Infinity;
        if (next.fastest <= state.fastest) {
          state.fastest = next.fastest;
          state.atFastest = Math.min(state.atFastest, moves + next.atFastest);
        }
        state.fewest = Math.min(state.fewest, moves + next.fewest);
        state.exits.push({ orders: row.map(m => m.destination), next, moves });
        return;
      }
      for (const move of hulls[i].moves) {
        if (move.destination && senders[i] >= 0 && !hulls[senders[i]].ready) continue;
        if (move.lane >= 0 && row.some(m => m.lane === move.lane)) continue;
        row.push(move);
        combine(i + 1, moves + Number(!!move.destination));
        row.pop();
      }
    }
    combine(0, 0);
    return state;
  }
  return fleet(starts, 0);
}

// A detour or return trip can have the same ID and version as its campaign map.
let cached: { level: Level; root: State } | undefined;

function root(level: Level) {
  if (cached?.level !== level) cached = { level, root: build(level) };
  return cached.root;
}

function rescue(level: Level, state: State, tick: number, row: string[], partial: boolean, active: number): Sounding {
  const result: Sounding = { total: 0, choices: [] };
  let best = Infinity, selected: number[] = [], orders: string[] = [];
  for (const exit of state.exits) {
    const changed: number[] = [];
    for (let i = 0; i < row.length; i++) {
      if (partial && (i === active || !row[i])) continue;
      if (exit.orders[i] !== row[i]) changed.push(i);
    }
    // Keep the most orders. For ties prefer leaving explicit commands intact.
    const cost = changed.length * (row.length + 1) + changed.filter(i => row[i]).length;
    if (cost < best) {
      best = cost;
      selected = changed;
      orders = exit.orders;
    }
  }
  if (!selected.length) return result;
  const edits = selected.map(i => ({ boat: level.boats[i].id, destination: orders[i] }));
  const count = state.exits.reduce((n, exit) => {
    const matches = exit.orders.every((dest, i) => selected.includes(i)
      ? dest === orders[i] : !row[i] || (partial && i === active) || dest === row[i]);
    return n + (matches ? exit.next.count : 0);
  }, 0);
  result.repair = { ...edits[0], tick, count, also: edits.slice(1) };
  return result;
}

/** Before tick, every cell counts. At tick only other boats' explicit orders
 * are fixed. A finished prefix ignores all later cells, like simulate(). */
export function sounding(level: Level, plan: Plan, tick: number, boat: string): Sounding {
  const active = level.boats.findIndex(b => b.id === boat);
  if (active < 0 || !Number.isInteger(tick) || tick < 0) return { total: 0, choices: [] };
  let state = root(level), used = 0;
  for (let t = 0; ; t++) {
    if (!state.count) return { total: 0, choices: [] };
    if (!state.exits.length) return { total: 1, choices: [], finished: t };
    const row = level.boats.map(b => plan[b.id]?.[t]);
    if (t < tick) {
      const step = state.exits.find(e => e.orders.every((dest, i) => dest === row[i]));
      if (!step) return rescue(level, state, t, row, false, active);
      state = step.next;
      used += step.moves;
      continue;
    }
    let total = 0;
    const choices = new Map<string, Course>();
    for (const { orders, moves, next } of state.exits) {
      if (orders.some((dest, i) => i !== active && row[i] && row[i] !== dest)) continue;
      const destination = orders[active];
      const course = choices.get(destination) ?? { destination, count: 0, fastest: Infinity, fewest: Infinity };
      course.count += next.count;
      course.fastest = Math.min(course.fastest, next.fastest);
      course.fewest = Math.min(course.fewest, used + moves + next.fewest);
      choices.set(destination, course);
      total += next.count;
    }
    if (!total) return rescue(level, state, t, row, true, active);
    return { total, choices: [...choices.values()] };
  }
}

/** Focus the first difference on a fastest continuation, breaking ties by
 * departures. Unlike sounding(), the active boat's wait is now explicit. */
export function nextOrder(level: Level, plan: Plan, tick: number, boat: string):
  { boat: string; tick: number; destination: string } | undefined {
  const active = level.boats.findIndex(b => b.id === boat);
  if (active < 0 || !Number.isInteger(tick) || tick < 0 || tick >= level.horizon ||
      simulate(level, plan).status === "won") return;
  let state = root(level);
  for (let t = 0; state.exits.length; t++) {
    const row = level.boats.map(b => plan[b.id]?.[t]);
    let best: Exit | undefined;
    for (const exit of state.exits) {
      if (t <= tick && exit.orders.some((dest, i) =>
        (t < tick || i === active || row[i]) && dest !== row[i])) continue;
      if (!best || exit.next.fastest < best.next.fastest ||
          (exit.next.fastest === best.next.fastest &&
            exit.moves + exit.next.atFastest < best.moves + best.next.atFastest)) best = exit;
    }
    if (!best) return;
    const i = best.orders.findIndex((dest, j) => dest !== row[j]);
    if (i >= 0) return { boat: level.boats[i].id, tick: t, destination: best.orders[i] };
    state = best.next;
  }
}
