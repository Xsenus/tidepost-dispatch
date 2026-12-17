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
export const levels: Level[] = raw.map(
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
levels.forEach(validate);
export const boatName = (id: string) => (id === "A" ? "Чайка" : "Крачка");
