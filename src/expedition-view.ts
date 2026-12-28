import { expeditions, satisfied, type Stop } from "./expeditions.ts";
import { levels } from "./levels.ts";
import { goals } from "./goals.ts";
import { crossingLabel } from "./guide.ts";
import type { Category } from "./records.ts";
import type { Level } from "./core.ts";
import { panorama } from "./panorama.ts";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Game = {
  complete: (id: string) => boolean;
  medals: (level: Level) => Category[];
  launch: (index: number, trip: number) => void;
  sound: () => void;
};

function goalOf(stop: Stop) {
  const target = goals(levels[stop.index]);
  switch (stop.goal) {
    case "stamp": return "Доставить почту";
    case "fastest": return "Экспресс · такт " + target.fastest;
    case "fewest": return "Точный курс · " + crossingLabel(target.fewest);
    case "both": return target.together ? "Обе награды" : "Обе награды за два рейса";
  }
}

// Progress is derived from the existing stamps and verified personal bests.
// Only the choice to travel with a particular expedition is tab-local.
export function mountTrips(game: Game) {
  const select = get<HTMLSelectElement>("trip-select");
  const key = "tidepost.trip.v1";
  let current = -1;
  let position = -1;
  let viewed = -1;
  const done = (s: Stop) => {
    const l = levels[s.index];
    return satisfied(s.goal, game.complete(l.id), s.goal === "stamp" ? [] : game.medals(l));
  };
  const finished = (idx: number) => expeditions[idx].stops.every(done);
  const active = () => position >= 0;
  function join(index: number, id: string) {
    const trip = expeditions[index];
    position = trip?.stops.findIndex(s => levels[s.index].id === id) ?? -1;
    current = active() ? index : -1;
    try {
      if (active()) sessionStorage.setItem(key, current + "/" + id);
      else sessionStorage.removeItem(key);
    } catch { /* Storage is optional. */ }
  }
  function checkSelection(id: string) {
    if (active() && levels[expeditions[current].stops[position].index].id !== id) join(-1, id);
  }
  function restore(id: string) {
    try {
      const saved = sessionStorage.getItem(key)?.split("/");
      if (saved?.length === 2 && saved[1] === id) join(Number(saved[0]), id);
    } catch { /* Keep the regular campaign. */ }
  }
  function banner() {
    get("trip-brief").hidden = !active();
    if (!active()) return;
    const trip = expeditions[current], stop = trip.stops[position];
    get("trip-title").textContent = trip.name + " · " + (position + 1) + " из " + trip.stops.length;
    get("stop-goal").textContent = (done(stop) ? "✓ " : "") + goalOf(stop);
    get("stop-tip").textContent = stop.tip;
  }
  function show(index: number) {
    viewed = index;
    const trip = expeditions[index];
    select.value = String(index);
    const states = trip.stops.map(done);
    const count = states.filter(Boolean).length;
    const all = count === states.length;
    get("trip-view").innerHTML = panorama(index, states);
    get("trip-count").textContent = all ? "Экспедиция завершена!" : "Пройдено " + count + " из " + states.length;
    get("trip-info").textContent = "Экспедиции · " + expeditions.filter((_, i) => finished(i)).length +
      " из " + expeditions.length;
    get("trip-intro").textContent = trip.intro;
    get("stops").replaceChildren(...trip.stops.map((stop, n) => {
      const l = levels[stop.index], item = document.createElement("button");
      const order = document.createElement("span"), title = document.createElement("b");
      const task = document.createElement("small"), status = document.createElement("span");
      order.textContent = String(n + 1);
      title.textContent = l.title;
      task.textContent = "№ " + Number(l.id.slice(3)) + " · " + goalOf(stop);
      status.textContent = states[n] ? "✓" : "›";
      status.setAttribute("aria-label", states[n] ? "Цель достигнута" : "Открыть");
      item.toggleAttribute("data-done", states[n]);
      if (current === index && position === n) item.setAttribute("aria-current", "true");
      item.dataset.id = l.id;
      item.append(order, title, task, status);
      item.onclick = () => game.launch(stop.index, index);
      return item;
    }));
    get("voyages").querySelector(".trip-page")!.scrollTop = 0;
  }
  function open() {
    select.replaceChildren(...expeditions.map((e, i) =>
      new Option((i + 1) + ". " + e.name + (finished(i) ? " ✓" : ""), String(i))));
    // Return to the active expedition, or suggest the first unfinished one.
    const first = expeditions.findIndex((_, i) => !finished(i));
    show(active() ? current : viewed >= 0 ? viewed : Math.max(0, first));
  }
  function turn(i: number) {
    game.sound();
    show((i + expeditions.length) % expeditions.length);
  }
  select.onchange = () => turn(Number(select.value));
  get("trip-prev").onclick = () => turn(viewed - 1);
  get("trip-next").onclick = () => turn(viewed + 1);

  function remaining() {
    if (!active()) return;
    const stop = expeditions[current].stops[position];
    if (done(stop)) return;
    const medals = game.medals(levels[stop.index]);
    if (stop.goal === "stamp") return "stamp";
    return stop.goal === "fewest" || (stop.goal === "both" && medals.includes("fastest")) ? "fewest" : "fastest";
  }
  function next() {
    if (!active() || remaining()) return;
    const stops = expeditions[current].stops;
    for (let n = 1; n < stops.length; n++) {
      const stop = stops[(position + n) % stops.length];
      if (!done(stop)) return levels[stop.index];
    }
  }
  function result(won: boolean) {
    get("trip-finish").hidden = get("retry-goal").hidden = true;
    get("stop-result")?.remove();
    if (!active() || !won) return;
    banner();
    const missing = remaining();
    const count = expeditions[current].stops.filter(done).length;
    const summary = document.createElement("strong");
    summary.className = "challenge";
    summary.id = "stop-result";
    summary.textContent = missing
      ? "Для экспедиции нужна ещё одна попытка. " + goalOf(expeditions[current].stops[position]) + "."
      : next() ? "Цель выполнена! Пройдено " + count + " из " + expeditions[current].stops.length + "."
        : "Экспедиция «" + expeditions[current].name + "» завершена!";
    get("result").append(summary);
    get("trip-finish").hidden = !!missing || !!next();
    get("retry-goal").hidden = !missing || missing === "stamp";
  }
  return { join, checkSelection, restore, banner, open, next, active, result, remaining, current: () => current,
    last: () => active() && expeditions[current].stops.every((s,i) => i === position ? !done(s) : done(s)) };
}
