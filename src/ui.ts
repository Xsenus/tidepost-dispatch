import "./style.css";
import { mountSound } from "./sound-controls.ts";
import { canSail, forecast } from "./planning.ts";
import { guide, challenge } from "./guide.ts";
import { simulate, type Problem, type Run } from "./core.ts";
import { levels, boatName, chapter, study } from "./levels.ts";
import { loadSave, fresh, createWriter, type SaveChange } from "./save.ts";
import { drawChart } from "./chart.ts";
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
const sound = mountSound($("sound"), $("ambient"), store);
let speed = 1;
let cursor = 0;
let options = new Map<string, number>();
type Edit = { boat: string; tick: number; before: string; after: string };
const history: Edit[] = [];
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
        (change.kind === "cell" && result.status === "unchanged")) history.length = 0;
    for (const [id, draft] of historicDrafts) state.entries[id] = draft;
    const played = change.kind === "stamp" ? before[change.id].plan : undefined;
    const draftChanged = played !== undefined &&
      JSON.stringify(played) !== JSON.stringify(state.entries[change.id].plan);
    if (draftChanged) {
      history.length = 0;
      // Keep the just-played board on screen. The newer draft stays in storage.
      state.entries[change.id] = { ...state.entries[change.id], plan: played };
    }
    for (const l of levels)
      if (before[l.id].completed !== state.entries[l.id].completed)
        navigation.refreshCompletion(l.id);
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
  $("next-contract").hidden = !hasNext;
  $("review-error").hidden = !problem;
  $("result-actions").hidden = !hasNext && !problem;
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
  $("step").toggleAttribute("disabled", preview !== "planned");
}
function stop() {
  clearTimeout(timer);
  running = false;
  refreshControls();
}
function resetPreview() {
  stop();
  tick = 0;
  cursor = 0;
  started = false;
}
const port = (id: string) => level.ports.find((p) => p.id === id)!.name;
const reason: Record<Problem["code"], string> = {
  phase: "В этот такт проход закрыт приливом.",
  collision: "Один фарватер одновременно занимают две лодки.",
  late: "Письмо не прибыло к указанному сроку.",
  transfer:
    "Письмо ещё не готово к пересадке. Подождите до следующего такта после его прибытия.",
  route: "Из текущего порта нет прямого прохода к этому острову.",
  moving: "Лодка ещё в пути. Для этого такта оставьте «Постой / в пути».",
  finished: "Эта лодка уже выполнила свой контракт.",
  format: "Не удалось прочитать эту команду.",
};
function draw(focusTerminal = false, advanced = false) {
  const r = simulate(level, plan(), tick);
  // Browsing a plan is a projection. Only playback can earn a stamp.
  const projection = !started ? forecast(level, plan(), cursor, active) : undefined;
  const f = projection?.frame ?? r.frames.at(-1)!;
  options = projection?.options ?? new Map();
  preview = r.status;
  // Text counterpart to the chart; not live, so auto-play does not read every hull aloud.
  $("positions").replaceChildren(...f.hulls.map(h => {
    const li = document.createElement("li");
    const where = h.arrived !== null ? "доставлено в порт " + port(h.port)
      : h.port ? "в порту " + port(h.port) : "в пути до порта " + port(h.dest) + ", прибытие на такте " + h.eta;
    li.textContent = h.id + " · " + boatName(h.id) + ": " + where + ".";
    return li;
  }));
  problem = r.problem;
  drawChart($("map"), level, f, problem ?? projection?.problem, active,
    advanced ? Math.round(320 / speed) : 200, [...options.keys()]);
  if (advanced) {
    const handedOff = f.tick > 0 && level.boats.some(
      b => b.from && plan()[b.id].findIndex(Boolean) === f.tick - 1,
    );
    sound.play(problem ? "error" : r.status === "won" ? "win" : handedOff ? "exchange"
      : f.hulls.some(h => h.arrived === f.tick) ? "delivery" : "step");
  }
  for (let t = 0; t < level.horizon; t++) {
    const row = $("row-" + t);
    row.classList.toggle("current", t === f.tick);
    row.classList.toggle("filled", !!plan()[active][t]);
    row.querySelector("button")!.setAttribute("aria-pressed", String(t === f.tick));
  }
  const hull = f.hulls.find(h => h.id === active)!;
  const nextPort = plan()[active][f.tick];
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
    : options.size ? "Такт " + f.tick + " · Укажите на карте, куда пойдёт «" + boatName(active) + "»."
    : "Такт " + f.tick + " · Нет доступного выхода. Проверьте прилив, срок и другие лодки.";
  for (const [i, dot] of Array.from($("tides").children).entries())
    dot.classList.toggle("high", i === f.tick % level.period);
  $("clock").textContent =
    "Такт " + f.tick + " · фаза " + (f.tick % level.period);
  $("tide-period").textContent =
    level.period === 3 || level.period === 4
      ? "Цикл: " + level.period + " фазы"
      : "Цикл: " + level.period + " фаз";
  document.querySelectorAll(".row.error").forEach(e => {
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
    const score = document.createElement("strong");
    score.className = "challenge";
    score.textContent = challenge(level, plan(), f.tick);
    $("result").append(score);
  } else
    status(
      projection?.ready ? "План готов. Нажмите «Пуск» для проверки."
      : tick === 0
        ? "Составьте расписание. Пустой такт означает ожидание."
        : "Прогноз: такт " + tick + ". Сроки указаны у каждой лодки.",
    );
  refreshControls();
  updateResultActions();
  if (!started || r.status === "won") updateProgress();
  if (focusTerminal && r.status !== "planned") {
    focusResultTarget(
      $(problem ? "review-error" : nextContract() ? "next-contract" : "result"),
    );
  }
  return r.status;
}
function updateProgress() {
  const complete = (id: string) => state.entries[id].completed && !historicDrafts.has(id);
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

function edit(t: number, after: string, fromChart = false, undo = false) {
  const entry = state.entries[level.id];
  const before = entry.plan[active][t];
  const next = undo ? t : fromChart ? (options.get(after) ?? t + 1) : 0;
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
    if (!undo && (fromChart || before !== after)) {
      history.push({ boat: active, tick: t, before, after });
      if (history.length > 64) history.shift();
    }
  }
  sound.play(undo ? "rewind" : "paper");
  if (!$("hints").hidden) setHint(true);
  draw();
}
$("map").onclick = event => {
  if (started || !(event.target instanceof Element)) return;
  const id = event.target.closest("[data-port][data-open]")?.getAttribute("data-port");
  if (id && options.has(id)) edit(cursor, id, true);
};
$("wait").onclick = () => edit(cursor, "", true);
$("undo").onclick = () => {
  if (running) return;
  const last = history.pop();
  if (!last) return;
  if (plan()[last.boat][last.tick] !== last.after) {
    history.length = 0;
    $("undo").toggleAttribute("disabled", true);
    $("save-state").textContent = "Маршрут изменился. Отмена недоступна.";
    return;
  }
  if (active !== last.boat) {
    active = last.boat;
    render();
  }
  edit(last.tick, last.before, false, true);
};
function render() {
  const series = chapter(level.id);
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
    "Архипелаг № " + series.number + " · " + series.name;
  $("title").textContent = level.title;
  $("brief").textContent = level.brief;
  if (!$("hints").hidden) setHint(true);
  const boats = $("boats");
  boats.replaceChildren();
  for (const b of level.boats) {
    const btn = document.createElement("button");
    btn.textContent = b.id + " · " + boatName(b.id);
    const due = document.createElement("small");
    due.className = "boat-due";
    due.textContent = "До такта " + b.due;
    btn.append(document.createTextNode(" "), due);
    btn.setAttribute("aria-pressed", String(b.id === active));
    btn.onclick = () => {
      active = b.id;
      cursor = 0;
      sound.play("select");
      render();
      (
        $("boats").querySelector("[aria-pressed=true]") as HTMLButtonElement
      )?.focus();
    };
    boats.append(btn);
  }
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
  const rows = $("rows");
  rows.replaceChildren();
  for (let t = 0; t < level.horizon; t++) {
    const label = document.createElement("div");
    label.className = "row";
    label.id = "row-" + t;
    const cap = document.createElement("button");
    cap.title = "Посмотреть такт " + t + " на карте";
    cap.setAttribute("aria-label", cap.title);
    cap.onclick = () => {
      resetPreview();
      cursor = t;
      sound.play("select");
      draw();
    };
    cap.textContent = "Такт " + t;
    const phase = document.createElement("small");
    phase.className = "tick-phase";
    phase.textContent = "Фаза " + (t % level.period);
    cap.append(phase);
    const sel = document.createElement("select");
    sel.id = "move-" + t;
    sel.setAttribute(
      "aria-label",
      boatName(active) + ", такт " + t + ", фаза " + (t % level.period),
    );
    sel.add(new Option("Постой / в пути", ""));
    for (const p of level.ports) sel.add(new Option("→ " + p.name, p.id));
    sel.value = plan()[active][t];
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
  draw();
}
const navigation = mountCampaignNavigation(
  $<HTMLSelectElement>("chapters"),
  $<HTMLSelectElement>("levels"),
  $("catalog-note"),
  levels,
  chapter,
  level.id,
  (id) => state.entries[id].completed && !historicDrafts.has(id),
  (id) => {
    resetPreview();
    level = levelById.get(id)!;
    history.length = 0;
    sound.play("paper");
    active = level.boats[0].id;
    state.selected = id;
    setHint(false);
    persist({ kind: "select", id });
    render();
  },
);
$("chapters").addEventListener("change", updateProgress);
$("speed").onclick = () => {
  speed = speed === 1 ? 2 : 1;
  $("speed").textContent = speed + "×";
  sound.play("select");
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
  if (next && navigation.open(next.id)) focusResultTarget($("title"));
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
  else if (preview === "won") focusResultTarget(nextContract() ? $("next-contract") : $("result"));
  else $("run").click();
};
$("run").onclick = () => {
  if (running) {
    stop();
    return;
  }
  if (preview !== "planned") resetPreview();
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
      resetPreview();
      active = clue.target.boat;
      cursor = clue.target.tick;
      render();
      focusResultTarget($("move-" + cursor));
    }
  };
}
$("hint").onclick = () => {
  sound.play("paper");
  setHint($("hints").hidden);
};
function resumeSound() {
  if (!document.hidden && !document.body.inert && !document.querySelector("main")?.inert)
    void sound.resume();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stop();
    sound.silence();
  } else resumeSound();
});
window.addEventListener("pagehide", () => {
  stop();
  sound.silence();
});
window.addEventListener("pageshow", resumeSound);
$("save-state").textContent = canWrite
  ? "Прогресс на этом устройстве"
  : "Временная сессия: сохранение недоступно";
render();

// Imported by the opt-in portal entry only; dropped from the standalone bundle.
export const portalPreview = {
  running: () => running,
  stop: () => { stop(); sound.silence(); },
  silence: () => sound.silence(),
  resumeSound,
  resume: () => { if (!running && preview === "planned") $("run").click(); },
};
