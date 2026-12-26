import "./style.css";
import { Signal } from "./audio.ts";
import { simulate, type Problem, type Run } from "./core.ts";
import { levels, boatName, chapter } from "./levels.ts";
import { loadSave, fresh, writeSave, type SaveChange } from "./save.ts";
import { chart } from "./chart.ts";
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
  if (!store || !canWrite) return;
  if (change.kind !== "select" && historicDrafts.has(change.id)) {
    $("save-state").textContent = historicNotice;
    return;
  }
  const before = state.entries;
  const result = writeSave(levels, store, change);
  if ("value" in result) {
    state.entries = result.value.entries;
    for (const [id, draft] of historicDrafts) state.entries[id] = draft;
    const played = change.kind === "stamp" ? before[change.id].plan : undefined;
    const draftChanged = played !== undefined &&
      JSON.stringify(played) !== JSON.stringify(state.entries[change.id].plan);
    if (draftChanged) {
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
    return;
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
    reasons[result.status] + " Дальнейшие изменения остаются только в этой вкладке до перезагрузки.";
}
function status(msg: string, kind = "") {
  $("result").className = kind;
  $("result").textContent = msg;
}
const sound = new Signal();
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
    const margin = 14;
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
  $("run").textContent = running
    ? "Пауза"
    : preview !== "planned"
      ? "Начать заново"
      : started
        ? "Продолжить"
        : "Пуск";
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
function draw(focusTerminal = false) {
  const r = simulate(level, plan(), tick),
    f = r.frames.at(-1)!;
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
  $("map").innerHTML = chart(level, f, r.problem);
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
      sound.play(true);
      state.entries[level.id].completed = true;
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
  } else
    status(
      tick === 0
        ? "Составьте расписание. Пустой такт означает ожидание."
        : "Прогноз: такт " + tick + ". Сроки указаны у каждой лодки.",
    );
  refreshControls();
  updateResultActions();
  if (focusTerminal && r.status !== "planned") {
    focusResultTarget(
      $(problem ? "review-error" : nextContract() ? "next-contract" : "result"),
    );
  }
  return r.status;
}
function render() {
  const series = chapter(level.id);
  $("atlas").textContent = "Полевой атлас · " + series.number;
  $("kicker").textContent =
    "Контракт " + level.id.slice(3) + " / серия «" + series.name + "»";
  $("series-footer").textContent =
    "Архипелаг № " + series.number + " · " + series.name;
  $("title").textContent = level.title;
  $("brief").textContent = level.brief;
  $("advice").textContent = level.hint;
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
      render();
      (
        $("boats").querySelector("[aria-pressed=true]") as HTMLButtonElement
      )?.focus();
    };
    boats.append(btn);
  }
  const b = level.boats.find((b) => b.id === active)!;
  $("mission").textContent =
    "Конверт: " +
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
      (start) =>
        Array.from(
          { length: e.length },
          (_, i) => (start + i) % level.period,
        ).every((phase) => e.phases.includes(phase)),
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
    "Выход из первого порта по приливу: " +
    (opening.join("; ") || "нет прямых проходов") +
    ".";
  const rows = $("rows");
  rows.replaceChildren();
  for (let t = 0; t < level.horizon; t++) {
    const label = document.createElement("label");
    label.className = "row";
    label.id = "row-" + t;
    const cap = document.createElement("b");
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
    sel.onchange = () => {
      resetPreview();
      const entry = state.entries[level.id];
      const before = entry.plan[active][t];
      entry.plan[active][t] = sel.value;
      persist({
        kind: "cell", id: level.id, revision: level.version, boat: active, tick: t,
        before, after: sel.value, wasCompleted: entry.completed,
      });
      draw();
    };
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
    active = level.boats[0].id;
    state.selected = id;
    setHint(false);
    persist({ kind: "select", id });
    render();
  },
);
$("rewind").onclick = () => {
  resetPreview();
  draw();
};
$("step").onclick = () => {
  stop();
  started = true;
  tick = Math.min(tick + 1, level.horizon);
  draw(true);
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
$("run").onclick = () => {
  if (running) {
    stop();
    return;
  }
  if (preview !== "planned") resetPreview();
  running = true;
  started = true;
  draw();
  const advance = () => {
    if (!running) return;
    tick++;
    if (draw() === "planned" && running)
      timer = window.setTimeout(advance, 430);
  };
  if (running) timer = window.setTimeout(advance, 430);
};
function setHint(open: boolean) {
  $("advice").hidden = !open;
  $("hint").setAttribute("aria-expanded", String(open));
}
$("hint").onclick = () => setHint($("advice").hidden);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stop();
    sound.silence();
  }
});
window.addEventListener("pagehide", () => {
  stop();
  sound.silence();
});
$("sound").onclick = async () => {
  const on = await sound.toggle();
  $("sound").textContent = on ? "Звук: вкл." : "Звук: выкл.";
  $("sound").setAttribute("aria-pressed", String(on));
};
$("save-state").textContent = canWrite
  ? "Прогресс на этом устройстве"
  : "Временная сессия: сохранение недоступно";
render();

// Imported by the opt-in portal entry only; dropped from the standalone bundle.
export const portalPreview = {
  running: () => running,
  stop: () => { stop(); sound.silence(); },
  silence: () => sound.silence(),
  resume: () => { if (!running && preview === "planned") $("run").click(); },
};
