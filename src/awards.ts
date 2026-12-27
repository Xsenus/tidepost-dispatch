import { boatName } from "./levels.ts";
import type { Level, Plan } from "./core.ts";
import { coach, crossingLabel } from "./guide.ts";
import { categories, earned, logbook, recordPrefix, type Category, type Voyage } from "./records.ts";
import { goals } from "./goals.ts";

const names = { fastest: "Экспресс", fewest: "Точный курс" };
const describe = (v: Voyage) => "такт " + v.fastest + " · " + crossingLabel(v.fewest);

function itinerary(level: Level, v: Voyage) {
  const place = (id: string) => level.ports.find(p => p.id === id)!.name;
  const fleet = document.createDocumentFragment();
  for (const boat of level.boats) {
    const line = document.createElement("li");
    const commands = v.plan[boat.id].flatMap((dest, t) => dest ? [t + " → " + place(dest)] : []);
    line.textContent = boatName(boat.id) + " · " + commands.join(", ");
    fleet.append(line);
  }
  return fleet;
}

type Game = {
  level: () => Level;
  plan: () => Plan;
  boat: () => string;
  completed: (id: string) => boolean;
  select: (boat: string, tick: number) => void;
  sound: () => void;
};

export function mountAwards(game: Game, store?: Storage) {
  const $ = (id: string) => document.getElementById(id)!;
  const book = logbook(store);
  const medals = (level: Level) => game.completed(level.id) ? earned(level, book.personal(level)) : [];
  let displayed: Level | undefined;
  let opened: Category | undefined;
  let edited: Plan | undefined;
  let route = false;
  let pending: { boat: string; tick: number } | undefined;

  function resetTip() {
    pending = undefined;
    $("goal-tip").hidden = true;
    $("coach").textContent = "Подсказать ход";
  }
  function paint() {
    const level = game.level();
    const target = goals(level);
    if (displayed !== level) {
      displayed = level;
      opened = undefined;
      route = false;
    }
    edited = game.plan();
    resetTip();
    const records = game.completed(level.id) ? book.personal(level) : {};
    for (const category of categories) {
      const button = $("award-" + category);
      const ok = records[category]?.[category] === target[category];
      const text = category === "fastest" ? "Такт " + target.fastest : crossingLabel(target.fewest);
      button.setAttribute("aria-label", names[category] + ". " + text + (ok ? ". Награда получена" : ". Цель"));
      button.setAttribute("aria-expanded", String(opened === category));
      button.toggleAttribute("data-earned", ok);
      button.querySelector("small")!.textContent = text;
    }
    $("goal-panel").hidden = !opened;
    if (!opened) return;
    const best = records[opened];
    const purpose = opened === "fastest"
      ? "Доставьте последнее письмо на такте " + target.fastest + "."
      : "Завершите рейс за " + crossingLabel(target.fewest) + ". Долгий проход считается один раз.";
    $("goal-rule").textContent = purpose + (target.together
      ? " Обе награды можно взять за один рейс."
      : " Здесь нужны два разных рейса. Первая награда останется у вас.");
    $("personal").textContent = best ? "Ваш рекорд — " + describe(best) + "." : "Рекорд появится после успешного рейса.";
    $("show-best").hidden = !best;
    $("show-best").setAttribute("aria-expanded", String(route));
    $("show-best").textContent = route ? "Скрыть маршрут" : "Ваш маршрут";
    $("record-route").hidden = !best || !route;
    $("record-route").replaceChildren(...(best && route ? [itinerary(level, best)] : []));
  }

  for (const key of categories) {
    $("award-" + key).onclick = () => {
      opened = opened === key ? undefined : key;
      route = false;
      game.sound();
      paint();
    };
  }
  $("show-best").onclick = () => {
    route = !route;
    game.sound();
    paint();
  };
  $("coach").onclick = () => {
    if (!opened) return;
    game.sound();
    if (pending && edited === game.plan()) {
      const { boat, tick } = pending;
      pending = undefined;
      $("coach").textContent = "Подсказать ход";
      game.select(boat, tick);
      return;
    }
    const { message, edit } = coach(game.level(), game.plan(), game.boat(), opened);
    $("goal-tip").textContent = message;
    $("goal-tip").hidden = false;
    pending = edit;
    if (edit) $("coach").textContent = "К нужному такту";
  };

  window.addEventListener("storage", event => {
    if (event.key !== null && !event.key.startsWith(recordPrefix)) return;
    book.invalidate(event.key);
    if (event.key === null || event.key.startsWith(recordPrefix + game.level().id + ".")) paint();
  });

  return {
    medals,
    personal: book.personal,
    update() {
      if (displayed !== game.level() || edited !== game.plan()) paint();
    },
    record(writable: boolean) {
      const result = book.submit(game.level(), game.plan(), writable);
      paint();
      return result?.saved ?? false;
    },
  };
}
