import type { Level, Run } from "./core.ts";

// Show each boat exactly once. If a delivery hasn't happened in the
// accepted prefix, the deadline remains visible, even after an error.
export function signals(level: Level, run: Run) {
  const final = run.frames.at(-1)!.hulls;
  const port = (id: string) => level.ports.find(p => p.id === id)!.name;
  return Array.from({ length: level.horizon + 1 }, (_, t) => {
    const landing = level.boats.filter((_, i) => final[i].arrived === t);
    const due = level.boats.filter((b, i) => b.due === t && final[i].arrived === null);
    const ships = [...landing, ...due];
    const details = ships.map(b => b.id + " → " + port(b.goal) + (landing.includes(b)
      ? " · прибытие" : level.exact ? " · сигнал" : " · срок"));
    const blocked = run.problem?.tick === t && run.problem.code !== "late";
    if (blocked) details.push("Ошибка в расписании");
    const mark = blocked ? "stop" : !ships.length ? "" : !landing.length ? "due" :
      due.length ? "partial" : "landed";
    return { mark, ships: ships.map(b => b.id).join(""), details: details.join(", ") };
  });
}

// Keep one native range control for touch, keyboard and assistive technology.
// Scrubbing a fixed plan moves the cursor without rebuilding the markers.
export function mountBand(input: HTMLInputElement, rail: HTMLElement) {
  let previous: Run | undefined;
  let ticks: HTMLElement[] = [];
  let labels: string[] = [];
  let cursor = -1;
  return (level: Level, run: Run, at: number) => {
    if (run !== previous) {
      previous = run;
      input.max = String(level.horizon);
      if (ticks.length !== level.horizon + 1) {
        ticks = Array.from({ length: level.horizon + 1 }, (_, i) => {
          const el = document.createElement("span");
          el.textContent = String(i);
          el.style.left = (100 * i / level.horizon) + "%";
          return el;
        });
        rail.replaceChildren(...ticks);
        cursor = -1;
      }
      labels = signals(level, run).map(({ mark, ships, details }, i) => {
        const el = ticks[i];
        if (ships) el.dataset.ships = ships;
        else delete el.dataset.ships;
        el.dataset.mark = mark;
        return "Такт " + i + " из " + level.horizon + ", фаза " + i % level.period +
          (details ? ". " + details : "");
      });
    }
    if (cursor !== at) {
      ticks[cursor]?.removeAttribute("data-now");
      ticks[at].setAttribute("data-now", "");
      rail.style.setProperty("--sailed", (100 * at / level.horizon) + "%");
      cursor = at;
    }
    input.value = String(at);
    input.setAttribute("aria-valuetext", labels[at]);
  };
}
