import { type Level, type Plan, type Run } from "./core.ts";
import { boatName } from "./levels.ts";

export type Cell = { boat: string; tick: number };
export type Change = Cell & { destination: string };

// Derive transit and delivery from the accepted prefix only. After a block
// there may still be orders, but no reliable positions.
export function cells(level: Level, plan: Plan, run: Run) {
  const port = (id: string) => level.ports.find(p => p.id === id)!.name;
  return Array.from({length: level.horizon}, (_, tick) => level.boats.map(({ id }, i) => {
    const command = plan[id][tick];
    const hull = run.frames[tick]?.hulls[i];
    const error = tick === run.problem?.tick && run.problem.boats.includes(id);
    const state = command ? "order" : !hull ? "blank" : hull.arrived !== null ? "done"
      : hull.lane >= 0 ? "moving" : "wait";
    const label = command ? port(command) : state === "done" ? "✓" : state === "moving" ? "⋯" : "—";
    const description = command ? "в порт «" + label + "»" : state === "done" ? "доставлено"
      : state === "moving" ? "в пути до такта " + hull.eta : state === "wait" ? "ожидание" : "нет приказа";
    return { boat: id, tick, state, label, error, description };
  }));
}

// Reuse the same buttons during editing so focus and scroll position survive
// changes of boat, correction, undo, and playback.
export function mountOrders(root: HTMLElement, select: (cell: Cell) => void) {
  let level: Level | undefined;
  let plan: Plan | undefined;
  let controls: HTMLButtonElement[][] = [];
  let previous: HTMLButtonElement | undefined;
  let changed: HTMLButtonElement | undefined;
  const button = (cell?: Cell) => cell && level
    ? controls[cell.tick]?.[level.boats.findIndex(b => b.id === cell.boat)] : undefined;

  function build(l: Level) {
    level = l;
    previous = changed = undefined;
    plan = undefined;
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const text of ["Такт", ...l.boats.map(b => b.id + " · " + boatName(b.id))]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = text;
      header.append(th);
    }
    const body = table.createTBody();
    controls = Array.from({ length: l.horizon }, (_, tick) => {
      const tr = body.insertRow();
      const title = document.createElement("th");
      title.scope = "row";
      title.textContent = String(tick);
      tr.append(title);
      return l.boats.map(({id:boat}, i) => {
        const b = document.createElement("button");
        b.dataset.boat = boat;
        b.dataset.tick = String(tick);
        b.tabIndex = -1;
        b.onclick = () => select({boat, tick});
        b.onkeydown = event => {
          if (event.altKey || event.metaKey || event.ctrlKey) return;
          const target = event.key === "ArrowLeft" ? controls[tick][i - 1]
            : event.key === "ArrowRight" ? controls[tick][i + 1]
            : event.key === "ArrowUp" ? controls[tick - 1]?.[i]
            : event.key === "ArrowDown" ? controls[tick + 1]?.[i] : undefined;
          if (!target) return;
          event.preventDefault();
          target.focus({preventScroll:true});
          target.click();
        };
        tr.insertCell().append(b);
        return b;
      });
    });
    root.replaceChildren(table);
    root.scrollTop = 0;
  }

  function paint(l: Level, draft: Plan, run: Run, cell: Cell, correction?: Change, reveal = false) {
    if (l !== level) build(l);
    if (plan !== draft) {
      plan = draft;
      const matrix = cells(l, draft, run);
      matrix.forEach((row, t) => row.forEach(({boat, label, description, state, error}, i) => {
        const b = controls[t][i];
        b.dataset.kind = state;
        b.textContent = label;
        b.toggleAttribute("data-error", error);
        b.title = boatName(boat) + ", такт " + t + " · " + description + (error ? ". Ошибка рейса" : "");
        b.setAttribute("aria-label", b.title);
      }));
    }
    const next = button(cell) ?? button({ ...cell, tick: l.horizon - 1 })!;
    if (previous !== next) {
      if (previous) {
        previous.removeAttribute("aria-pressed");
        previous.tabIndex = -1;
      }
      next.tabIndex = 0;
      next.setAttribute("aria-pressed", "true");
      previous = next;
    }
    changed?.removeAttribute("data-fixed");
    changed = button(correction);
    changed?.setAttribute("data-fixed", "");
    if (reveal || document.activeElement === next) {
      const y = next.getBoundingClientRect().top - root.getBoundingClientRect().top;
      const top = root.querySelector("thead")!.offsetHeight + 4;
      const bottom = root.clientHeight - next.offsetHeight - 4;
      if (y < top) root.scrollTop += y - top;
      else if (y > bottom) root.scrollTop += y - bottom;
    }
  }
  return { paint, focus: () => previous?.focus({preventScroll:true}) };
}

export function commands(level: Level, select: HTMLSelectElement) {
  select.replaceChildren(new Option("Постой / в пути", ""),
    ...level.ports.map(p => new Option("→ " + p.name, p.id)));
}
