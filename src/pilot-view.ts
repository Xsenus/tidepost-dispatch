import type { Level, Plan, Run } from "./core.ts";
import { boatName } from "./levels.ts";
import { pilot } from "./pilot.ts";
import { pointCourse } from "./chart.ts";
import type { Signal } from "./audio.ts";

const get = (id: string) => document.getElementById(id)!;

interface View {
  level: Level;
  plan: Plan;
  full: Run;
  boat: string;
  tick: number;
  blocked: boolean;
  started: boolean;
  running: boolean;
}

export function mountPilot(sound: Signal, seek: (tick: number) => void, order: (port: string) => void) {
  const map = get("map");
  const panel = get("pilot-panel");
  const toggle = get("pilot-toggle");
  const rows = get("pilot-routes");
  const title = get("pilot-title");
  const note = get("pilot-note");
  const point = (dest?: string) => pointCourse(map, dest);
  let view: View;

  function paint() {
    if (panel.hidden) return;
    const { level, plan, full, boat, tick, started, running } = view;
    const port = (id: string) => level.ports.find(p => p.id === id)!.name;
    const ship = level.boats.find(b => b.id === boat)!;
    const frame = full.frames[tick];
    rows.replaceChildren();
    const action = (caption: string, fn: () => void) => {
      const button = document.createElement("button");
      button.textContent = caption;
      button.onclick = () => {
        fn();
        toggle.focus({ preventScroll: true });
      };
      rows.append(button);
    };
    if (view.blocked) {
      title.textContent = "Прогноз остановлен";
      note.textContent = "Проверьте расписание на такте " + tick + ".";
      action("К такту " + tick, () => seek(tick));
      return;
    }
    const planned = plan[boat][tick];
    const selected = frame.hulls.find(h => h.id === boat)!;
    if (started || frame.hulls.every(h => h.arrived !== null)) {
      const arrived = frame.hulls.filter(h => h.arrived !== null);
      title.textContent = "Такт " + tick + " · Доставлено " + arrived.length + " из " + frame.hulls.length;
      note.textContent = frame.hulls.map(h => boatName(h.id) + " · " + (h.arrived !== null
        ? "✓ " + port(h.port) + " (" + h.arrived + ")" : h.port ? port(h.port)
        : "→ " + port(h.dest) + " (" + h.eta + ")")).join("   /   ");
      if (!running) action("К началу плана", () => seek(0));
      return;
    }
    const result = pilot(level, plan, full, tick, boat);
    const origin = result.origin ? port(result.origin) + " → " : "";
    title.textContent = boatName(boat) + " · " + origin + port(ship.goal) + " к такту " + ship.due;
    note.textContent = result.note || ("Такт " + tick + ". " + (planned
      ? "В плане — " + port(planned) + ". Можно заменить приказ."
      : "Выберите выход сейчас или проверьте более поздний такт."));
    if (!result.routes.length) {
      if (!selected.port && full.frames[selected.eta])
        action("К прибытию · " + selected.eta, () => seek(selected.eta));
      else if (tick) action("К началу плана", () => seek(0));
      return;
    }

    for (const { destination, reason, warning, depart, arrive } of result.routes) {
      const now = depart === tick;
      const line = document.createElement("div");
      const details = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = port(destination);
      details.append(name);
      if (depart !== null) {
        const times = document.createElement("span");
        times.className = "pilot-time";
        times.textContent = "Выход " + depart + " → прибытие " + arrive;
        details.append(times);
      }
      if (reason) details.append(document.createElement("br"), reason);
      if (warning) {
        const caution = document.createElement("small");
        caution.textContent = warning;
        details.append(caution);
      }
      line.append(details);
      if (depart === null) {
        const blocked = document.createElement("b");
        blocked.textContent = "Нет окна";
        line.append(blocked);
      } else {
        const button = document.createElement("button");
        button.dataset.depart = String(depart);
        button.dataset.port = destination;
        button.textContent = now ? planned === destination ? "По плану →" : planned ? "Заменить" : "Отправить"
          : "К такту " + depart;
        button.setAttribute("aria-label", button.textContent + " · " + port(destination) + ". " +
          ["Выход " + depart, "прибытие " + arrive, reason, warning].filter(Boolean).join(". "));
        if (now) {
          button.className = "sail-now";
          button.onfocus = button.onpointerenter = () => point(destination);
          button.onblur = button.onpointerleave = () => point();
        }
        button.onclick = event => {
          if (!rows.contains(button)) return;
          point();
          if (now) order(destination);
          else {
            sound.play("window", { x: level.ports.find(p => p.id === destination)!.xy[0] });
            seek(depart);
          }
          // Keep the same destination after a forecast jump. Never let a held
          // Enter key issue an order as a side effect of browsing the tide.
          const next = !now && rows.querySelector<HTMLButtonElement>('[data-port="' + destination + '"]');
          if (event.detail === 0) (next || rows.querySelector("button") || toggle).focus();
        };
        line.append(button);
      }
      rows.append(line);
    }
  }

  function expand(open: boolean) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      sound.play("navigator");
      paint();
    } else {
      point();
      rows.replaceChildren();
    }
  }
  toggle.onclick = () => expand(panel.hidden);
  get("pilot").onkeydown = event => {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      expand(false);
      toggle.focus({ preventScroll: true });
      return;
    }
    if (panel.hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const choices = [toggle, ...rows.querySelectorAll("button")];
    const i = choices.indexOf(document.activeElement as HTMLElement);
    const movement: Record<string, number> = {
      ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: choices.length - 1,
    };
    if (Object.hasOwn(movement, event.key)) {
      event.preventDefault();
      choices[(movement[event.key] + choices.length) % choices.length].focus();
    }
  };
  return (next: View) => {
    view = next;
    paint();
  };
}
