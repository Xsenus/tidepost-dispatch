import { simulate, type Frame, type Hull, type Level, type Plan, type Problem, type Run } from "./core.ts";
import { boatName } from "./levels.ts";
import { crossingLabel, firstChange } from "./guide.ts";
import { departures } from "./planning.ts";
import { reviewTarget } from "./result-actions.ts";
import { solve } from "./solver.ts";

export interface BoatEvent {
  boat: string;
  kind: "depart" | "moving" | "wait" | "transfer" | "delivery" | "done" | "blocked" | "ready";
  text: string;
}
export interface DebriefFrame {
  tick: number;
  phase: number;
  events: BoatEvent[];
}
export interface Debrief {
  frames: DebriefFrame[];
  summary: string;
  issue?: {
    title: string;
    reason: string;
    advice: string;
    boat: string;
    tick: number;
    destination?: string;
  };
}

const titles: Record<Problem["code"], string> = {
  early: "Маяк ещё погашен", phase: "Пролив закрыт", collision: "Пролив занят", late: "Срок истёк",
  transfer: "Рано забирать письмо", route: "Нет прямого пути",
  moving: "Приказ в пути", finished: "Приказ после доставки", format: "Неверный приказ",
};
const name = (id: string) => "«" + boatName(id) + "»";
const port = (l: Level, id: string) => l.ports.find(p => p.id === id)?.name ?? "неизвестный порт";

function underway(l: Level, h: Hull) {
  const lane = l.lanes[h.lane];
  const from = lane.a === h.dest ? lane.b : lane.a;
  return port(l, from) + " → " + port(l, h.dest) + " · к такту " + h.eta;
}

function event(l: Level, plan: Plan, frame: Frame, h: Hull, last: boolean, problem?: Problem): BoatEvent {
  const { tick } = frame;
  const boat = h.id;
  const entry = (kind: BoatEvent["kind"], text: string) => ({ boat, kind, text });
  const spec = l.boats.find(b => b.id === boat)!;
  const here = port(l, h.port);
  const order = plan[boat]?.[tick];
  // Landings are committed before the engine checks simultaneous departures.
  if (h.arrived === tick) return entry("delivery", here + " · письмо доставлено");
  if (last && problem?.boats.includes(boat)) {
    if (problem.code === "late")
      return entry("blocked", h.lane >= 0 ? underway(l, h) : here + " · цель «" + port(l, spec.goal) + "»");
    if (problem.code === "format") return entry("blocked", here + " · приказ не прочитан");
    if (h.lane < 0 && order) return entry("blocked", here + " → " + port(l, order) + " · выход отменён");
  }
  if (h.arrived !== null) return entry("done", here + " · доставлено на такте " + h.arrived);
  if (h.lane >= 0) return entry("moving", underway(l, h));
  if (last) return entry("ready", here + (problem && order ? " · выход отменён" : " · у причала"));
  const source = spec.from && !h.eta ? frame.hulls.find(b => b.id === spec.from) : undefined;
  if (!order) {
    if (source && (source.arrived === null || source.arrived === tick))
      return entry("wait", here + " · ждёт письмо от лодки " + name(source.id));
    if (source) return entry("wait", here + " · письмо готово");
    return entry("wait", here + (tick && h.eta === tick ? " · прибытие и постой" : " · постой"));
  }
  const lane = l.lanes.find(e => (e.a === h.port && e.b === order) || (e.b === h.port && e.a === order))!;
  const route = here + " → " + port(l, order) + " · к такту " + (tick + lane.length);
  return source ? entry("transfer", "Письмо с лодки " + name(source.id) + " · " + route) : entry("depart", route);
}

function explain(l: Level, plan: Plan, frame: Frame, p: Problem): string {
  const at = p.tick;
  const vessel = (id: string) => frame.hulls.find(h => h.id === id)!;
  const h = vessel(p.boats[0]);
  const who = name(h.id), here = port(l, h.port);
  const order = plan[h.id]?.[at];
  switch (p.code) {
    case "phase": {
      const lane = l.lanes[p.lane!];
      let closed = at;
      while (lane.phases.includes(closed % l.period)) closed++;
      return who + " · " + here + " → " + port(l, order) + ". На такте " + closed +
        " (фаза " + closed % l.period + ") пролив закрыт." +
        (lane.length > 1 ? " Нужны открытые фазы на весь путь." : "");
    }
    case "collision": {
      const lane = l.lanes[p.lane!];
      const reach = port(l, lane.a) + " — " + port(l, lane.b);
      const occupant = frame.hulls.find(b => b.lane === p.lane);
      const other = p.boats.filter(id => id !== occupant?.id);
      const incoming = other.map(name).join(" и ");
      return occupant
        ? "Пролив " + reach + " занят лодкой " + name(occupant.id) + " до такта " + occupant.eta +
          ". " + incoming + (other.length === 1 ? " выходит" : " выходят") + " слишком рано."
        : incoming + " одновременно входят в пролив " + reach + ". В нём место для одной лодки.";
    }
    case "early":
      return who + " придёт в порт «" + port(l, order) + "» на такте " + (at + l.lanes[p.lane!].length) +
        ". Его огонь зажжётся на такте " + l.boats.find(b => b.id === h.id)!.due + ".";
    case "late": {
      const goal = (id: string) => port(l, l.boats.find(b => b.id === id)!.goal);
      if (p.boats.length > 1)
        return "Срок доставки — такт " + at + ". " + p.boats.map(id => name(id) + " → " + goal(id)).join(", ") + ".";
      const where = h.lane >= 0 ? " в пути. " + underway(l, h) : " ещё в порту «" + here + "»";
      return who + where + ". Срок доставки в порт «" + goal(h.id) + "» — такт " + at + ".";
    }
    case "transfer": {
      const recipient = l.boats.find(b => b.from && p.boats.includes(b.id) && p.boats.includes(b.from))!;
      const sender = vessel(recipient.from!);
      const place = "порт «" + port(l, recipient.start) + "»";
      const arrival = sender.arrived ?? (sender.dest === recipient.start ? sender.eta : null);
      if (arrival === null)
        return name(recipient.id) + " ждёт письмо. Сначала " + name(sender.id) +
          " должна доставить его в " + place + ". Передача возможна тактом позже.";
      return name(sender.id) + " · " + place + ", прибытие на такте " + arrival + ". " +
        name(recipient.id) + " может забрать письмо с такта " + (arrival + 1) + ".";
    }
    case "route":
      return order === h.port ? who + " уже в порту «" + here + "». Для постоя оставьте ячейку пустой."
        : who + " в порту «" + here + "». В порт «" + port(l, order) + "» нет прямого прохода.";
    case "moving":
      return who + " ещё в пути. " + underway(l, h) + ". Во время перехода команды не нужны.";
    case "finished":
      return who + " доставила письмо в порт «" + here + "» на такте " + h.arrived + ". Дальше лодка остаётся у причала.";
    case "format":
      return who + " · не удалось прочитать приказ. Выберите порт или постой.";
  }
}

// Try a single repair first, including orders earlier than the visible problem.
// A different plan can win with just one edit only if that edit takes effect
// by the fault and is a legal departure (or a wait) in the unchanged prefix.
function repair(l: Level, plan: Plan, run: Run, preferred: string) {
  const problem = run.problem!;
  const boats = [preferred, ...l.boats.map(b => b.id).filter(id => id !== preferred)];
  const start = problem.tick - Number(problem.code === "late");
  for (let tick = start; tick >= 0; tick--) {
    const frame = run.frames[tick];
    for (const boat of boats) {
      const row = [...plan[boat]];
      for (const destination of ["", ...departures(l, plan, frame, boat).keys()]) {
        if (destination === plan[boat][tick]) continue;
        row[tick] = destination;
        if (simulate(l, { ...plan, [boat]: row }).status === "won")
          return { boat, tick, destination };
      }
    }
  }
  try {
    const result = solve(l, undefined, plan).plan;
    if (result) return firstChange(l, plan, result, preferred);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "solver budget") throw error;
  }
}

export function debrief(level: Level, plan: Plan, run: Run): Debrief {
  const last = run.frames.at(-1)!;
  let count = 0;
  const frames = run.frames.map(frame => ({
    tick: frame.tick, phase: frame.tick % level.period,
    events: frame.hulls.map(hull => {
      const action = event(level, plan, frame, hull, frame === last, run.problem);
      if (action.kind === "depart" || action.kind === "transfer") count++;
      return action;
    }),
  }));
  const delivered = last.hulls.filter(h => h.arrived !== null).length;
  const summary = "Доставлено " + delivered + " из " + level.boats.length + " · " + crossingLabel(count);
  const p = run.problem;
  if (!p) return { frames, summary };
  const culprit = p.boats.find(id => last.hulls.find(h => h.id === id)?.port) ?? p.boats[0];
  const focus = reviewTarget(level, plan, p, culprit);
  const edit = p.code === "format" ? undefined : repair(level, plan, run, focus.boat);
  const { boat, tick } = edit ?? focus;
  const order = !edit ? "Проверьте приказ." : edit.destination
    ? "Выберите порт «" + port(level, edit.destination) + "»." : "Уберите приказ, оставьте такт пустым.";
  return {
    frames, summary,
    issue: {
      title: "Такт " + p.tick + " · " + titles[p.code],
      reason: explain(level, plan, last, p),
      advice: name(boat) + ", такт " + tick + ". " + order,
      boat, tick, destination: edit?.destination,
    },
  };
}
