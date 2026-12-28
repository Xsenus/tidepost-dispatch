import { simulate, type Frame, type Level, type Plan, type Problem } from "./core.ts";
import { boatName } from "./levels.ts";
import { solve } from "./solver.ts";
import { goals } from "./goals.ts";
import { crossings, type Category } from "./records.ts";

type Change = { boat: string; tick: number; destination: string };
export interface Advice {
  focus: string;
  reason: string;
  action: string;
  target?: Change;
}

// A recipient can precede its sender in the catalog. Choose by time, using
// the selected boat only to break ties between simultaneous corrections.
export function firstChange(level: Level, draft: Plan, suggestion: Plan, active: string) {
  for (let tick = 0; tick < level.horizon; tick++) {
    const different = level.boats.filter(({ id }) => draft[id]?.[tick] !== suggestion[id][tick]);
    if (different.length) {
      const boat = different.find(({ id }) => id === active)?.id ?? different[0].id;
      return { boat, tick, destination: suggestion[boat][tick] };
    }
  }
}

const lessons: Record<string, [string, string]> = {
  "TP-0001": [
    "Найдите остров между Почтой и Маяком.",
    "В строке такта выберите соседний порт. Лодка прибудет туда к следующему такту.",
  ],
  "TP-0002": [
    "Сверьте фазу у Маяка с тактом выхода из Бересты.",
    "Пустая строка даёт лодке подождать в порту. Прилив за это время сменит фазу.",
  ],
  "TP-0003": [
    "Сравните обе бухты. Успеть можно через каждую.",
    "На севере придётся ждать прилива. На юге лодка проведёт в пути два такта подряд.",
  ],
  "TP-0004": [
    "Сравните сроки доставки перед общим фарватером.",
    "В порту помещаются обе лодки. В проходе между Шлюзом и Отмелью поместится только одна.",
  ],
  "TP-0005": [
    "Разделите рейс между лодками на Бересте.",
    "Письмо можно забрать лишь на следующем такте после прибытия первой лодки.",
  ],
};

function explain(level: Level, draft: Plan, q: Problem, frames: Frame[], change: Change) {
  const port = (id: string) => "«" + level.ports.find(p => p.id === id)!.name + "»";
  const name = (id: string) => "«" + boatName(id) + "»";
  const atFault = frames.at(-1)!.hulls;
  const vessel = atFault.find(h => h.id === q.boats[0])!;
  const lane = q.lane === undefined ? undefined : level.lanes[q.lane];
  const channel = lane && port(lane.a) + " — " + port(lane.b);
  const t = q.tick;
  switch (q.code) {
    case "phase": {
      let closed = t;
      while (closed < t + lane!.length && lane!.phases.includes(closed % level.period)) closed++;
      return [
        `Проверьте прилив на участке ${channel} при выходе на такте ${t}.`,
        `На такте ${closed} (фаза ${closed % level.period}) проход закрыт.` +
          (lane!.length > 1 ? " Нужны открытые фазы на весь путь." : ""),
      ];
    }
    case "collision": {
      const occupied = atFault.find(h => h.lane === q.lane);
      return [
        `Такт ${t}. Проход ${channel} делят ${q.boats.map(name).join(" и ")}.`,
        occupied
          ? `${name(occupied.id)} освободит проход на такте ${occupied.eta}. Проверьте, будет ли он открыт по приливу.`
          : "Разведите выходы по времени или выберите разные проходы. Встречное движение тоже создаёт конфликт.",
      ];
    }
    case "moving":
      return [
        `Такт ${t}. ${name(vessel.id)} ещё в пути.`,
        `Прибытие в порт ${port(vessel.dest)} на такте ${vessel.eta}. До этого новую команду дать нельзя.`,
      ];
    case "route": {
      const to = draft[vessel.id][t];
      return [
        `Такт ${t}. ${name(vessel.id)} в порту ${port(vessel.port)}.`,
        to === vessel.port
          ? "Чтобы остаться в порту, выберите постой. Повторно указывать тот же порт нельзя."
          : `До порта ${port(to)} нет прямого прохода. Проверьте соседние острова.`,
      ];
    }
    case "finished":
      return [
        `Такт ${t}. ${name(vessel.id)} уже доставила письмо.`,
        `После прибытия в порт ${port(vessel.port)} на такте ${vessel.arrived} этой лодке больше не нужны команды.`,
      ];
    case "transfer": {
      const recipient = level.boats.find(b => q.boats.includes(b.id) && b.from && q.boats.includes(b.from))!;
      const sender = atFault.find(h => h.id === recipient.from)!;
      const arrival = sender.arrived ?? (sender.dest === recipient.start ? sender.eta : null);
      return [
        `Такт ${t}. ${name(recipient.id)} ещё ждёт письмо в порту ${port(recipient.start)}.`,
        arrival === null
          ? `Сначала письмо должна доставить лодка ${name(sender.id)}. Забрать его можно тактом позже.`
          : `${name(sender.id)} доставит письмо на такте ${arrival}. Забрать его можно с такта ${arrival + 1}.`,
      ];
    }
    case "early": {
      const ship = level.boats.find(b => b.id === vessel.id)!;
      return [
        name(ship.id) + " прибудет до сигнала.",
        "Маяк в порту " + port(ship.goal) + " горит только на такте " + ship.due + ".",
      ];
    }
    case "late": {
      const blank = !Object.values(draft).some(moves => moves.some(Boolean));
      if (blank && lessons[level.id]) return lessons[level.id];
      const { boat, tick, destination } = change;
      const b = level.boats.find(b => b.id === boat)!;
      const here = frames[tick].hulls.find(h => h.id === boat)!;
      const focus = blank
        ? `Начните с лодки ${name(boat)}. Её цель — порт ${port(b.goal)} к такту ${b.due}.`
        : `К такту ${t} не успевает ${name(vessel.id)}. Проверьте более ранние команды.`;
      if (!destination)
        return [focus, `Такт ${tick}. Попробуйте задержать выход лодки ${name(boat)} из порта ${port(here.port)}.`];
      const next = level.lanes.find(e =>
        (e.a === here.port && e.b === destination) || (e.b === here.port && e.a === destination),
      )!;
      const arrival = tick + next.length;
      const sender = frames[tick].hulls.find(h => h.id === b.from);
      const why = sender?.arrived != null && here.port === b.start
        ? `Письмо от лодки ${name(sender.id)} доступно с такта ${sender.arrived + 1}.`
        : `Такт ${tick}, фаза ${tick % level.period}. Из порта ${port(here.port)} есть открытый проход.`;
      return [focus, why + ` Прибытие на такте ${arrival}.`];
    }
    case "format":
      return ["Не удалось прочитать расписание.", "Проверьте команды в строках тактов."];
  }
}

function closest(level: Level, draft: Plan, minimize = false) {
  try {
    return solve(level, undefined, draft, minimize).plan;
  } catch (error) {
    // A future campaign might exceed the interactive budget. Do not block
    // planning or awarding the stamp if that happens.
    if (error instanceof Error && error.message === "solver budget") return null;
    throw error;
  }
}

/** Expose just one edit. The caller controls how many hint stages to reveal. */
export function guide(level: Level, draft: Plan, active: string): Advice {
  const { frames, problem } = simulate(level, draft);
  if (!problem)
    return {
      focus: "Все письма успевают к сроку.",
      reason: `Последняя доставка на такте ${frames.at(-1)!.tick}.`,
      action: "Расписание готово. Проверьте его в движении.",
    };
  const fallback = {
    focus: "Сверьте маршрут с условиями контракта.",
    reason: level.brief,
    action: level.hint,
  };
  const solution = closest(level, draft);
  if (!solution) return fallback;
  const target = firstChange(level, draft, solution, active);
  if (!target) return fallback;
  const [focus, reason] = explain(level, draft, problem, frames, target);
  const { boat, tick, destination } = target;
  const command = destination
    ? "→ " + level.ports.find(p => p.id === destination)!.name
    : "Постой / в пути";
  return { focus, reason, action: `${boat} · ${boatName(boat)}, такт ${tick} — выберите «${command}».`, target };
}

/** Suggest one change towards a medal, keeping as much of the draft as
 * possible. Speed caps each deadline, then uses distance to break ties. */
export function coach(level: Level, draft: Plan, active: string, key: Category) {
  const target = goals(level);
  const current = simulate(level, draft);
  const finish = current.frames.at(-1)!.tick;
  const value = key === "fastest" ? finish : crossings(draft, finish);
  if (current.status === "won" && value === target[key])
    return { message: "Цель достигнута в плане. Запустите рейс для проверки." };
  const spec = key === "fastest" ? {
    ...level,
    boats: level.boats.map(b => ({ ...b, due: Math.min(target.fastest, b.due) })),
  } : level;
  const answer = closest(spec, draft, true);
  const edit = answer && firstChange(level, draft, answer, active);
  if (!edit) return { message: "Проверьте сроки и окна прилива." };
  const { boat, tick, destination } = edit;
  const action = destination
    ? "→ " + level.ports.find(p => p.id === destination)!.name
    : "оставьте такт пустым";
  return { message: boatName(boat) + ", такт " + tick + " · " + action + ".", edit };
}

export function crossingLabel(used: number) {
  const last = used % 10;
  const noun = used >= 11 && used <= 14 ? "переходов" :
    last === 1 ? "переход" : last >= 2 && last <= 4 ? "перехода" : "переходов";
  return used + " " + noun;
}

/** Only accepted departures before victory count, regardless of duration. */
export function challenge(level: Level, plan: Plan, finishTick: number): string {
  const { fewest } = goals(level);
  const used = crossings(plan, finishTick);
  return used === fewest
    ? "Точный курс! Минимум — " + crossingLabel(used) + "."
    : crossingLabel(used) + ". Попробуйте за " + fewest + "!";
}
