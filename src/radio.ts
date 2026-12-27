import { chapter, levels, boatName } from "./levels.ts";
import { simulate, type Problem } from "./core.ts";
import { drawChart, settleChart } from "./chart.ts";
import { rescues, type Rescue } from "./rescues.ts";
import { assignTime, schedule, shiftLog, shifts, type Shift } from "./shift.ts";
import { commands, mountOrders, type Cell, type Change } from "./orders.ts";
import { correct, dispatchLog, locate } from "./radio-log.ts";
import { passageSound } from "./position.ts";
import type { Signal } from "./audio.ts";

const series = ["Одинокий маяк", "На встречных курсах", "Тревога на рейде"];
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const number = (n: number) => String(n + 1).padStart(2, "0");

export function mountRadio(sound: Signal, store: Storage | undefined, pauseCampaign: () => void,
  homeScene: () => number, reasons: Record<Problem["code"], string>) {
  const book = dispatchLog(store);
  const ledger = shiftLog(store);
  const slips = $("shift-cards");
  const previous = new Map<Rescue[], number>();
  const drafts = new Map<Shift, number[]>();
  let tasks = rescues;
  let duty: Shift | undefined;
  let times: number[] = [];
  let history: number[][] = [];
  const dialog = $<HTMLDialogElement>("radio-room");
  const picker = $<HTMLSelectElement>("radio-list");
  const command = $<HTMLSelectElement>("radio-command");
  const map = $("radio-map");
  const main = $("map");
  const follow = $("radio-follow");
  const parked = document.createDocumentFragment();
  const orders = mountOrders($("radio-orders"), choose);
  let current = -1, tick = 0, timer = 0;
  let playing = false, paused = false;
  let statuses: boolean[] = [];
  let change: Change | undefined;
  let selected: Cell;
  let level = levels[0];
  let plan = rescues[0].plan;
  let run: ReturnType<typeof simulate>;

  function pause() {
    sound.stopVoyage();
    if (playing) {
      clearTimeout(timer);
      playing = false;
      paused = true;
      follow.textContent = $("radio-run").textContent = "Продолжить";
    }
    settleChart(map);
  }
  function close() {
    if (!dialog.open) return;
    pause();
    map.replaceChildren();
    main.append(parked);
    dialog.close();
    sound.scene(homeScene());
  }
  function index() {
    const shift = tasks === shifts;
    statuses = shift ? shifts.map(t => ledger.solved(levels[t.index], t))
      : rescues.map(r => book.solved(levels[r.index], r.plan));
    const groups = (shift ? ["Первая смена", "Старший капитан"] : series).map(name => {
      const group = document.createElement("optgroup");
      group.label = name;
      return group;
    });
    tasks.forEach((rescue, i) => {
      const label = number(i) + " · " + (shift ? shifts[i].title : levels[rescue.index].title) + (statuses[i] ? " ✓" : "");
      groups[Math.floor(i / 8)].append(new Option(label, String(i)));
    });
    picker.replaceChildren(...groups);
    $("rescued").textContent = statuses.filter(Boolean).length + " / " + tasks.length;
    if (current >= 0) picker.value = String(current);
  }
  function feedback(text: string, state = "") {
    $("radio-feedback").className = state;
    $("radio-feedback").textContent = text;
    $("radio-next").hidden = state !== "win";
  }
  function paint(moving = false) {
    const frame = run.frames[Math.min(tick, run.frames.length - 1)];
    const error = run.problem?.tick === frame.tick ? run.problem : undefined;
    drawChart(map, level, frame, error, selected.boat, moving ? 320 : 180, [], moving ? undefined : plan, run);
    $("radio-time").textContent = "Такт " + frame.tick + " · фаза " + (frame.tick % level.period);
    const cell = moving ? { boat: selected.boat, tick: frame.tick } : selected;
    orders.paint(level, plan, run, cell, change, true);
    if (duty) {
      const hand = $("shift-hand");
      hand.style.transitionDuration = moving ? "" : "0s";
      hand.style.transform = "rotate(" + (frame.tick * 30) + "deg)";
    }
  }
  function choose(cell: Cell) {
    pause();
    paused = false;
    follow.hidden = true;
    selected = cell;
    tick = cell.tick;
    $("radio-run").textContent = "Проверить";
    $("radio-caption").textContent = boatName(cell.boat) + " · такт " + tick;
    $("radio-tip").removeAttribute("disabled");
    if (duty) {
      const left = times.filter(t => t < 0).length;
      $("radio-change").textContent = "Карточки с тактом — " + (times.length - left) + " из " + times.length +
        ". Зелёные приказы закреплены.";
      $("shift-undo").toggleAttribute("disabled", !history.length);
      $("radio-reset").toggleAttribute("disabled", left === times.length);
      $("radio-run").toggleAttribute("disabled", !!left);
      feedback(left ? "Заполните все карточки. Осталось — " + left + "." : "Все приказы на месте. Проверьте рейс.");
      paint();
      return;
    }
    command.value = plan[cell.boat][tick];
    command.setAttribute("aria-label", "Новый приказ · " + $("radio-caption").textContent);
    $("radio-reset").toggleAttribute("disabled", !change);
    const destination = change && level.ports.find(p => p.id === change!.destination);
    $("radio-change").textContent = change
      ? "Правка · " + boatName(change.boat) + ", такт " + change.tick + " → " + (destination?.name ?? "постой")
      : "— постой · ⋯ в пути · ✓ доставлено · ! сбой";
    feedback("Запустите проверку, чтобы проследить маршрут.");
    paint();
  }
  function replace(edit?: Change) {
    const original = rescues[current].plan;
    change = edit && original[edit.boat][edit.tick] !== edit.destination ? edit : undefined;
    plan = change ? correct(original, change) : original;
    run = simulate(level, plan);
    choose(selected);
  }
  function setTimes(next: number[], card = 0) {
    if (!duty) return;
    const revised = schedule(duty, next);
    if (!revised) return;
    const prior = times;
    times = next;
    drafts.set(duty, times);
    plan = revised;
    run = simulate(level, plan);
    // A half-restored log has no definitive failure yet. Do not flag the
    // missing orders as missed deadlines before the last slip is placed.
    if (times.includes(-1)) run = { status: "planned", frames: run.frames };
    const boat = duty.cards[card][0];
    choose({ boat, tick: times[card] >= 0 ? times[card] : Math.max(0, prior[card] ?? 0) });
    const marks = new Set<string>();
    for (const [i, field] of Array.from(slips.querySelectorAll("select")).entries()) {
      field.value = String(times[i]);
      field.parentElement!.toggleAttribute("data-set", times[i] >= 0);
      if (times[i] >= 0) marks.add(duty.cards[i][0] + times[i]);
    }
    for (const b of $("radio-orders").querySelectorAll("button")) {
      b.toggleAttribute("data-slip", marks.has(b.dataset.boat! + b.dataset.tick!));
    }
  }

  function remember() {
    history.push(times);
    if (history.length > 48) history.shift();
  }

  function deal(task: Shift) {
    history = [];
    times = [];
    change = undefined;
    slips.replaceChildren(...task.cards.map(([boat, dest], i) => {
      const port = level.ports.find(p => p.id === dest)!;
      const name = boatName(boat) + " → " + port.name;
      const card = document.createElement("label");
      const field = document.createElement("select");
      field.setAttribute("aria-label", name + " · такт отправления");
      field.append(new Option("Такт…", "-1"));
      for (let t = 0; t < level.boats.find(b => b.id === boat)!.due; t++) {
        if (!task.plan[boat][t]) field.append(new Option("Такт " + t, String(t)));
      }
      field.onchange = () => {
        remember();
        const next = assignTime(task, times, i, Number(field.value));
        setTimes(next, i);
        sound.play(next[i] < 0 ? "erase" : "passage", { boat, x: port.xy[0] });
      };
      const label = document.createElement("span");
      label.textContent = name;
      card.append(label, field);
      return card;
    }));
    setTimes(drafts.get(task) ?? task.cards.map(() => -1));
  }

  function load(i: number) {
    pause();
    current = (i + tasks.length) % tasks.length;
    previous.set(tasks, current);
    const task = tasks[current];
    duty = tasks === shifts ? shifts[current] : undefined;
    level = levels[task.index];
    picker.value = String(current);
    $("radio-series").textContent = duty ? "Вахта " + number(current) + " · " + duty.title
      : "SOS " + number(current) + " · " + series[Math.floor(current / 8)];
    $("radio-letter").textContent = duty ? level.title + ". Вода размыла время отправления. Восстановите журнал." : task.message;
    $("radio-weather").textContent = "Цикл " + level.period + " · № " + level.id.slice(3);
    $("radio-missions").replaceChildren(...level.boats.map(b => {
      const text = document.createElement("p");
      const name = document.createElement("b");
      name.textContent = b.id + " · " + boatName(b.id);
      const port = (id: string) => level.ports.find(p => p.id === id)!.name;
      text.append(name, " " + port(b.start) + " → " + port(b.goal) + " к такту " + b.due +
        (b.from ? " · письмо от " + b.from : ""));
      return text;
    }));
    selected = { boat: level.boats[0].id, tick: 0 };
    commands(level, command);
    sound.scene((Number(chapter(level.id).number) - 1) % 8);
    sound.play(duty ? "postbag" : "radio");
    if (duty) deal(duty);
    else replace();
    $("radio-inside").scrollTop = 0;
    dialog.scrollTop = 0;
  }

  function advance() {
    if (!playing || !dialog.open) return;
    if (document.hidden || document.querySelector("main")?.inert) return pause();
    if (tick < run.frames.length - 1) tick++;
    paint(true);
    const position = passageSound(level, run.frames, tick, 320);
    if (tick < run.frames.length - 1) {
      const now = run.frames[tick].hulls;
      const handoff = level.boats.some(b => b.from && plan[b.id].findIndex(Boolean) === tick - 1);
      sound.play(handoff ? "exchange" : now.some(h => h.arrived === tick) ? "delivery" : "step", position);
      timer = window.setTimeout(advance, 430);
      return;
    }
    playing = false;
    $("radio-run").textContent = "Повторить";
    follow.textContent = run.status === "won" ? "Рейс спасён · К итогу ↓" : "К ошибке ↓";
    const p = run.problem;
    if (run.status === "won" && duty && !times.includes(-1)) {
      const saved = ledger.record(level, duty, times);
      index();
      const done = statuses.every(Boolean);
      feedback((done ? "Завершены обе смены!" : "Журнал восстановлен! Доставка на такте " + tick + ".") +
        (saved ? "" : " Результат только в этой вкладке."), "win");
      $("radio-tip").setAttribute("disabled", "");
      $("radio-next").textContent = done ? "К атласу" : "Следующий журнал";
      sound.play(done ? "allClear" : "seal", position);
    } else if (run.status === "won" && change) {
      const saved = book.record(level, rescues[current].plan, change);
      index();
      const done = statuses.every(Boolean);
      feedback((done ? "Спасены все " + rescues.length + " рейса!" : "Рейс спасён! Доставка на такте " + tick + ".") +
        (saved ? "" : " Результат только в этой вкладке."), "win");
      $("radio-next").textContent = done ? "Вернуться в кампанию" : "Следующая радиограмма";
      sound.play("rescue", position);
    } else if (p) {
      feedback("Такт " + p.tick + " · " + p.boats.map(boatName).join(", ") + ". " + reasons[p.code], "bad");
      sound.play(p.code === "collision" ? "collision" : p.code === "phase" ? "tide" : "error", position);
    }
    orders.paint(level, plan, run, selected, change, true);
  }
  follow.onclick = () => {
    if (playing || paused) return $("radio-run").click();
    $("radio-feedback").scrollIntoView({ block: "center", behavior: "instant" });
    $($("radio-next").hidden ? "radio-run" : "radio-next").focus({ preventScroll: true });
  };
  $("radio-run").onclick = () => {
    if (playing) return pause();
    if (duty && times.includes(-1)) return;
    if (!paused) {
      sound.stopVoyage();
      tick = 0;
      paint();
      sound.play("start");
    }
    playing = true;
    paused = false;
    feedback("Проверяем маршрут…");
    follow.textContent = $("radio-run").textContent = "Пауза";
    follow.hidden = false;
    if (follow.offsetHeight) {
      follow.focus({ preventScroll: true });
      map.parentElement!.scrollIntoView({ block: "center", behavior: "instant" });
    }
    timer = window.setTimeout(advance, 430);
  };
  command.onchange = () => {
    const destination = command.value;
    replace({ ...selected, destination });
    sound.play(destination ? "paper" : "erase");
  };
  $("shift-undo").onclick = () => {
    const prior = history.pop();
    if (duty && prior) {
      setTimes(prior, Math.max(0, prior.findIndex((t, i) => t !== times[i])));
      sound.play("rewind");
    }
  };
  $("radio-reset").onclick = () => {
    sound.play("rewind");
    if (duty) {
      remember();
      setTimes(duty.cards.map(() => -1));
      slips.querySelector("select")?.focus();
      return;
    }
    replace();
    command.focus();
  };
  $("radio-tip").onclick = () => {
    if (duty) {
      pause();
      sound.play("hint");
      feedback(duty.message);
      return;
    }
    const cell = locate(level, rescues[current].plan);
    if (!cell) return;
    choose(cell);
    sound.play("hint");
    feedback(run.status === "won" ? "Правка верна. Запустите проверку для доставки."
      : "Проверьте выделенный приказ. Выберите другой порт или постой и запустите проверку.");
    command.focus();
  };
  picker.onchange = () => load(Number(picker.value));
  $("radio-prev").onclick = () => load(current - 1);
  $("radio-forward").onclick = () => load(current + 1);
  $("radio-next").onclick = () => {
    if (statuses.every(Boolean)) return close();
    let n = current;
    do n = (n + 1) % tasks.length; while (statuses[n]);
    load(n);
    picker.focus({preventScroll:true});
  };
  function open(shift: boolean) {
    if (dialog.open || document.querySelector("main")?.inert) return;
    pauseCampaign();
    tasks = shift ? shifts : rescues;
    current = previous.get(tasks) ?? -1;
    dialog.toggleAttribute("data-shift", shift);
    for (const id of ["sos-title", "sos-rule", "radio-command", "radio-caption"]) $(id).hidden = shift;
    for (const id of ["shift-title", "shift-rule", "shift-undo", "shift-cards"]) $(id).hidden = !shift;
    const names = $("radio-label").querySelectorAll("span");
    names[0].hidden = shift;
    names[1].hidden = !shift;
    $("radio-close").setAttribute("aria-label", shift ? "К атласу" : "Вернуться в кампанию");
    $("radio-prev").setAttribute("aria-label", shift ? "Предыдущий журнал" : "Предыдущая радиограмма");
    $("radio-forward").setAttribute("aria-label", shift ? "Следующий журнал" : "Следующая радиограмма");
    picker.setAttribute("aria-label", shift ? "Номер и название журнала" : "Номер и название радиограммы");
    $("radio-run").removeAttribute("disabled");
    slips.replaceChildren();
    // The two maps use common SVG paint server names. Keep just the visible
    // map in the document and restore the original scene with its exact pose.
    while (main.firstChild) parked.append(main.firstChild);
    index();
    dialog.showModal();
    load(current < 0 ? Math.max(0, statuses.indexOf(false)) : current);
    picker.focus({preventScroll:true});
  }
  $("sos").onclick = () => open(false);
  $("shift-open").onclick = () => open(true);
  $("radio-close").onclick = close;
  dialog.oncancel = event => { event.preventDefault(); close(); };
  return { pause, close };
}
