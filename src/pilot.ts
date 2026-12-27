import { simulate, type Boat, type Level, type Plan, type Run } from "./core.ts";
import { boatName } from "./levels.ts";
import { canSail } from "./planning.ts";

export interface Passage {
  destination: string;
  length: number;
  depart: number | null;
  arrive: number | null;
  reason: string;
  warning: string;
}

export interface Pilot {
  origin: string;
  note: string;
  routes: Passage[];
}

function fault(level: Level, run: Run, selected: string) {
  const p = run.problem!;
  const at = p.tick;
  const who = p.boats[0];
  const name = "«" + boatName(who) + "»";
  switch (p.code) {
    case "phase": {
      const lane = level.lanes[p.lane!];
      let closed = at;
      while (lane.phases.includes(closed % level.period)) closed++;
      const subject = who === selected ? "" : name + " · ";
      return subject + "Проход закрыт на такте " + closed + " (фаза " + closed % level.period + ").";
    }
    case "collision": {
      const other = p.boats.filter(id => id !== selected).map(id => "«" + boatName(id) + "»");
      return "Проход занят · " + other.join(" и ") + ", такт " + at + ".";
    }
    case "transfer": {
      const receiver = level.boats.find(b => b.from && p.boats.includes(b.id) && p.boats.includes(b.from))!;
      const sender = run.frames[at].hulls.find(h => h.id === receiver.from)!;
      if (receiver.id === selected && sender.arrived === at)
        return "Письмо можно забрать с такта " + (at + 1) + ".";
      return "Такт " + at + " · «" + boatName(receiver.id) + "» ждёт письмо от лодки «" + boatName(sender.id) + "».";
    }
    case "early": return name + " прибудет до сигнала маяка.";
    case "late": return name + " не успевает к такту " + at + ".";
    case "route": return name + " · нет прямого пути на такте " + at + ".";
    case "moving": return name + " · приказ в пути на такте " + at + ".";
    case "finished": return name + " · приказ после доставки на такте " + at + ".";
    case "format": return "Проверьте расписание на такте " + at + ".";
  }
}

// Optimistic bound for warnings only. Working backwards allows arbitrary
// waits at a port. Even with no other traffic the tides still apply.
function latestArrival(level: Level, boat: Boat, tick: number) {
  const latest = new Map([[boat.goal, boat.due]]);
  for (let t = boat.due - 1; t > tick; t--) {
    for (const lane of level.lanes) {
      const { a, b, length } = lane;
      if (!canSail(lane, level.period, t)) continue;
      if (!latest.has(a) && (latest.get(b) ?? -1) >= t + length) latest.set(a, t);
      if (!latest.has(b) && (latest.get(a) ?? -1) >= t + length) latest.set(b, t);
    }
  }
  return latest;
}

/** One-cell edits only. full must be the untruncated simulation of this plan. */
export function pilot(level: Level, plan: Plan, full: Run, tick: number, boat: string): Pilot {
  const spec = level.boats.find(b => b.id === boat);
  const hull = full.frames[tick]?.hulls.find(h => h.id === boat);
  const origin = hull?.port ?? "";
  const stop = (note: string): Pilot => ({ origin, note, routes: [] });
  if (!spec) return stop("Выберите лодку.");
  if (!hull) {
    if (full.problem) return stop("Сначала исправьте план. " + fault(level, full, boat));
    return stop(full.status === "won" ? "Все письма доставлены." : "Выберите такт расписания.");
  }
  if (hull.arrived !== null) return stop("Письмо доставлено на такте " + hull.arrived + ".");
  if (full.problem?.code === "late" && full.problem.tick === tick)
    return stop(fault(level, full, boat) + " Выберите более ранний такт.");
  if (!origin) {
    if (full.problem && full.problem.tick < hull.eta) return stop(fault(level, full, boat));
    return stop("В пути до порта «" + level.ports.find(p => p.id === hull.dest)!.name +
      "». Прибытие на такте " + hull.eta + ".");
  }

  const row = plan[boat];
  const reserved = row.findIndex((to, t) => t >= tick && !!to);
  // An existing order at the cursor can be replaced, never skipped. A
  // later order stays in place, including when it would interrupt transit.
  const limit = reserved < 0 ? level.horizon : Math.max(tick, reserved - 1);
  const draft = { ...plan, [boat]: [...row] };
  const routes: Passage[] = [];
  let latest: Map<string, number> | undefined;
  for (const lane of level.lanes) {
    const destination = lane.a === origin ? lane.b : lane.b === origin ? lane.a : "";
    if (!destination) continue;
    const length = lane.length;
    const route: Passage = { destination, length, depart: null, arrive: null, reason: "", warning: "" };
    routes.push(route);
    const last = spec.due - length;
    if (last < tick) {
      route.reason = "Прибытие на такте " + (tick + length) + ", срок — " + spec.due + ".";
      continue;
    }
    for (let depart = tick; depart <= Math.min(limit, last); depart++) {
      // An edit cannot change a blocked prefix before its own departure.
      if (!full.frames[depart]) break;
      const arrive = depart + length;
      draft[boat][depart] = destination;
      const run = row[depart] === destination ? full : simulate(level, draft);
      draft[boat][depart] = row[depart];
      // Arrivals precede simultaneous orders and deadline checks. A fault
      // exactly at the landing tick can affect the rest of the plan only.
      if (!run.frames[arrive]) {
        if (depart === tick) route.reason = fault(level, run, boat);
        continue;
      }
      route.depart = depart;
      route.arrive = arrive;
      if (run.problem && run.problem.code !== "late") route.warning = fault(level, run, boat);
      else if (run.problem && destination !== spec.goal) {
        latest ??= latestArrival(level, spec, tick);
        if ((latest.get(destination) ?? -1) < arrive)
          route.warning = "До цели не успеть. Срок — такт " + spec.due + ".";
      }
      break;
    }
    if (route.depart === null && limit < last)
      route.warning = "На такте " + reserved + " уже есть приказ.";
  }
  return { origin, note: routes.length ? "" : "У этого порта нет прямых проходов.", routes };
}
