import { levels, boatName } from "./levels.ts";
import { bearings, joint, jointHint, pennants, races, unisonPrefix, watches } from "./unison.ts";
import type { Signal } from "./audio.ts";
import type { Level, Plan, Run } from "./core.ts";

const get = (id: string) => document.getElementById(id)!;
const byLevel = new Map(races.map((item, i) => [levels[item.index], i]));
const number = (i: number) => String(i + 1).padStart(2, "0");

// Four cloth colours and eight naval patterns. Only authored paths enter SVG.
const patterns = [
  "M7 5h7v24H7zm15 0h7v24h-7z", "M7 16 32 5v24Z",
  "M10 5h9v12h-9zm9 12h9v12h-9z", "M6 6h6l18 23h-6ZM6 28 24 5h6L12 28Z",
  "M6 5h27v8H6Zm0 16h27v8H6Z", "M7 14h24v6H7zm8-9h6v24h-6z",
  "M18 7l9 10-9 10-9-10Z", "M8 17 17 5h6l-9 12 9 12h-6Zm13 0 9-12h5l-9 12 9 12h-5Z",
];
function signal(i: number) {
  const color = ["#b93f26", "#116765", "#234978", "#76355a"][races[i].group];
  return `<svg viewBox="0 0 44 44" class="race-flag" aria-hidden="true">
    <path d="M5 3v38" stroke="#815123" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="5" cy="3" r="2.8" fill="#d29640"/>
    <path d="M7 5h34l-10 12 10 12H7Z" fill="${color}"/>
    <path d="${patterns[i % 8]}" fill="#ffdf8b"/>
    <path d="M7 5h34l-10 12 10 12H7ZM7 6v22" fill="none" stroke="#322739" stroke-width=".8"/>
    <path d="M7 5q7 9 14 7t14 1l-4 4 10 12H7Z" fill="#112341" opacity=".12"/>
  </svg>`;
}

interface Game {
  level(): Level;
  plan(): Plan;
  boat(): string;
  sound: Signal;
  launch(index: number): void;
  select(boat: string, tick: number): void;
}

export function mountUnison(game: Game, store?: Storage) {
  const log = pennants(store);
  const banner = get("race-brief"), next = get("race-next");
  const tip = get("race-tip"), coach = get("race-coach");
  const cards = get("race-cards"), tabs = get("race-tabs");
  let group = 0;
  let displayed: Level | undefined, edited: Plan | undefined;
  let suggestion: ReturnType<typeof jointHint>;
  let nextRace: number | undefined;

  const state = (i: number) => log.state(levels[races[i].index], races[i]);
  function showGroup(n: number) {
    group = n;
    const entry = watches[n];
    const won = races.map((_, i) => state(i) !== "missing");
    const total = won.filter(Boolean).length;
    get("race-score").textContent = "В один такт · " + total + " из " + races.length + " вымпелов";
    get("race-series").textContent = entry.title;
    get("race-story").textContent = "Доставьте все письма в один и тот же такт. " + entry.tip;
    for (const [i, button] of Array.from(tabs.children).entries()) {
      button.setAttribute("aria-pressed", String(n === i));
      const count = won.slice(8 * i, 8 * i + 8).filter(Boolean).length;
      button.textContent = "Серия " + (i + 1) + (count === 8 ? " ✓" : "");
      button.setAttribute("aria-label", button.textContent + " · " + watches[i].title + " · " + count + " из 8");
    }
    cards.replaceChildren(...entry.numbers.map((_, k) => {
      const i = n * 8 + k;
      const level = levels[races[i].index];
      const button = document.createElement("button");
      button.dataset.race = String(i);
      button.toggleAttribute("data-collected", won[i]);
      if (level === game.level()) button.setAttribute("aria-current", "true");
      button.innerHTML = signal(i);
      const label = document.createElement("span"), detail = document.createElement("small");
      detail.textContent = "№ " + level.id.slice(3) + " · " + level.boats.length + " лодки" + (won[i] ? " · Вымпел получен" : "");
      label.append(detail, level.title);
      button.append(label);
      button.onclick = () => game.launch(races[i].index);
      return button;
    }));
    cards.scrollTop = 0;
  }
  watches.forEach((_, i) => {
    const button = document.createElement("button");
    button.onclick = () => { game.sound.play("paper"); showGroup(i); };
    tabs.append(button);
  });
  function show() {
    const i = byLevel.get(game.level());
    showGroup(i === undefined ? group : races[i].group);
  }
  function receive(run: Run, writable: boolean) {
    const l = game.level(), i = byLevel.get(l);
    return i !== undefined && joint(run) && log.issue(l, races[i], game.plan(), writable);
  }
  function resetHint() {
    tip.hidden = true;
    suggestion = undefined;
    coach.textContent = "Совет по рейсу";
  }
  coach.onclick = () => {
    const l = game.level();
    if (!byLevel.has(l)) return;
    game.sound.play("hint");
    if (suggestion && edited === game.plan()) {
      const { boat, tick } = suggestion;
      resetHint();
      game.select(boat, tick);
      return;
    }
    if (tip.hidden) {
      tip.textContent = bearings[races[byLevel.get(l)!].index + 1];
      tip.hidden = false;
      coach.textContent = "Показать ход";
      return;
    }
    suggestion = jointHint(l, game.plan(), game.boat());
    if (!suggestion) return;
    const { boat, tick, destination } = suggestion;
    const target = l.ports.find(p => p.id === destination);
    tip.textContent = boatName(boat) + " · такт " + tick + " · " + (target ? "→ " + target.name : "Постой / в пути") + ".";
    tip.hidden = false;
    coach.textContent = "К нужному такту";
  };
  function update(run: Run, started: boolean) {
    const l = game.level(), i = byLevel.get(l);
    const changed = l !== displayed;
    displayed = l;
    if (changed) banner.hidden = i === undefined;
    if (i === undefined) { next.hidden = true; return; }
    if (changed) {
      get("race-signal").innerHTML = signal(i);
      get("race-title").textContent = "В один такт · Вымпел " + number(i) + " из " + races.length;
      get("race-rule").textContent = "Дополнительная цель — доставить все письма одновременно.";
    }
    if (changed || edited !== game.plan()) resetHint();
    edited = game.plan();
    const awarded = state(i);
    banner.toggleAttribute("data-earned", awarded !== "missing");
    const line = run.frames.at(-1)!;
    const times = line.hulls.map(h => h.id + " · " + (h.arrived ?? "—")).join("    ");
    const match = joint(run);
    const result = match ? started ? "Одновременный финиш!" : "Общий финиш в плане. Нажмите «Пуск»."
      : run.status === "won" ? "Лодки прибыли в разные такты." : "";
    get("race-times").textContent = (started ? "Доставка " : "По плану ") + times + "   " + result +
      (awarded === "saved" ? " ✓ Вымпел получен." : awarded === "session" ? " ✓ Вымпел только в этой вкладке." : "");
    coach.hidden = match;
    if (match && !tip.hidden) resetHint();
    next.hidden = !started || run.status !== "won" || awarded === "missing";
    if (!next.hidden) {
      nextRace = undefined;
      for (let d = 1; d < races.length; d++) {
        const j = (i + d) % races.length;
        if (state(j) === "missing") { nextRace = j; break; }
      }
      next.textContent = nextRace === undefined ? "Все вымпелы собраны · В атлас" : "К вымпелу " + number(nextRace) + " →";
    }
  }
  next.onclick = () => nextRace === undefined ? get("race-list").click() : game.launch(races[nextRace].index);
  window.addEventListener("storage", event => {
    if (event.key === null || event.key.startsWith(unisonPrefix)) {
      if (!get("race-page").hidden) showGroup(group);
    }
  });
  return { show, update, receive };
}
