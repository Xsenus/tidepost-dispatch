import { simulate, type Level, type Plan } from "./core.ts";
import { radio, type Rescue } from "./rescues.ts";

export interface Shift extends Rescue {
  title: string;
  cards: string[];
}

function shift(number: number, title: string, message: string, slips: string, ...rows: string[]): Shift {
  return { ...radio(number, message, ...rows), title, cards: slips.split(" ") };
}

// Each slip names its boat and destination. Only the orders still legible
// in the log have times. No solved timetable ships with these challenges.
export const shifts: Shift[] = [
  shift(6, "Два огня",
    "От Плеса до Косова нужны две открытые фазы подряд. Вторую клетку перехода оставьте пустой.",
    "AD AK", "H----"),
  shift(99, "Освободить Рейд",
    "Канал свободен в тот же такт, когда встречная лодка причалила. Ещё один такт ожидания съест запас.",
    "AD BH", "H---", "----"),
  shift(42, "По кругу",
    "У каждой лодки свой пролив. Сравните начала двухтактных окон. Лодки могут идти одновременно.",
    "BK CH", "J---", "----", "----"),
  shift(62, "До смены фаз",
    "После выхода к Рейду «Крачка» три такта в пути. У «Чайки» отдельный срок доставки на Бересту.",
    "AH BD", "-----", "-J---"),
  shift(50, "Чья очередь",
    "«Крачке» надо с Рейда попасть на Маяк. Считайте такты от её последнего окна назад к Шлюзу.",
    "AJ BD BJ", "H---", "----"),
  shift(27, "Чужой причал",
    "У «Крачки» уже записан возврат к Шлюзу. Пока она в отлучке, проведите по каналу «Чайку».",
    "AJ BA BJ", "H--E--", "--H--D"),
  shift(13, "Свой конверт",
    "«Стриж» везёт свой конверт. Ему не нужно ждать, пока «Чайка» передаст письмо на Бересте.",
    "AH BK CK", "-----", "----D", "H-E--"),
  shift(88, "Две расписки",
    "Заложите по такту на обе передачи. Последний выход «Стрижа» уже записан, проверьте подход к Косе.",
    "AH BJ CK", "-------", "-------", "------D"),
  shift(56, "Две печати",
    "Лодки получают письма вместе, а проход к Рейду один. Сравните последние окна у Маяка и Яра.",
    "AH BD BJ CJ", "-----", "-----", "----E"),
  shift(69, "У ворот Маяка",
    "«Стриж» уже на подходе к Шлюзу, когда «Крачка» ждёт письмо. На путь к Маяку каждому нужны два такта.",
    "AH BK CD CK", "------", "----D-", "------"),
  shift(64, "Ответ с Рейда",
    "«Крачка» возвращается по каналу «Чайки». Между прибытием с письмом и обратным выходом нужен такт.",
    "AJ BH CD CK", "H-----", "------", "------"),
  shift(77, "Срезать угол",
    "У «Стрижа» отмечен заход в Шлюз. Найдите окно от Кедра к Каменному и проверьте обратный ход к Почте.",
    "AJ BK CA CW", "H------", "-----D-", "---H---"),
  shift(17, "Три флага",
    "Между Шлюзом и Рейдом должны пройти все три лодки. «Крачке» сначала нужно дождаться письма.",
    "AC AH BE BH CC", "-----", "-----", "H--F-"),
  shift(90, "Смена цикла",
    "Длинный переход от Косы к Яру заканчивается в новом цикле. Проверьте все три фазы подряд.",
    "AJ BH BK CE CF", "----D", "-----", "-----"),
  shift(38, "Порядок у Шлюза",
    "С Рейда к Маяку и к Косе выходят в одну фазу. Обе лодки надо провести к Рейду до этого окна.",
    "AH AJ BJ CF CJ", "--D---", "-AH-E-", "------"),
  shift(41, "Последняя сумка",
    "«Стриж» идёт от Маяка к Яру через Луга. Пока он в пути, найдите момент передачи письма у Кедра.",
    "AJ BE BK CD CS", "H-----", "------", "------"),
];

export function schedule(task: Shift, times: number[]): Plan | undefined {
  if (times.length !== task.cards.length) return;
  const plan: Plan = {};
  for (const [id, row] of Object.entries(task.plan)) plan[id] = row.slice();
  for (const [i, stamp] of task.cards.entries()) {
    const [boat, dest] = stamp;
    const tick = times[i];
    if (tick === -1) continue;
    if (!Number.isInteger(tick) || plan[boat]?.[tick] !== "") return;
    plan[boat][tick] = dest;
  }
  return plan;
}

// Moving a slip onto another one for the same boat exchanges their times.
// A different boat may always depart on the same tick.
export function assignTime(task: Shift, times: number[], index: number, tick: number) {
  const next = times.slice();
  if (tick !== -1) {
    const other = times.findIndex((t, i) => t === tick && task.cards[i][0] === task.cards[index][0]);
    if (other >= 0) next[other] = times[index];
  }
  next[index] = tick;
  return next;
}

export function shiftLog(store?: Pick<Storage, "getItem" | "setItem">) {
  const earned = new Set<Shift>();
  const key = (l: Level) => "tidepost.shift.v1." + l.id + "." + l.version;
  function won(l: Level, task: Shift, times: unknown) {
    if (!Array.isArray(times) || times.includes(-1)) return false;
    const plan = schedule(task, times);
    return !!plan && simulate(l, plan).status === "won";
  }
  function solved(l: Level, task: Shift) {
    if (earned.has(task)) return true;
    try {
      const raw = store?.getItem(key(l));
      return !!raw && raw.length < 128 && won(l, task, JSON.parse(raw));
    } catch { return false; }
  }
  function record(l: Level, task: Shift, times: number[]) {
    if (!won(l, task, times)) return false;
    earned.add(task);
    try {
      if (!store) return false;
      const old = store.getItem(key(l));
      if (old !== null) return old.length < 128 && won(l, task, JSON.parse(old));
      store.setItem(key(l), JSON.stringify(times));
      return true;
    } catch { return false; }
  }
  return { solved, record };
}
