import type { Lane, Level, Plan, Run } from "./core.ts";
import type { Signal } from "./audio.ts";
import { traffic } from "./traffic.ts";
import { boatMiniature } from "./chart-boats.ts";
import { boatName } from "./levels.ts";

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

// Both charts use the same inspection panel. Keep the buttons mounted
// while seeking and don't simulate alternative departures when collapsed.
export function mountTides(panel: HTMLDetailsElement, map: HTMLElement, sound: Signal,
  jump: (tick: number) => void) {
  const pick = panel.querySelector("select")!;
  const grid = panel.querySelector<HTMLElement>(".sailing-times")!;
  const note = panel.querySelector<HTMLElement>(".window-note")!;
  const view = panel.querySelector<HTMLElement>(".lane-view")!;
  const template = document.querySelector<HTMLTemplateElement>("#fairway-view")!;
  view.append(template.content.cloneNode(true));
  const coast = view.querySelector<HTMLElement>(".lookout")!;
  const ship = view.querySelector<HTMLElement>(".crossing-boat")!;
  const bulletin = view.querySelector(".lane-bulletin span")!;
  const next = view.querySelector("button")!;
  let level: Level, plan: Plan, full: Run, active: string, at: number;
  let shown: Run | undefined, selection = "", watched: Element | null = null;
  let times: Window[] = [];
  let row: ReturnType<typeof traffic> = [];
  const port = (id: string) => level.ports.find(p => p.id === id)!;
  const usable = (state: string) => state === "free" || state === "planned";

  function preview(tick: number) {
    const { state, to, trip } = row[tick];
    const lane = level.lanes[pick.selectedIndex];
    const destination = trip?.to ?? to;
    const x = destination ? port(destination).xy[0] : (port(lane.a).xy[0] + port(lane.b).xy[0]) / 2;
    jump(tick);
    sound.play(usable(state) ? "fairway" : "mooring", { x, boat: active });
  }

  function message(tick: number) {
    const slot = row[tick];
    if (!slot) return describe(times, tick, level.period);
    const { trip, state, later, to } = slot;
    const tide = "Прилив. " + describe(times, tick, level.period);
    if (state === "conflict")
      return "Встреча в проливе на такте " + tick + ". Проверьте приказы лодок " +
        full.problem!.boats.join(", ") + ". " + tide;
    if (trip) return boatName(trip.boat) + " · " + port(trip.from).name + " → " +
      port(trip.to).name + ". Освободит пролив на такте " + trip.end + ". " + tide;
    if (state === "unknown") return "Нет прогноза движения после остановки рейса. " + tide;
    if (later) return boatName(later.boat) + " займёт пролив на такте " + later.start + ". " + tide;
    if (state === "free") return boatName(active) + " может выйти в порт «" + port(to).name + "». " + tide;
    return tide;
  }

  function refresh() {
    watched?.removeAttribute("data-inspect");
    watched = null;
    if (!panel.open || !level) return;
    const index = pick.selectedIndex;
    const lane = level.lanes[index];
    watched = map.querySelector('[data-lane="' + index + '"]');
    watched?.setAttribute("data-inspect", "");
    const key = index + "/" + active;
    if (shown !== full || selection !== key) {
      shown = full;
      selection = key;
      times = windows(lane, level.period, level.horizon);
      row = traffic(level, plan, full, index, active);
      coast.querySelector("b")!.textContent = port(lane.a).name;
      coast.querySelector("b:last-child")!.textContent = port(lane.b).name;
      grid.replaceChildren(...times.map(({ tick, eta, closed, beyond }) => {
        const button = document.createElement("button"), symbol = document.createElement("small");
        const flag = document.createElement("b");
        const { state, trip } = row[tick];
        button.textContent = String(tick);
        symbol.textContent = beyond ? "—" : closed !== undefined ? "×" : "→" + eta;
        button.toggleAttribute("data-outside", beyond);
        button.toggleAttribute("data-closed", closed !== undefined && !beyond);
        button.dataset.traffic = state;
        flag.textContent = state === "conflict" ? "!" : trip ? (trip.from === lane.a
          ? trip.boat + " →" : "← " + trip.boat) : state === "free" ? "✓" : state === "crossing" ? "…" : "";
        button.append(symbol, flag);
        button.title = message(tick);
        button.setAttribute("aria-label", button.title + " Показать прогноз.");
        button.onclick = () => preview(tick);
        return button;
      }));
    }
    for (const [i, child] of Array.from(grid.children).entries()) {
      const pressed = String(i === at);
      if (child.getAttribute("aria-pressed") !== pressed) child.setAttribute("aria-pressed", pressed);
    }
    note.textContent = row[at] ? (grid.children[at] as HTMLButtonElement).title : message(at);
    const option = row.find(s => s.tick >= at && usable(s.state));
    bulletin.textContent = boatName(active) + (option
      ? option.state === "planned" ? " · по плану" : " · ближайший выход"
      : " · нет подходящего выхода");
    next.hidden = !option;
    if (option) {
      next.textContent = "К такту " + option.tick;
      next.onclick = () => {
        preview(option.tick);
        if (panel.open) (grid.children[option.tick] as HTMLButtonElement).focus();
      };
    }
    const trip = row[at]?.trip;
    coast.dataset.water = times[at] && !times[at].beyond && times[at].closed === undefined ? "open" : "closed";
    ship.hidden = !trip;
    if (trip) {
      if (ship.dataset.vessel !== trip.boat) {
        ship.dataset.vessel = trip.boat;
        ship.innerHTML = boatMiniature(trip.boat);
      }
      const fraction = (at - trip.start + .5) / lane.length;
      const forward = trip.from === lane.a;
      ship.style.left = (24 + 52 * (forward ? fraction : 1 - fraction)) + "%";
      ship.style.transform = "translateX(-50%) scaleX(" + (forward ? 1 : -1) + ")";
    }
  }
  panel.ontoggle = pick.onchange = refresh;
  function paint(current: Level, draft: Plan, run: Run, boat: string, tick: number, editing: boolean) {
    map.toggleAttribute("data-inspectable", editing);
    note.setAttribute("aria-live", editing ? "polite" : "off");
    if (level !== current) {
      level = current;
      shown = undefined;
      pick.replaceChildren(...level.lanes.map((e,i) =>
        new Option(port(e.a).name + " ↔ " + port(e.b).name + " · " + e.length +
          (e.length === 1 ? " такт" : " такта"), String(i))));
      const start = level.boats.find(b => b.id === boat)!.start;
      pick.selectedIndex = Math.max(0, level.lanes.findIndex(e =>
        e.phases.length < level.period && (e.a === start || e.b === start)));
    }
    plan = draft;
    full = run;
    at = tick;
    active = boat;
    refresh();
  }
  function inspect(target: Element, click: MouseEvent) {
    if (!map.hasAttribute("data-inspectable")) return;
    let gate = target.closest("[data-gate]");
    // The SVG buoy may be only 14 CSS pixels wide. Pick the closest centre
    // on a touch miss, never a port. No layout reads during playback or pan.
    if (!gate && !target.closest("[data-port]") && click instanceof PointerEvent && click.pointerType === "touch") {
      let distance = 22;
      for (const buoy of map.querySelectorAll<SVGGElement>("[data-gate]")) {
        const m = buoy.getScreenCTM();
        if (!m) continue;
        const d = Math.hypot(m.e - click.clientX, m.f - click.clientY);
        if (d < distance) {
          gate = buoy;
          distance = d;
        }
      }
    }
    if (!gate) return;
    pick.selectedIndex = Number(gate.getAttribute("data-gate"));
    panel.open = true;
    refresh();
    pick.focus({preventScroll: true});
    view.scrollIntoView({block: "center", behavior: "instant"});
  }
  return { paint, inspect };
}
