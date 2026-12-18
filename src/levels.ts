import { campaignFortySecond } from "./campaign-forty-second.ts";
import { campaignFortyFirst } from "./campaign-forty-first.ts";
import { campaignFortieth } from "./campaign-fortieth.ts";
import { campaignThirtyNinth } from "./campaign-thirty-ninth.ts";
import { campaignThirtyEighth } from "./campaign-thirty-eighth.ts";
import { campaignThirtySeventh } from "./campaign-thirty-seventh.ts";
import { campaignThirtySixth } from "./campaign-thirty-sixth.ts";
import { campaignThirtyFifth } from "./campaign-thirty-fifth.ts";
import { campaignThirtyFourth } from "./campaign-thirty-fourth.ts";
import { campaignThirtyThird } from "./campaign-thirty-third.ts";
import { campaignThirtySecond } from "./campaign-thirty-second.ts";
import { campaignThirtyFirst } from "./campaign-thirty-first.ts";
import { campaignThirtieth } from "./campaign-thirtieth.ts";
import { campaignTwentyNinth } from "./campaign-twenty-ninth.ts";
import { campaignTwentyEighth } from "./campaign-twenty-eighth.ts";
import { campaignTwentySeventh } from "./campaign-twenty-seventh.ts";
import { campaignTwentySixth } from "./campaign-twenty-sixth.ts";
import { campaignTwentyFifth } from "./campaign-twenty-fifth.ts";
import { campaignTwentyFourth } from "./campaign-twenty-fourth.ts";
import { campaignTwentyThird } from "./campaign-twenty-third.ts";
import { campaignTwentySecond } from "./campaign-twenty-second.ts";
import { campaignTwentyFirst } from "./campaign-twenty-first.ts";
import { campaignTwentieth } from "./campaign-twentieth.ts";
import { campaignNineteenth } from "./campaign-nineteenth.ts";
import { campaignEighteenth } from "./campaign-eighteenth.ts";
import { campaignSeventeenth } from "./campaign-seventeenth.ts";
import { campaignSixteenth } from "./campaign-sixteenth.ts";
import { campaignFifteenth } from "./campaign-fifteenth.ts";
import { campaignFourteenth } from "./campaign-fourteenth.ts";
import { campaignThirteenth } from "./campaign-thirteenth.ts";
import { campaignTwelfth } from "./campaign-twelfth.ts";
import { campaignEleventh } from "./campaign-eleventh.ts";
import { campaignTenth } from "./campaign-tenth.ts";
import { campaignNinth } from "./campaign-ninth.ts";
import { campaignEighth } from "./campaign-eighth.ts";
import { campaignSeventh } from "./campaign-seventh.ts";
import { campaignSixth } from "./campaign-sixth.ts";
import { campaignFifth } from "./campaign-fifth.ts";
import { campaignFourth } from "./campaign-fourth.ts";
import { campaignThird } from "./campaign-third.ts";
import { campaignSecond } from "./campaign-second.ts";
import { campaign, type Study } from "./campaign.ts";
import {
  validate,
  type Level,
  type Port,
  type Lane,
  type Boat,
} from "./core.ts";
const p = (id: string, name: string, x: number, y: number): Port => ({
  id,
  name,
  xy: [x, y],
});
const full = [0, 1, 2, 3];
const e = (a: string, b: string, phases = full, length = 1): Lane => ({
  a,
  b,
  length,
  phases,
});
const boat = (
  id: string,
  start: string,
  goal: string,
  due: number,
  from?: string,
): Boat => ({ id, start, goal, due, ...(from ? { from } : {}) });
const light = p("D", "Маяк", 82, 48),
  home = p("A", "Почта", 16, 51),
  hub = p("H", "Береста", 49, 41);
// IDs and gameplay revisions are permanent; array order is only presentation.
const raw: [string, number, string, string, string, Port[], Lane[], Boat[]][] =
  [
    [
      "TP-0001",
      1,
      "Письмо смотрителю",
      "Проведите «Чайку» от Почты через Бересту к Маяку до такта 2.",
      "Оба канала открыты. Запланируйте два перехода подряд.",
      [home, hub, light],
      [e("A", "H"), e("H", "D")],
      [boat("A", "A", "D", 2)],
    ],
    [
      "TP-0002",
      1,
      "Обмелевший вход",
      "Вход к Маяку свободен только в фазу 2. Доставьте письмо до такта 3.",
      "Оставьте у почты пустой такт или подождите на Бересте.",
      [home, hub, light],
      [e("A", "H"), e("H", "D", [2])],
      [boat("A", "A", "D", 3)],
    ],
    [
      "TP-0003",
      1,
      "Две бухты",
      "Выберите прямой пролив по приливу или обойдите острова южнее.",
      "Оба маршрута успевают. Обход через юг открыт постоянно.",
      [home, p("H", "Северная", 44, 24), p("S", "Южная", 50, 78), light],
      [e("A", "H", [1]), e("H", "D"), e("A", "S", full, 2), e("S", "D")],
      [boat("A", "A", "D", 3)],
    ],
    [
      "TP-0004",
      1,
      "Общий фарватер",
      "Две лодки делят один узкий канал. Чайка должна прибыть к 3, Крачка к 4.",
      "Первый проход отдайте Чайке. Крачка может подождать один такт.",
      [
        p("A", "Почта", 13, 23),
        p("B", "Амбар", 13, 77),
        p("H", "Шлюз", 36, 50),
        p("C", "Отмель", 64, 50),
        p("D", "Маяк", 87, 23),
        p("E", "Яр", 87, 77),
      ],
      [e("A", "H"), e("B", "H"), e("H", "C", [1, 2]), e("C", "D"), e("C", "E")],
      [boat("A", "A", "D", 3), boat("B", "B", "E", 4)],
    ],
    [
      "TP-0005",
      1,
      "Марка с пересадкой",
      "Чайка приносит письмо на Бересту. На следующем такте его сможет забрать Крачка.",
      "Если Чайка прибыла в 1, вторая лодка может забрать письмо только с 2.",
      [home, hub, light],
      [e("A", "H"), e("H", "D", [2])],
      [boat("A", "A", "H", 1), boat("B", "H", "D", 3, "A")],
    ],
  ];
const tutorial: Level[] = raw.map(
  ([id, version, title, brief, hint, ports, lanes, boats]) => ({
    id,
    version,
    title,
    brief,
    hint,
    ports,
    lanes,
    boats,
    horizon: Math.max(...boats.map((b) => b.due)),
    period: 4,
  }),
);

const authored = [
  ...campaign,
  ...campaignSecond,
  ...campaignThird,
  ...campaignFourth,
  ...campaignFifth,
  ...campaignSixth,
  ...campaignSeventh,
  ...campaignEighth,
  ...campaignNinth,
  ...campaignTenth,
  ...campaignEleventh,
  ...campaignTwelfth,
  ...campaignThirteenth,
  ...campaignFourteenth,
  ...campaignFifteenth,
  ...campaignSixteenth,
  ...campaignSeventeenth,
  ...campaignEighteenth,
  ...campaignNineteenth,
  ...campaignTwentieth,
  ...campaignTwentyFirst,
  ...campaignTwentySecond,
  ...campaignTwentyThird,
  ...campaignTwentyFourth,
  ...campaignTwentyFifth,
  ...campaignTwentySixth,
  ...campaignTwentySeventh,
  ...campaignTwentyEighth,
  ...campaignTwentyNinth,
  ...campaignThirtieth,
  ...campaignThirtyFirst,
  ...campaignThirtySecond,
  ...campaignThirtyThird,
  ...campaignThirtyFourth,
  ...campaignThirtyFifth,
  ...campaignThirtySixth,
  ...campaignThirtySeventh,
  ...campaignThirtyEighth,
  ...campaignThirtyNinth,
  ...campaignFortieth,
  ...campaignFortyFirst,
  ...campaignFortySecond,
];
export const levels = [...tutorial, ...authored.map(([level]) => level)];
levels.forEach(validate);
const foundation: Study[] = [
  {
    id: "TP-0001",
    family: "первый прогноз",
    tier: 1,
    objective: "Уложить два простых перехода в срок.",
  },
  {
    id: "TP-0002",
    family: "первый прилив",
    tier: 1,
    objective: "Переждать открытие единственного пролива.",
  },
  {
    id: "TP-0003",
    family: "выбор маршрута",
    tier: 1,
    objective: "Сравнить короткое окно с постоянно открытым обходом.",
  },
  {
    id: "TP-0004",
    family: "очерёдность доставки",
    tier: 1,
    objective: "Распределить два однотактных прохода по срокам.",
  },
  {
    id: "TP-0005",
    family: "первая передача",
    tier: 1,
    objective: "Отправить вторую лодку после обязательного такта пересадки.",
  },
];
export const study: ReadonlyMap<string, Study> = new Map(
  [...foundation, ...authored.map(([, meta]) => meta)].map((meta) => [
    meta.id,
    meta,
  ]),
);
export function chapter(id: string) {
  const n = Number(id.slice(3));
  const i = Math.floor((n - 1) / 8) + 1;
  return {
    number: String(i).padStart(2, "0"),
    name:
      [
        "Первые воды",
        "Пересадки",
        "Три маршрута",
        "Узкие окна",
        "Перекрёстки",
        "Ночные пересадки",
        "Сигналы у бакенов",
        "Чужие расписания",
        "Дальняя смена",
        "Дежурные окна",
        "Пересадки на пределе",
        "Последний прилив",
        "Очереди у шлюза",
        "Развилки эстафеты",
        "Большая смена",
        "Почта через эстафету",
        "Встречные рейсы",
        "За вторым приливом",
        "Малая смена",
        "Ответные рейсы",
        "Последняя накладная",
        "Тихие причалы",
        "После пересадки",
        "К последнему окну",
        "Короткие дороги",
        "Письма и порты",
        "Смена у створа",
        "Линии на карте",
        "Запечатанные письма",
        "Возвращение с приливом",
        "Разные берега",
        "Проверка маршрута",
        "Адрес на конверте",
        "Пролив в обе стороны",
        "Ответные берега",
        "Время выдачи",
        "Запас по тактам",
        "Соседние берега",
        "Имена на марках",
        "Время у берега",
        "Пути и повороты",
        "Два письма у причала",
        "Разные пристани",
        "Встречные окна",
        "Печать отправителя",
        "Разные сроки",
        "Запасной проход",
        "Точный получатель",
        "Чужой причал",
        "Право на ход",
        "Сумка и обратный рейс",
        "Первая развилка",
        "Расчёт на берегу",
        "Эстафета и встреча",
        "Свои окна",
        "Полосы и развилки",
        "Выдача на границе",
        "Срок зависит от берега",
        "Окно общей полосы",
        "Право на выдачу",
        "Обороты воды",
        "Цена общей полосы",
        "Чьи часы идут быстрее",
        "Где ждать прилива",
        "Свободная вода",
        "Срок чужого письма",
        "Проверка курса",
        "Свои берега",
        "Пересадка по часам",
        "На чужом берегу",
        "Выбор перед выходом",
        "Цена раннего хода",
        "Короткие окна",
        "Рабочий порядок",
        "Последняя выдача",
        "Простые разъезды",
        "Общий Шлюз",
        "Поздний такт",
        "Короткий прогноз",
        "Раздельные воды",
        "Общий ход",
        "Срок у берега",
        "Сумка и проход",
        "Соседние фарватеры",
        "Короткий приказ",
        "Письма навстречу",
        "Точный разъезд",
        "Выбор у берега",
        "Очередь писем",
        "Кому принадлежит окно",
        "Свободная полоса",
        "Сумка в пути",
        "Последний разъезд",
        "Берег и вода",
        "Часы выдачи",
        "Острова на рассвете",
        "Часы в проливе",
        "Разные письма",
        "Последняя полоса",
        "Новый берег",
        "Часы в пути",
        "Общее расписание",
        "Ранний проход",
        "Встречные часы",
        "После выдачи",
        "Три окна берега",
        "Общие полосы",
        "Сумка и прилив",
        "Первый разъезд",
        "Окна у берегов",
        "Выбор очереди",
        "Такты у причала",
        "Письмо в пути",
        "Очередь у берега",
        "Выход после паузы",
        "Сумки и сроки",
        "На краю цикла",
        "Повороты у Шлюза",
        "Выбор при встрече",
        "После передачи",
        "Когда лодка свободна",
        "Разные сроки",
        "Сумка дальше",
        "Письмо в пути",
        "Последняя доставка",
      ][i - 1] ?? "Дальние воды",
  };
}
const names: Record<string, string> = { A: "Чайка", B: "Крачка", C: "Стриж" };
export const boatName = (id: string) => names[id] ?? id;
