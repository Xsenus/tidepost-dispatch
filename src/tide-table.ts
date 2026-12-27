import type { Lane, Level } from "./core.ts";

export type Window = { tick: number; eta: number; closed?: number; beyond: boolean };

export function windows(lane: Lane, period: number, horizon: number): Window[] {
  return Array.from({ length: horizon }, (_, tick) => {
    const eta = tick + lane.length;
    for (let t = tick; t < eta; t++) {
      if (!lane.phases.includes(t % period)) return { tick, eta, closed: t, beyond: eta > horizon };
    }
    return { tick, eta, beyond: eta > horizon };
  });
}

export function describe(row: Window[], tick: number, period: number) {
  const slot = row[tick];
  if (!slot) return "Расписание завершено.";
  const begin = "Такт " + tick + ". ";
  if (slot.beyond) return begin + "Переход закончится за пределами расписания.";
  if (slot.closed === undefined) return begin + "Проход открыт до прибытия на такте " + slot.eta + ".";
  const next = row.find(r => r.tick > tick && r.closed === undefined && !r.beyond);
  return begin + "Закрыто на такте " + slot.closed + " (фаза " + slot.closed % period + "). " +
    (next ? "Ближайший выход на такте " + next.tick + "." : "Других окон в расписании нет.");
}

// This panel is lazy. Scrubbing a tide never writes orders, simulates a win
// for credit or opens a hidden editor on narrow screens.
export function mountTides(jump: (tick: number) => void) {
  const panel = document.querySelector<HTMLDetailsElement>("#passages")!;
  const pick = document.querySelector<HTMLSelectElement>("#channel")!;
  const grid = document.getElementById("windows")!;
  const note = document.getElementById("window-note")!;
  let level: Level, displayed: Level | undefined, shown: Lane | undefined;
  let times: Window[] = [];
  let at = 0;
  function refresh() {
    if (!panel.open || !level) return;
    if (displayed !== level) {
      displayed = level;
      const port = (id: string) => level.ports.find(p => p.id === id)!.name;
      pick.replaceChildren(...level.lanes.map((e,i) =>
        new Option(port(e.a) + " ↔ " + port(e.b) + " · " + e.length + (e.length === 1 ? " такт" : " такта"), String(i))));
      const start = level.boats[0].start;
      pick.selectedIndex = Math.max(0, level.lanes.findIndex(e =>
        e.phases.length < level.period && (e.a === start || e.b === start)));
    }
    const lane = level.lanes[pick.selectedIndex];
    if (shown !== lane) {
      shown = lane;
      times = windows(lane, level.period, level.horizon);
      grid.replaceChildren(...times.map(({ tick, eta, closed, beyond }) => {
        const button = document.createElement("button"), symbol = document.createElement("small");
        button.textContent = String(tick);
        symbol.textContent = beyond ? "—" : closed !== undefined ? "×" : "→" + eta;
        button.toggleAttribute("data-outside", beyond);
        button.toggleAttribute("data-closed", closed !== undefined && !beyond);
        button.append(symbol);
        button.title = describe(times, tick, level.period);
        button.setAttribute("aria-label", button.title + " Показать прогноз.");
        button.onclick = () => jump(tick);
        return button;
      }));
    }
    for (const [i, child] of Array.from(grid.children).entries())
      child.setAttribute("aria-pressed", String(i === at));
    note.textContent = describe(times, at, level.period);
  }
  panel.ontoggle = refresh;
  pick.onchange = refresh;
  return (current: Level, tick: number) => {
    level = current;
    at = tick;
    refresh();
  };
}
