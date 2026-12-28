import "./sounding.css";
import { type Level, type Plan, type Run } from "./core.ts";
import { type Cell, type Change } from "./orders.ts";
import { type Signal } from "./audio.ts";
import { type StormChart } from "./chart-storm.ts";
import { drawChart, pointCourse, settleChart } from "./chart.ts";
import { boatMiniature } from "./chart-boats.ts";
import { boatName } from "./levels.ts";
import { departures } from "./planning.ts";
import { sounding, nextOrder } from "./sounding.ts";
import { crossingLabel } from "./guide.ts";

const get = (id: string) => document.getElementById("sound-" + id)!;
interface Editor {
  level: Level;
  map: HTMLElement;
  storm?: StormChart;
  homeward?: boolean;
  state(): { plan: Plan; full: Run; cell: Cell; canUndo: boolean };
  commit(order: Change): boolean;
  undo(): void;
  launch(): void;
}

function ways(n: number) {
  const k = n % 10, teens = n % 100;
  return n.toLocaleString("ru") + (teens >= 11 && teens <= 14 ? " вариантов" :
    k === 1 ? " вариант" : k >= 2 && k <= 4 ? " варианта" : " вариантов");
}

export function mountSounding(sound: Signal) {
  const room = document.getElementById("soundings") as HTMLDialogElement;
  const sea = get("map"), fleet = get("fleet"), list = get("options");
  const sheet = list.parentElement!;
  const help = get("help") as HTMLDetailsElement;
  const step = get("seek") as HTMLInputElement;
  const apply = get("apply") as HTMLButtonElement;
  let editor: Editor, level: Level, boat: string, at: number;
  const port = (id: string) => level.ports.find(p => p.id === id)!.name;
  const action = (id: string) => id ? "→ " + port(id) : "Ждать";

  // The board and preview use the same SVG ids. Only mount one at a time.
  function swap(from: HTMLElement, to: HTMLElement) {
    settleChart(from);
    while (from.firstChild) to.append(from.firstChild);
  }
  const board = document.createElement("div");
  const preview = document.createElement("div");
  function close() {
    if (!room.open) return;
    settleChart(sea);
    sea.replaceChildren();
    swap(board, editor.map);
    room.close();
  }

  function choose(cell: Cell & {destination?: string}) {
    boat = cell.boat;
    at = cell.tick;
    paint(cell.destination);
    sheet.scrollTop = 0;
  }
  function change(order?: Change) {
    if (!room.open) return;
    // Reuse the original editor, history, conflict checks and sound controls.
    swap(sea, preview);
    swap(board, editor.map);
    const ok = order ? editor.commit(order) : (editor.undo(), true);
    swap(editor.map, board);
    swap(preview, sea);
    const {plan, full, cell} = editor.state();
    const next = ok && order && nextOrder(level, plan, order.tick, order.boat);
    choose(next || (ok && order && full.status === "won" ? {boat: order.boat, tick: full.frames.length - 1} : cell));
    if (!ok) {
      get("alert").textContent = "В другой вкладке изменился маршрут. Проверьте обновлённый план.";
      get("alert").hidden = false;
    }
    const target = !apply.hidden && !apply.disabled ? apply :
      !get("run").hidden ? get("run") : list.querySelector("button") || step;
    target.focus({preventScroll:true});
    // On phones the action is pinned inside a scrolling forecast. Scrolling
    // to it again would hide the next boat's goal and departure choices.
    if (room.scrollHeight > room.clientHeight)
      target.scrollIntoView({block:"nearest", behavior:"instant"});
  }

  function paint(suggested?: string) {
    const {plan, full, canUndo} = editor.state();
    apply.onclick = null;
    const end = full.frames.length - 1;
    at = Math.max(0, Math.min(at, end));
    const frame = full.frames[at];
    const hull = frame.hulls.find(h => h.id === boat)!;
    const ship = level.boats.find(b => b.id === boat)!;
    const report = sounding(level, plan, at, boat);
    const ready = full.status === "won";
    const exits = departures(level, plan, frame, boat);
    const choices = report.choices;
    const caption = get("course"), summary = get("summary"), reason = get("reason");
    get("alert").hidden = true;
    get("undo").toggleAttribute("disabled", !canUndo);
    get("prev").toggleAttribute("disabled", !at);
    get("next").toggleAttribute("disabled", at === end);
    get("time").textContent = "Такт " + at + " / " + end;
    step.max = String(end);
    step.value = String(at);
    step.setAttribute("aria-valuetext", "Такт " + at + " · фаза " + at % level.period);
    for (const [i, b] of level.boats.entries())
      fleet.children[i].setAttribute("aria-pressed", String(b.id === boat));
    get("goal").textContent = boatName(boat) + " → " + port(ship.goal) + (level.exact ? " · ровно в " : " · до ") + ship.due;
    list.replaceChildren();
    get("run").hidden = !ready;
    apply.hidden = false;
    apply.disabled = false;
    get("info").removeAttribute("data-risk");
    drawChart(sea, level, frame, undefined, boat, 190, [...exits.keys()], plan, full, editor.storm, editor.homeward);
    if (report.finished !== undefined) {
      caption.textContent = "План готов";
      summary.textContent = "Весь флот успевает!";
      reason.textContent = "Доставка на такте " + report.finished + ". Нажмите «Пуск», чтобы пройти рейс.";
      apply.hidden = true;
      return;
    }
    const fix = report.repair;
    if (fix) {
      caption.textContent = "Флот не успевает";
      get("info").setAttribute("data-risk", "");
      summary.textContent = "Вернитесь на такт " + fix.tick;
      const edits = [fix, ...fix.also].map(c => boatName(c.boat) + " " + (c.destination ? action(c.destination) : "· ждать"));
      reason.textContent = edits.join(". ") + ". После исправления — " + ways(fix.count) + (fix.also.length ? ". Кнопка меняет только первый приказ." : ". Проверьте и дальнейшие приказы.");
      apply.textContent = "Исправить · " + boatName(fix.boat);
      apply.onclick = () => change(fix);
      return;
    }
    if (hull.arrived !== null || !hull.port) {
      caption.textContent = hull.port ? "Письмо доставлено" : "Лодка в пути";
      summary.textContent = hull.port ? "Цель достигнута" : "Прибытие в порт «" + port(hull.dest) + "» на такте " + hull.eta;
      reason.textContent = "Можно выбрать другую лодку или перейти к следующему приказу.";
      if (plan[boat][at]) {
        summary.textContent = hull.port ? "Лишний приказ после доставки" : "Приказ во время перехода";
        reason.textContent = "Уберите приказ на такте " + at + ", чтобы продолжить план.";
        apply.textContent = "Убрать приказ";
        apply.onclick = () => change({boat,tick:at,destination:""});
        return;
      }
      const next = nextOrder(level, plan, at, boat);
      apply.hidden = !next;
      if (next) {
        apply.textContent = boatName(next.boat) + " · такт " + next.tick;
        apply.onclick = () => choose(next);
      }
      return;
    }
    caption.textContent = "Из порта «" + port(hull.port) + "»";
    const current = plan[boat][at];
    const routes = [...new Set([...exits.keys(), ...choices.map(c => c.destination), ""])];
    const select = (dest: string, clicked = true) => {
      const best = choices.find(c => c.destination === dest);
      for (const btn of list.querySelectorAll("button"))
        btn.setAttribute("aria-pressed", String(btn.dataset.port === dest));
      pointCourse(sea, dest);
      get("info").toggleAttribute("data-risk", !best);
      summary.textContent = best ? ways(best.count) + " до победы" : "Нет пути к победе";
      reason.textContent = best ? "Лучший финиш — такт " + best.fastest + ". Минимум — " + crossingLabel(best.fewest) + "." :
        (dest ? "Проход открыт, но с этим ходом" : "После ожидания") + " флот не успеет в срок.";
      apply.disabled = !best;
      apply.textContent = !best ? "Выберите другой ход" : dest ? (current && current !== dest ? "Заменить " : "Курс ") + action(dest) :
        current ? "Заменить на ожидание" : "Ждать один такт";
      apply.onclick = () => { if (best) change({boat, tick: at, destination: dest}); };
      if (clicked) sound.play(best ? "bearing" : "shoal", {x: level.ports.find(p => p.id === (dest || hull.port))!.xy[0]});
    };
    const max = Math.max(1, ...choices.map(c => c.count));
    for (const dest of routes) {
      const result = choices.find(c => c.destination === dest);
      const button = document.createElement("button");
      const name = document.createElement("strong"), score = document.createElement("span");
      button.dataset.port = dest;
      button.dataset.safe = String(!!result);
      button.style.setProperty("--share", (result ? result.count / max * 100 : 0) + "%");
      name.textContent = dest ? port(dest) : "Ждать";
      score.textContent = result ? ways(result.count) : "Тупик";
      button.append(name, score);
      button.onclick = () => select(dest);
      list.append(button);
    }
    const fastest = choices.slice().sort((a,b) => a.fastest - b.fastest || a.fewest - b.fewest ||
      Number(!a.destination) - Number(!b.destination))[0];
    const dest = suggested !== undefined && routes.includes(suggested) ? suggested :
      current && routes.includes(current) ? current : fastest?.destination ?? "";
    select(dest, false);
  }
  sea.onclick = e => {
    if (!(e.target instanceof Element)) return;
    const dest = e.target.closest("[data-port][data-open]")?.getAttribute("data-port");
    if (dest) {
      list.querySelector<HTMLButtonElement>('[data-port="' + dest + '"]')?.click();
      sheet.scrollTop = 0;
    }
  };
  help.ontoggle = () => {
    if (help.open && sheet.scrollHeight > sheet.clientHeight)
      help.scrollIntoView({block:"start", behavior:"instant"});
  };
  get("close").onclick = close;
  get("run").onclick = () => { close(); editor.launch(); };
  get("prev").onclick = () => choose({boat,tick:at-1});
  get("next").onclick = () => choose({boat,tick:at+1});
  step.oninput = () => choose({boat,tick:+step.value});
  get("undo").onclick = () => change();
  room.oncancel = event => { event.preventDefault(); close(); };
  room.onkeydown = e => { if (e.repeat && ["Enter"," "].includes(e.key)) e.preventDefault(); };
  function open(next: Editor) {
    if (room.open || room.closest("[inert]")) return;
    editor = next;
    level = editor.level;
    swap(editor.map, board);
    fleet.replaceChildren(...level.boats.map(b => {
      const btn = document.createElement("button");
      btn.innerHTML = boatMiniature(b.id);
      btn.append(boatName(b.id));
      btn.onclick = () => choose({boat:b.id,tick:at});
      return btn;
    }));
    get("label").textContent = (level.exact ? "Огни маяков" : editor.storm ? "Вахта" : editor.homeward ? "Обратная почта" : level.id) + " · " + level.title;
    help.open = false;
    room.showModal();
    choose(editor.state().cell);
    room.scrollTop = 0;
    get("close").focus({preventScroll:true});
    sound.play("sounding");
  }
  return {open,close,pause: () => { if (room.open) settleChart(sea); }};
}
