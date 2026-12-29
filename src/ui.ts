import "./style.css";
import "./atlas.css";
import "./awards.css";
import "./expedition.css";
import "./radio.css";
import "./album.css";
import "./pilot.css";
import "./unison.css";
import { mountChartbook } from "./chartbook.ts";
import { mountSounding } from "./sounding-view.ts";
import { mountStorm } from "./storm-view.ts";
import { mountBridge } from "./bridge.ts";
import { mountUnison } from "./unison-view.ts";
import { mountPilot } from "./pilot-view.ts";
import { mountAlbum } from "./album.ts";
import { coasts } from "./postage.ts";
import { mountRadio } from "./radio.ts";
import { mountOrders, commands } from "./orders.ts";
import { passageSound } from "./position.ts";
import { mountTrips } from "./expedition-view.ts";
import { mountAwards } from "./awards.ts";
import { mountBand } from "./signal-band.ts";
import { mountTides } from "./tide-table.ts";
import { goals } from "./goals.ts";
import { mountAtlas } from "./atlas.ts";
import { mountRelays } from "./relay.ts";
import { fleetForecast } from "./fleet.ts";
import { lessons } from "./training.ts";
import { mountSound } from "./sound-controls.ts";
import { canSail, forecast, atTick } from "./planning.ts";
import { guide, challenge } from "./guide.ts";
import { simulate, type Problem, type Run } from "./core.ts";
import { levels, boatName, chapter, study } from "./levels.ts";
import { loadSave, fresh, createWriter, type SaveChange } from "./save.ts";
import { centerBoat, drawChart, settleChart } from "./chart.ts";
import { mountDepartures } from "./departures.ts";
import "./phone.css";
import { mountPhone } from "./phone.ts";
import { mountCampaignNavigation } from "./campaign-nav.ts";
import { reviewTarget } from "./result-actions.ts";
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
let store: Storage | undefined;
try {
  store = window.localStorage;
} catch {
  /* Storage can be denied by platform. */
}
const load = store
  ? loadSave(levels, store)
  : { value: fresh(levels), canWrite: false };
const state = load.value;
const write = store && createWriter(levels, store);
mountPhone();
const sound = mountSound($("sound"), $("ambient"), store);
let lesson = -1;
let speed = 1;
let cursor = 0;
let options = new Map<string, number>();
type Edit = { boat: string; tick: number; before: string; after: string; next: number };
const history: Edit[] = [];
const future: Edit[] = [];
const historicDrafts = new Map<string, (typeof state.entries)[string]>();
const historicNotice =
  "У этого контракта есть сохранение прежней редакции. Оно не перезаписано. Новые ходы и штамп этого контракта остаются только в этой вкладке.";
let canWrite = load.canWrite;
const levelById = new Map(levels.map((l) => [l.id, l]));
let level = levelById.get(state.selected)!,
  active = level.boats[0].id,
  tick = 0,
  running = false,
  started = false,
  preview: Run["status"] = "planned",
  problem: Problem | undefined,
  timer = 0;
function persist(change: SaveChange) {
  if (!write || !canWrite) return;
  if (change.kind !== "select" && historicDrafts.has(change.id)) {
    historicDrafts.set(change.id, state.entries[change.id]);
    $("save-state").textContent = historicNotice;
    return;
  }
  const before = state.entries;
  const result = write(change);
  if ("value" in result) {
    state.entries = result.value.entries;
    if (result.status === "conflict" ||
        (change.kind === "cell" && result.status === "unchanged")) history.length = future.length = 0;
    for (const [id, draft] of historicDrafts) state.entries[id] = draft;
    const played = change.kind === "stamp" ? before[change.id].plan : undefined;
    const draftChanged = played !== undefined &&
      JSON.stringify(played) !== JSON.stringify(state.entries[change.id].plan);
    if (draftChanged) {
      history.length = future.length = 0;
      // Keep the just-played board on screen. The newer draft stays in storage.
      state.entries[change.id] = { ...state.entries[change.id], plan: played };
    }
    let changed = false;
    for (const l of levels) {
      if (before[l.id].completed !== state.entries[l.id].completed) {
        navigation.refreshCompletion(l.id);
        changed = true;
      }
    }
    if (changed && change.kind === "cell") updateProgress();
    if (change.kind === "cell") {
      // Update values, not elements, so keyboard focus stays on the same cell.
      for (let t = 0; t < level.horizon; t++)
        $<HTMLSelectElement>("move-" + t).value = state.entries[level.id].plan[active][t];
    }
    $("save-state").textContent =
      historicDrafts.has(level.id)
        ? historicNotice
        : result.status === "conflict"
          ? "Маршрут или штамп изменился в другой вкладке. Показан сохранённый маршрут. Проверьте и повторите ход."
          : draftChanged
            ? "Штамп сохранён. Более новый черновик остался на устройстве; он откроется при повторном входе в контракт."
            : "Прогресс на этом устройстве";
    return result.status;
  }

  if (result.status === "historic") {
    // Only this contract is blocked. Keep its new local draft across navigation
    // but continue saving every other contract through the regular path.
    historicDrafts.set(change.id, before[change.id]);
    $("save-state").textContent = historicNotice;
    return;
  }

  // Leave unsaved actions visible in this tab. Do not later claim they were
  // persisted or silently discard them by adopting another snapshot.
  canWrite = false;
  const reasons = {
    protected: "Прежние данные защищены и не перезаписаны.",
    unavailable: "Хранилище недоступно или заполнено.",
    raced: "Хранилище изменилось в другой вкладке. Её данные не перезаписаны.",
    invalid: "Изменение не прошло проверку.",
  };
  $("save-state").textContent =
    "Временная сессия. " + reasons[result.status] + " Дальнейшие изменения остаются только в этой вкладке до перезагрузки.";
}
function status(msg: string, kind = "") {
  $("result").className = kind;
  $("result").textContent = msg;
}

const plan = () => state.entries[level.id].plan;
function nextContract() {
  if (preview !== "won") return undefined;
  if (trips.active()) return trips.next();
  if (lesson >= 0) {
    const next = lessons[lesson + 1];
    return next ? levels[next.index] : undefined;
  }
  const current = levels.indexOf(level);
  return current < 0 ? undefined : levels[current + 1];
}
function focusResultTarget(target: HTMLElement) {
  target.classList.add("result-focus");
  target.addEventListener(
    "blur",
    () => target.classList.remove("result-focus"),
    { once: true },
  );
  target.focus({ preventScroll: true });
  target.scrollIntoView({
    block: "nearest",
    inline: "nearest",
    behavior: "instant",
  });
  // Mobile scroll anchoring may leave the element a few pixels too close
  // to the edge. Keep room for the whole ring, not only the button.
  const clearViewportEdge = () => {
    if (document.activeElement !== target) return;
    const box = target.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const margin = 13.5;
    // Round outward so a fractional remainder cannot leave a no-op on the frame.
    const dy =
      box.top < top + margin
        ? Math.floor(box.top - top - margin)
        : Math.max(0, Math.ceil(box.bottom - bottom + margin));
    if (dy) window.scrollBy({ top: dy, behavior: "instant" });
  };
  clearViewportEdge();
  window.requestAnimationFrame(clearViewportEdge);
}
function updateResultActions() {
  const hasNext = !!nextContract();
  trips.result(preview === "won");
  $("next-contract").textContent = trips.active() ? "Следующая остановка" : lesson < 0 ? "Следующий контракт" : "Следующий урок";
  $("next-contract").hidden = !hasNext;
  $("review-error").hidden = !problem;
  $("result-actions").hidden = !hasNext && !problem && $("trip-finish").hidden && $("retry-goal").hidden;
  if (problem) {
    const target = reviewTarget(level, plan(), problem, active);
    $("review-error").textContent = target.beforeDeadline
      ? "Проверить расписание до срока"
      : "К такту ошибки";
  }
}
function refreshControls() {
  $("run").classList.toggle("playing", running);
  $("run").textContent = running
    ? "Пауза"
    : preview !== "planned"
      ? "Начать заново"
      : started
        ? "Продолжить"
        : "Пуск";
  $("map-run").textContent = preview === "won" ? "Итог" : problem ? "К ошибке"
    : running ? "Пауза" : started ? "Дальше" : "Пуск";
  $("undo").toggleAttribute("disabled", running || !history.length);
  $("redo").toggleAttribute("disabled", running || !future.length);
  $("step").toggleAttribute("disabled", preview !== "planned");
}
function stop() {
  clearTimeout(timer);
  running = false;
  refreshControls();
}
function pause() {
  sound.stopVoyage();
  stop();
  if (started) showPilot();
  bridge.refresh();
  settleChart($("map"));
}
function resetPreview() {
  sound.stopVoyage();
  stop();
  tick = 0;
  cursor = 0;
  started = false;
}
const port = (id: string) => level.ports.find((p) => p.id === id)!.name;
const reason: Record<Problem["code"], string> = {
  phase: "В этот такт проход закрыт приливом.",
  collision: "Один фарватер одновременно занимают две лодки.",
  early: "Лодка прибудет до сигнала маяка.",
  late: "Письмо не прибыло к указанному сроку.",
  transfer:
    "Письмо ещё не готово к пересадке. Подождите до следующего такта после его прибытия.",
  route: "Из текущего порта нет прямого прохода к этому острову.",
  moving: "Лодка ещё в пути. Для этого такта оставьте «Постой / в пути».",
  finished: "Эта лодка уже выполнила свой контракт.",
  format: "Не удалось прочитать эту команду.",
};
function complete(id: string) {
  return state.entries[id].completed && !historicDrafts.has(id);
}
function finishesChapter() {
  if (complete(level.id)) return false;
  const start = Math.floor(levels.indexOf(level) / 8) * 8;
  return levels.slice(start, start + 8).every(l => l === level || complete(l.id));
}

let lastDraft: ReturnType<typeof plan> | undefined;
let fleet: ReturnType<typeof fleetForecast> = [];
function selectCommand(boat: string, at: number) {
  resetPreview();
  active = boat;
  cursor = at;
  render();
  focusResultTarget($("move-" + cursor));
}
const awards = mountAwards({
  level: () => level, plan, boat: () => active,
  completed: id => state.entries[id].completed,
  select: selectCommand, sound: () => sound.play("paper"),
}, store);

const trips = mountTrips({
  complete: id => state.entries[id].completed, medals: awards.medals,
  launch(index, trip) {
    atlas.close();
    openAt(index, -1, trip);
  },
  sound: () => sound.play("paper"),
});
trips.restore(level.id);
const paintBand = mountBand($<HTMLInputElement>("seek"), $("course-band"));
const tideTable = mountTides($<HTMLDetailsElement>("passages"), $("map"), sound, at => {
  resetPreview();
  cursor = at;
  draw();
});

const radio = mountRadio(sound, store, pause, () => (Number(chapter(level.id).number) - 1) % 8, reason);
const sounding = mountSounding(sound);
const storm = mountStorm(sound, store, pause, sounding.open, () => (Number(chapter(level.id).number) - 1) % 8);
const album = mountAlbum({
  level: () => level, pause, sound, select: selectCommand, plan,
  launch(index) { openAt(index, -1); },
}, store);
const regatta = mountUnison({
  level: () => level, plan, boat: () => active, sound, select: selectCommand,
  launch(index) { atlas.close(); openAt(index, -1); },
}, store);
const bridge = mountBridge(sound,
  () => ({ level, plan: plan(), full: simulation(), active, status: preview, playing: running, started, at: started ? tick : cursor }),
  pause, selectCommand, id => {
    if (running) return;
    const at = fleet.find(b => b.id === id)?.tick ?? 0;
    resetPreview();
    active = id;
    cursor = at;
    sound.play("select");
    render();
  }, winTarget);
const showDepartures = mountDepartures($("departures"), $("map-run"), port, id => {
  if (!started && options.has(id)) edit(cursor, id, true);
});
const navigatorPanel = mountPilot(sound, at => {
  resetPreview();
  cursor = at;
  draw();
}, destination => {
  if (!started && options.has(destination)) edit(cursor, destination, true);
});
function showPilot(full = simulation(), at = tick) {
  navigatorPanel({ level, plan: plan(), full, boat: active, tick: Math.min(at, full.frames.length - 1),
    blocked: !started && !!full.problem && cursor > full.problem.tick,
    started, running });
}
const gridCommand = $<HTMLSelectElement>("grid-command");
const grid = mountOrders($("all-orders"), cell => {
  resetPreview();
  active = cell.boat;
  cursor = cell.tick;
  sound.play("select");
  render();
});
let gridLevel: typeof level | undefined;
function showGrid(full: Run, at: number) {
  if ($("order-panel").hidden) return;
  if (level !== gridLevel) {
    commands(level, gridCommand);
    gridLevel = level;
  }
  const t = Math.min(started ? at : cursor, level.horizon - 1);
  grid.paint(level, plan(), full, { boat: active, tick: t }, undefined, true);
  $("grid-caption").textContent = boatName(active) + " · такт " + t;
  gridCommand.value = plan()[active][t];
  gridCommand.disabled = started;
  $("erase-order").toggleAttribute("disabled", gridCommand.disabled || !gridCommand.value);
}
$("show-orders").onclick = () => {
  const panel = $("order-panel");
  panel.hidden = !panel.hidden;
  $("show-orders").setAttribute("aria-expanded", String(!panel.hidden));
  sound.play("paper");
  if (!panel.hidden) showGrid(simulation(), tick);
};
function editGrid(destination: string) {
  edit(Math.min(cursor, level.horizon - 1), destination, false, true);
}
gridCommand.onchange = () => editGrid(gridCommand.value);
$("erase-order").onclick = () => {
  editGrid("");
  gridCommand.focus({preventScroll: true});
};
let replay: { level: typeof level; draft: ReturnType<typeof plan>; run: Run } | undefined;
function simulation() {
  const draft = plan();
  if (!replay || replay.draft !== draft || replay.level !== level)
    replay = { level, draft, run: simulate(level, draft) };
  return replay.run;
}

const showRelays = mountRelays($("relays"), cell => {
  resetPreview();
  active = cell.boat;
  cursor = cell.tick;
  render();
  sound.play("select");
});
function updateFleet(full: Run) {
  const strip = $("fleet");
  strip.hidden = level.boats.length === 1;
  if (strip.hidden) { fleet = []; return; }
  if (lastDraft !== plan()) {
    lastDraft = plan();
    fleet = fleetForecast(level, lastDraft, full);
    strip.replaceChildren(...fleet.map(({ id, tick: at, arrival }, i) => {
      const b = level.boats[i];
      const button = document.createElement("button");
      const title = document.createElement("b");
      const eta = document.createElement("small");
      title.textContent = id + " → " + port(b.goal);
      eta.textContent = arrival === null ? "До такта " + b.due : "План · " + arrival + " из " + b.due;
      button.toggleAttribute("data-ready", arrival !== null);
      button.title = boatName(id) + " · " + port(b.goal) + ". " + (arrival === null
        ? "Срок — " + b.due : "Прибытие по плану — " + arrival) + ". Выбрать такт " + at;
      button.setAttribute("aria-label", button.title);
      button.append(title, eta);
      button.onclick = () => {
        resetPreview();
        cursor = at;
        sound.play("select");
        if (active !== id) {
          active = id;
          render();
        } else draw();
      };
      return button;
    }));
  }
  for (const [i, control] of Array.from(strip.children).entries())
    control.setAttribute("aria-pressed", String(fleet[i].id === active));
}
let currentRow: HTMLElement | undefined;
let paintedOrders: string[] | undefined;
function draw(focusTerminal = false, advanced = false) {
  const full = simulation();
  const r = atTick(full, tick);
  // Browsing a plan is a projection. Only playback can earn a stamp.
  const projection = !started ? forecast(level, plan(), cursor, active, full) : undefined;
  const f = projection?.frame ?? r.frames.at(-1)!;
  options = projection?.options ?? new Map();
  showDepartures(options, boatName(active));
  preview = r.status;
  // Text counterpart to the chart; not live, so auto-play does not read every hull aloud.
  const positions = $("positions").children;
  for (const [i, h] of f.hulls.entries()) {
    const where = h.arrived !== null ? "доставлено в порт " + port(h.port)
      : h.port ? "в порту " + port(h.port) : "в пути до порта " + port(h.dest) + ", прибытие на такте " + h.eta;
    const label = h.id + " · " + boatName(h.id) + ": " + where + ".";
    if (positions[i].textContent !== label) positions[i].textContent = label;
  }
  problem = r.problem;
  drawChart($("map"), level, f, problem ?? projection?.problem, active,
    advanced ? Math.round(320 / speed) : 200, [...options.keys()], started ? undefined : plan(), full);
  const position = advanced ? passageSound(level, r.frames, tick, Math.round(320 / speed)) : undefined;
  $("edit-tick").hidden = started;
  if (!started) $("edit-tick").textContent = "К такту " + Math.min(cursor, level.horizon - 1);
  $("course-key").hidden = started || !$("map").querySelector("[data-course]");
  updateFleet(full);
  showRelays(level, plan(), full, f, !started);
  showGrid(full, f.tick);
  awards.update();
  tideTable.paint(level, plan(), full, active, started ? f.tick : cursor, !started);
  paintBand(level, full, f.tick);
  $("seek-time").textContent = f.tick + " из " + level.horizon;
  const victory = advanced && r.status === "won";
  const lastStop = victory && trips.last();
  const chapterWin = victory && finishesChapter();
  if (advanced && !victory) {
    const handedOff = f.tick > 0 && level.boats.some(
      b => b.from && plan()[b.id].findIndex(Boolean) === f.tick - 1,
    );
    sound.play(problem?.code === "collision" ? "collision" : problem?.code === "phase" ? "tide"
      : problem ? "error" : handedOff ? "exchange"
      : f.hulls.some(h => h.arrived === f.tick) ? "delivery" : "step", position);
  }
  // During playback the orders don't change. Only move the highlighted
  // row. Draft edits and boat switches supply a different command array.
  const orders = plan()[active];
  if (paintedOrders !== orders) {
    paintedOrders = orders;
    for (let t = 0; t < level.horizon; t++)
      $("row-" + t).classList.toggle("filled", !!orders[t]);
  }
  const row = f.tick < level.horizon ? $("row-" + f.tick) : undefined;
  if (row !== currentRow) {
    currentRow?.classList.remove("current");
    currentRow?.firstElementChild!.setAttribute("aria-pressed", "false");
    row?.classList.add("current");
    row?.firstElementChild!.setAttribute("aria-pressed", "true");
    currentRow = row;
  }
  const hull = f.hulls.find(h => h.id === active)!;
  const nextPort = plan()[active][f.tick];
  const from = level.boats.find(b => b.id === active)!.from;
  const source = from && f.hulls.find(h => h.id === from);
  $("wait").toggleAttribute("disabled", !projection || !!projection.problem || hull.arrived !== null ||
    f.tick >= level.horizon || !hull.port);
  $("course-note").textContent = problem ? reason[problem.code]
    : r.status === "won" ? "Все письма доставлены!"
    : projection?.ready ? "План готов. Нажмите «Пуск», чтобы доставить почту."
    : projection?.problem ? "Проверьте расписание с такта " + f.tick + ". " + reason[projection.problem.code]
    : hull.arrived !== null ? boatName(active) + " у цели. " + (started ? "Письмо доставлено." : "Выберите другую лодку.")
    : !hull.port ? boatName(active) + " в пути. Прибытие в порт «" + port(hull.dest) + "» на такте " + hull.eta + "."
    : started ? boatName(active) + " в порту «" + port(hull.port) + "»."
    : nextPort ? "Такт " + f.tick + " · " + boatName(active) + " → " + port(nextPort) + ". Выберите такт для правки."
    : source && source.arrived === null ? "Сначала доставьте письмо лодкой «" + boatName(source.id) + "»."
    : source && source.arrived === f.tick ? "Письмо в порту. Забрать его можно с такта " + (f.tick + 1) + "."
    : options.size ? "Такт " + f.tick + " · " + boatName(active) + " · Выберите порт."
    : "Такт " + f.tick + " · Нет доступного выхода. Проверьте прилив, срок и другие лодки.";
  for (const [i, dot] of Array.from($("tides").children).entries())
    dot.classList.toggle("high", i === f.tick % level.period);
  $("clock").textContent =
    "Такт " + f.tick + " · фаза " + (f.tick % level.period);
  $("tide-period").textContent =
    level.period === 3 || level.period === 4
      ? "Цикл: " + level.period + " фазы"
      : "Цикл: " + level.period + " фаз";
  $("rows").querySelectorAll(".error").forEach(e => {
    e.classList.remove("error");
    const select = e.querySelector("select");
    select?.removeAttribute("aria-invalid");
    select?.removeAttribute("aria-describedby");
  });
  if (r.problem) {
    stop();
    const q = r.problem;
    status(
      "Такт " +
        q.tick +
        " · " +
        q.boats.map(boatName).join(", ") +
        ". " +
        reason[q.code],
      "bad",
    );
    if (q.boats.includes(active)) {
      const row = $("row-" + q.tick);
      row?.classList.add("error");
      const select = row?.querySelector("select");
      select?.setAttribute("aria-invalid", "true");
      select?.setAttribute("aria-describedby", "result");
    }
  } else if (r.status === "won") {
    stop();
    if (!state.entries[level.id].completed) {
      state.entries[level.id] = { ...state.entries[level.id], completed: true };
      persist({ kind: "stamp", id: level.id, revision: level.version, winningPlan: plan() });
      navigation.refreshCompletion(level.id);
    }
    if (!canWrite || historicDrafts.has(level.id)) {
      status("Доставлено! Штамп виден в этой вкладке. Запись на устройство не подтверждена.", "win");
    } else {
      const allDone = !historicDrafts.has(level.id) && levels.every(
        (l) => l.id === level.id || (state.entries[l.id].completed && !historicDrafts.has(l.id)),
      );
      status(
        allDone
          ? "Доставлено! Все контракты этой партии отмечены штампами."
          : "Доставлено! Почтовый штамп получен. Можно выбрать другой контракт.",
        "win",
      );
    }
    const writable = canWrite && !historicDrafts.has(level.id);
    const saved = advanced ? awards.record(writable) : true;
    const received = victory && album.receive(r, writable);
    const flag = victory && regatta.receive(r, writable);
    if (victory) sound.play(flag ? "unison" : received ? "souvenir" :
      lastStop && !trips.remaining() ? "seal" : chapterWin ? "chapter" : "win", position);
    const score = document.createElement("strong");
    score.className = "challenge";
    const early = goals(level).fastest;
    const pace = early === f.tick ? "Экспресс! Такт " + f.tick + "." : "Финиш на такте " + f.tick + ". Цель — " + early + ".";
    score.textContent = challenge(level, plan(), f.tick) + " " + pace;
    if (!saved && writable) score.textContent += " Рекорд виден только в этой вкладке.";
    $("result").append(score);
    renderGraduation();
  } else
    status(
      projection?.ready ? "План готов. Нажмите «Пуск» для проверки."
      : tick === 0
        ? "Составьте расписание. Пустой такт означает ожидание."
        : "Прогноз: такт " + tick + ". Сроки указаны у каждой лодки.",
    );
  album.update(full, started ? r : undefined);
  regatta.update(started ? r : full, started);
  refreshControls();
  updateResultActions();
  showPilot(full, f.tick);
  if (r.status === "won") updateProgress();
  $("review").hidden = r.status === "planned";
  bridge.refresh();
  if (bridge.active() && r.status !== "planned") {
    if (advanced) {
      $("bridge-review").focus({ preventScroll: true });
      $("bridge-result").scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  } else if (focusTerminal && r.status !== "planned") {
    focusResultTarget(
      problem ? $("review-error") : winTarget(),
    );
  }
  return r.status;
}
function winTarget() {
  if (!$("trip-finish").hidden) return $("trip-finish");
  if (!$("retry-goal").hidden) return $("retry-goal");
  return nextContract() ? $("next-contract") : $("result");
}
function updateProgress() {
  const contract = $<HTMLSelectElement>("levels").value;
  $("voyage-play").hidden = !contract;
  $("voyage-play").textContent = "Играть · " + contract.slice(3);
  $("progress").textContent = levels.filter(l => complete(l.id)).length + " / " + levels.length;
  const shown = Array.from($<HTMLSelectElement>("levels").options).filter(o => o.value);
  $("chapter-score").textContent = "В главе " + shown.filter(o => complete(o.value)).length + " из " + shown.length;
  $("stamps").replaceChildren(...shown.map(o => {
    const dot = document.createElement("span");
    dot.classList.toggle("stamped", complete(o.value));
    dot.classList.toggle("here", o.value === level.id);
    return dot;
  }));
}

function edit(t: number, after: string, fromChart = false, stay = false,
  replay?: { action: "undo" | "redo"; change: Edit }, guided = false) {
  const entry = state.entries[level.id];
  const before = entry.plan[active][t];
  const next = replay ? replay.action === "redo" ? replay.change.next : t
    : stay ? t : fromChart ? (options.get(after) ?? t + 1) : 0;
  resetPreview();
  let conflict = false;
  if (before !== after) {
    const moves = [...entry.plan[active]];
    moves[t] = after;
    state.entries[level.id] = { ...entry, plan: { ...entry.plan, [active]: moves } };
    $<HTMLSelectElement>("move-" + t).value = after;
    const result = persist({
      kind: "cell", id: level.id, revision: level.version, boat: active, tick: t,
      before, after, wasCompleted: entry.completed,
    });
    conflict = result === "conflict" || result === "unchanged";
  }
  if (!conflict) {
    cursor = next;
    if (replay) {
      (replay.action === "undo" ? future : history).push(replay.change);
    } else if (fromChart || before !== after) {
      future.length = 0;
      history.push({ boat: active, tick: t, before, after, next });
      if (history.length > 64) history.shift();
    }
  }
  const x = level.ports.find(p => p.id === (after || before))?.xy[0];
  sound.play(conflict ? "error" : replay ? (replay.action === "redo" ? "redo" : "rewind") : guided ? "passage" : before && !after ? "erase" :
    fromChart ? (after ? "plot" : "wait") : "paper", x === undefined ? undefined : { x, boat: active });
  if (!$("hints").hidden) setHint(true);
  draw();
  return !conflict;
}

$("sounding-open").onclick = () => {
  pause();
  sounding.open({
    level, map: $("map"),
    state: () => ({
      plan: plan(), full: simulation(), cell: { boat: active, tick: started ? tick : cursor }, canUndo: !!history.length,
    }),
    commit(change) {
      resetPreview();
      active = change.boat;
      cursor = change.tick;
      render();
      return edit(cursor, change.destination, true, false, undefined, true);
    },
    undo: () => replayEdit("undo"),
    launch: () => { resetPreview(); draw(); $("run").click(); },
  });
};
$("map").onclick = event => {
  if (started || !(event.target instanceof Element)) return;
  const id = event.target.closest("[data-port][data-open]")?.getAttribute("data-port");
  if (id && options.has(id)) edit(cursor, id, true);
  else tideTable.inspect(event.target, event);
};
$("edit-tick").onclick = () => focusResultTarget($("move-" + Math.min(cursor, level.horizon - 1)));
$("wait").onclick = () => edit(cursor, "", true);
function replayEdit(action: "undo" | "redo") {
  if (running) return;
  const undo = action === "undo";
  const change = (undo ? history : future).pop();
  if (!change) return;
  if (plan()[change.boat][change.tick] !== (undo ? change.after : change.before)) {
    history.length = future.length = 0;
    $("save-state").textContent = "Маршрут изменился. История ходов очищена.";
    refreshControls();
    bridge.refresh();
    return;
  }
  if (active !== change.boat) {
    active = change.boat;
    render();
  }
  edit(change.tick, undo ? change.before : change.after, false, false, { action, change });
}
$("undo").onclick = () => replayEdit("undo");
$("redo").onclick = () => replayEdit("redo");
function zoom(enlarge: boolean) {
  $("zoom").setAttribute("aria-pressed", String(enlarge));
  $("pan").hidden = !enlarge;
  const map = $("map");
  map.classList.toggle("large", enlarge);
  if (enlarge) {
    centerBoat(map);
    map.tabIndex = 0;
    map.setAttribute("aria-describedby", "pan");
  } else {
    if (map.hasAttribute("tabindex")) map.scrollLeft = 0;
    map.removeAttribute("tabindex");
    map.removeAttribute("aria-describedby");
  }
}
$("zoom").onclick = () => {
  zoom(!$("map").classList.contains("large"));
  sound.play("select");
};
window.matchMedia("(max-width: 650px)").addEventListener("change", () => zoom(false));

function renderGraduation() {
  document.getElementById("school-score")?.remove();
  if (lesson !== lessons.length - 1 || preview !== "won") return;
  const total = lessons.filter(item => complete(levels[item.index].id)).length;
  const summary = document.createElement("strong");
  summary.id = "school-score";
  summary.className = "challenge";
  summary.textContent = total === lessons.length ? "Школа штурмана пройдена!"
    : "Уроки со штампом — " + total + " из " + lessons.length + ".";
  $("result").append(summary);
}
function renderLesson() {
  trips.banner();
  const item = lessons[lesson];
  $("lesson").hidden = !item;
  if (item) {
    $("lesson-title").textContent = "Урок " + (lesson + 1) + " из " + lessons.length + " · " + item.title;
    $("lesson-advice").textContent = item.advice;
  }
}
function buildBoard() {
  zoom(false);
  renderLesson();
  const series = chapter(level.id);
  const coast = (Number(series.number) - 1) % coasts.length;
  sound.scene(coast);
  $("atlas").textContent = "ПОЛЕВОЙ АТЛАС · " + series.number;
  $("tier").textContent = (study.get(level.id)?.tier ?? 1) + " из 5";
  $("tides").replaceChildren(...Array.from({ length: level.period }, (_, phase) => {
    const dot = document.createElement("span");
    dot.textContent = String(phase);
    return dot;
  }));
  $("kicker").textContent =
    "Контракт " + level.id.slice(3) + " · " + series.name;
  $("series-footer").textContent =
    "Архипелаг № " + series.number + " · " + series.name + " · " + coasts[coast];
  $("title").textContent = level.title;
  $("brief").textContent = level.brief;
  $("positions").replaceChildren(...level.boats.map(() => document.createElement("li")));
  const boats = $("boats");
  boats.replaceChildren();
  for (const b of level.boats) {
    const btn = document.createElement("button");
    btn.textContent = b.id + " · " + boatName(b.id);
    const due = document.createElement("small");
    due.className = "boat-due";
    due.textContent = "До такта " + b.due;
    btn.append(document.createTextNode(" "), due);
    btn.onclick = () => {
      if (active === b.id) {
        if (cursor && !started) {
          cursor = 0;
          draw();
        }
        return;
      }
      active = b.id;
      cursor = 0;
      sound.play("select");
      render();
      btn.focus({ preventScroll: true });
    };
    boats.append(btn);
  }
  const rows = $("rows");
  currentRow = paintedOrders = undefined;
  rows.replaceChildren();
  for (let t = 0; t < level.horizon; t++) {
    const label = document.createElement("div");
    label.className = "row";
    label.id = "row-" + t;
    const cap = document.createElement("button");
    cap.setAttribute("aria-pressed", "false");
    cap.title = "Посмотреть такт " + t + " на карте";
    cap.setAttribute("aria-label", cap.title);
    cap.onclick = () => {
      resetPreview();
      cursor = t;
      sound.play("select");
      draw();
      if (window.matchMedia("(max-width: 960px)").matches) {
        $("chart-panel").focus({ preventScroll: true });
        $("chart-panel").scrollIntoView({ block: "start", behavior: "instant" });
      }
    };
    cap.textContent = "Такт " + t;
    const phase = document.createElement("small");
    phase.className = "tick-phase";
    phase.textContent = "Фаза " + (t % level.period);
    cap.append(phase);
    const sel = document.createElement("select");
    sel.id = "move-" + t;

    sel.add(new Option("Постой / в пути", ""));
    for (const p of level.ports) sel.add(new Option("→ " + p.name, p.id));
    sel.onchange = () => edit(t, sel.value);
    label.append(cap, sel);
    rows.append(label);
  }
  const ul = $("routes");
  ul.replaceChildren(
    ...level.lanes.map((e) => {
      const li = document.createElement("li");
      li.textContent =
        port(e.a) +
        " ↔ " +
        port(e.b) +
        " · длительность " +
        e.length +
        " · " +
        (e.phases.length === level.period
          ? "все фазы"
          : "фазы " + e.phases.join(", "));
      return li;
    }),
  );
  updateProgress();
}

// The table, route descriptions and controls belong to the contract.
// Keep their DOM identity (and keyboard focus) when changing boats.
let mounted: typeof level | undefined;
function render() {
  if (mounted !== level) {
    mounted = level;
    buildBoard();
  }
  for (const [i, button] of Array.from($("boats").children).entries())
    button.setAttribute("aria-pressed", String(level.boats[i].id === active));
  if (!$("hints").hidden) setHint(true);
  const b = level.boats.find((b) => b.id === active)!;
  $("mission").textContent =
    port(b.start) +
    " → " +
    port(b.goal) +
    ". Доставить к такту " +
    b.due +
    "." +
    (b.from
      ? " Пересадка после доставки лодкой «" + boatName(b.from) + "»."
      : "");
  const opening = level.lanes.flatMap((e) => {
    const dest = e.a === b.start ? e.b : e.b === b.start ? e.a : "";
    if (!dest) return [];
    const phases = Array.from({ length: level.period }, (_, i) => i).filter(
      (start) => canSail(e, level.period, start),
    );
    return [
      port(dest) +
        " (" +
        (!phases.length
          ? "нет полного окна"
          : phases.length === level.period
            ? "все фазы"
            : "фазы " + phases.join(", ")) +
        ")",
    ];
  });
  $("start-windows").textContent =
    "Выход из порта «" + port(b.start) + "» · " +
    (opening.join("; ") || "нет прямых проходов") +
    ".";
  for (let t = 0; t < level.horizon; t++) {
    const sel = $<HTMLSelectElement>("move-" + t);
    sel.setAttribute("aria-label", boatName(active) + ", такт " + t + ", фаза " + (t % level.period));
    sel.value = plan()[active][t];
  }
  draw();
}
const navigation = mountCampaignNavigation(
  $<HTMLSelectElement>("chapters"),
  $<HTMLSelectElement>("levels"),
  $("catalog-note"),
  levels,
  chapter,
  level.id,
  complete,
  (id) => {
    resetPreview();
    level = levelById.get(id)!;
    history.length = future.length = 0;
    if (levels[lessons[lesson]?.index] !== level) lesson = -1;
    trips.checkSelection(id);
    sound.play("contract");
    active = level.boats[0].id;
    state.selected = id;
    setHint(false);
    persist({ kind: "select", id });
    render();
  },
);
function openAt(index: number, training: number, expedition = -1) {
  lesson = training;
  const id = levels[index].id;
  trips.join(expedition, id);
  if (!navigation.open(id)) {
    const chapters = $<HTMLSelectElement>("chapters");
    const here = chapter(level.id).number;
    if (chapters.value !== here) {
      chapters.value = here;
      chapters.dispatchEvent(new Event("change"));
    }
    // A player may join the school from the very same contract. Don't
    // re-open or overwrite its draft, result, undo stack or playback position.
    renderLesson();
    renderGraduation();
    updateResultActions();
  }
  if (bridge.active()) $("map-run").focus({ preventScroll: true });
  else focusResultTarget($("title"));
}
const chartbook = mountChartbook({
  current: () => level, done: complete, pause, sound,
  medals: awards.medals, personal: awards.personal,
  draft: id => Object.values(state.entries[id].plan).some(row => row.some(Boolean)),
  launch: index => openAt(index, -1),
});
const atlas = mountAtlas(() => level.id, complete, openAt, pause, () => sound.play("paper"),
  awards.medals, trips.open, () => sound.play("expedition"), regatta.show);
$("leave-trip").onclick = () => openAt(levels.indexOf(level), -1);
$("retry-goal").onclick = () => {
  if (!trips.active()) return;
  const goal = trips.remaining();
  if (!goal || goal === "stamp") return;
  resetPreview();
  draw();
  const badge = $("award-" + goal);
  if (badge.getAttribute("aria-expanded") !== "true") badge.click();
  focusResultTarget($("coach"));
};
$("leave-school").onclick = () => openAt(levels.indexOf(level), -1);
$("seek").oninput = () => {
  const target = $<HTMLInputElement>("seek").valueAsNumber;
  resetPreview();
  cursor = target;
  draw();
};
$("chapters").addEventListener("change", updateProgress);
$("speed").onclick = () => {
  speed = speed === 1 ? 2 : 1;
  $("speed").textContent = speed + "×";
  sound.play("speed");
  bridge.refresh();
};
$("rewind").onclick = () => {
  sound.play("rewind");
  resetPreview();
  draw();
};
$("step").onclick = () => {
  stop();
  if (!started && cursor) {
    cursor = 0;
    draw();
  }
  started = true;
  tick = Math.min(tick + 1, level.horizon);
  draw(true, true);
};
$("next-contract").onclick = () => {
  const next = nextContract();
  if (next) openAt(levels.indexOf(next), lesson < 0 ? -1 : lesson + 1, trips.current());
};
$("review-error").onclick = () => {
  if (!problem) return;
  const target = reviewTarget(level, plan(), problem, active);
  if (active !== target.boat) {
    active = target.boat;
    render();
  }
  const row = $("move-" + target.tick);
  if (row) focusResultTarget(row);
};
$("map-run").onclick = () => {
  if (problem) $("review-error").click();
  else if (preview === "won") focusResultTarget(winTarget());
  else $("run").click();
};
$("run").onclick = () => {
  if (running) {
    pause();
    sound.play("pause");
    return;
  }
  if (preview !== "planned") resetPreview();
  sound.stopVoyage();
  running = true;
  started = true;
  sound.play("start");
  draw();
  const advance = () => {
    if (!running) return;
    tick++;
    if (draw(false, true) === "planned" && running)
      timer = window.setTimeout(advance, 430 / speed);
  };
  if (running) timer = window.setTimeout(advance, 430 / speed);
};
function setHint(open: boolean) {
  $("hints").hidden = !open;
  $("hint").setAttribute("aria-expanded", String(open));
  if (!open) return;
  const clue = guide(level, plan(), active);
  $("advice").textContent = level.hint;
  $("focus-clue").textContent = clue.focus;
  $("why-clue").textContent = clue.reason;
  $("move-clue").textContent = clue.action;
  $("why-clue").hidden = false;
  const more = $("more-clue");
  more.hidden = false;
  more.textContent = clue.target ? "Показать один ход" : "О проверке";
  $("move-clue").hidden = true;
  more.onclick = () => {
    if ($("move-clue").hidden) {
      sound.play("paper");
      $("move-clue").hidden = false;
      more.hidden = !clue.target;
      more.textContent = "К нужному такту";
    } else if (clue.target) {
      selectCommand(clue.target.boat, clue.target.tick);
    }
  };
}
$("hint").onclick = () => {
  sound.play($("hints").hidden ? "hint" : "paper");
  setHint($("hints").hidden);
};
// History navigation can arrive before a visibility change or a portal pause.
let pageAway = false;
function resumeSound() {
  if (!pageAway && !document.hidden && !document.body.inert && !document.querySelector("main")?.inert)
    void sound.resume();
}
function pausePage() {
  pause();
  radio.pause();
  storm.pause();
  sounding.pause();
  chartbook.pause();
  sound.silence();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pausePage();
  else resumeSound();
});
window.addEventListener("pagehide", () => {
  pageAway = true;
  document.documentElement.inert = true;
  pausePage();
});
window.addEventListener("pageshow", () => {
  if (pageAway) {
    pageAway = false;
    document.documentElement.inert = false;
  }
  resumeSound();
});
$("save-state").textContent = canWrite
  ? "Прогресс на этом устройстве"
  : "Временная сессия: сохранение недоступно";
render();

// Restore large logbooks in short idle slices after the first paint. Opening
// the atlas early runs the same validation synchronously for uncached records.
if (store && typeof window.requestIdleCallback === "function") {
  const pending = levels.filter(l => complete(l.id));
  const prepare = (idle: IdleDeadline) => {
    const until = performance.now() + 4;
    while (pending.length && idle.timeRemaining() > 1 && performance.now() < until)
      awards.medals(pending.pop()!);
    if (pending.length) window.requestIdleCallback(prepare);
  };
  if (pending.length) window.requestIdleCallback(prepare);
}

// Imported by the opt-in portal entry only; dropped from the standalone bundle.
export const portalPreview = {
  running: () => running,
  stop: () => { pause(); sound.silence(); },
  silence: () => { sounding.close(); chartbook.close(); storm.close(); bridge.close(false); album.close(); radio.close(); atlas.close(); settleChart($("map")); sound.silence(); },
  resumeSound,
  resume: () => { if (!running && preview === "planned") $("run").click(); },
};
