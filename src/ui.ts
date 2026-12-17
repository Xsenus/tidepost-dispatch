import "./style.css";
import { Signal } from "./audio.ts";
import { simulate, type Problem, type Run } from "./core.ts";
import { levels, boatName } from "./levels.ts";
import { loadSave, fresh, writeSave, type SaveChange } from "./save.ts";
import { chart } from "./chart.ts";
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
let canWrite = load.canWrite;
let level = levels.find((l) => l.id === state.selected)!,
  active = level.boats[0].id,
  tick = 0,
  running = false,
  started = false,
  preview: Run["status"] = "planned",
  timer = 0;
function persist(change: SaveChange): boolean {
  const updated = store && canWrite ? writeSave(levels, store, change) : null;
  canWrite = updated !== null;
  $("save-state").textContent = canWrite
    ? "Прогресс на этом устройстве"
    : "Временная сессия: сохранение недоступно";
  if (!updated) return false;

  const previous = state.entries;
  // Finishing the currently displayed replay must not change its plan midway.
  // The newer stored draft remains on disk and loads on edit/open/reload.
  if (change.kind === "complete")
    updated.entries[change.id].plan = previous[change.id].plan;
  state.entries = updated.entries;
  if (
    Object.keys(state.entries).some(
      (id) => state.entries[id].completed !== previous[id].completed,
    )
  )
    updateList();
  return true;
}
function status(msg: string, kind = "") {
  $("result").className = kind;
  $("result").textContent = msg;
}
const sound = new Signal();
const plan = () => state.entries[level.id].plan;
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
function draw() {
  const r = simulate(level, plan(), tick),
    f = r.frames.at(-1)!;
  preview = r.status;
  $("map").innerHTML = chart(level, f, r.problem);
  $("clock").textContent =
    "Такт " + f.tick + " · фаза " + (f.tick % level.period);
  document.querySelectorAll(".row").forEach((e) => e.classList.remove("error"));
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
    if (q.boats.includes(active)) $("row-" + q.tick)?.classList.add("error");
  } else if (r.status === "won") {
    stop();
    status(
      "Доставлено! Почтовый штамп получен. Можно выбрать следующий контракт.",
      "win",
    );
    if (!state.entries[level.id].completed) {
      sound.play(true);
      state.entries[level.id].completed = true;
      persist({ kind: "complete", id: level.id });
      updateList();
    }
  } else
    status(
      tick === 0
        ? "Составьте расписание. Пустой такт означает ожидание."
        : "Прогноз: такт " + tick + ". Сроки указаны у каждой лодки.",
    );
  refreshControls();
  return r.status;
}
function updateList() {
  const sel = $<HTMLSelectElement>("levels");
  sel.replaceChildren(
    ...levels.map(
      (l, i) =>
        new Option(
          i + 1 + ". " + l.title + (state.entries[l.id].completed ? " ✓" : ""),
          l.id,
        ),
    ),
  );
  sel.value = level.id;
}
function render() {
  updateList();
  $("kicker").textContent =
    "Контракт " + level.id.slice(3) + " / серия «Первые воды»";
  $("title").textContent = level.title;
  $("brief").textContent = level.brief;
  $("advice").textContent = level.hint;
  const boats = $("boats");
  boats.replaceChildren();
  for (const b of level.boats) {
    const btn = document.createElement("button");
    btn.textContent = b.id + " · " + boatName(b.id);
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
    ".";
  const rows = $("rows");
  rows.replaceChildren();
  for (let t = 0; t < level.horizon; t++) {
    const label = document.createElement("label");
    label.className = "row";
    label.id = "row-" + t;
    const cap = document.createElement("b");
    cap.textContent = "Такт " + t;
    const sel = document.createElement("select");
    sel.id = "move-" + t;
    sel.setAttribute("aria-label", boatName(active) + ", такт " + t);
    sel.add(new Option("Постой / в пути", ""));
    for (const p of level.ports) sel.add(new Option("→ " + p.name, p.id));
    sel.value = plan()[active][t];
    sel.onchange = () => {
      resetPreview();
      plan()[active][t] = sel.value;
      if (
        persist({
          kind: "move",
          id: level.id,
          boat: active,
          tick: t,
          port: sel.value,
        })
      ) {
        // Reconcile other saved cells without rebuilding controls or losing focus.
        for (let i = 0; i < level.horizon; i++)
          $<HTMLSelectElement>("move-" + i).value = plan()[active][i];
      }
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
$("levels").onchange = () => {
  resetPreview();
  level = levels.find((l) => l.id === $<HTMLSelectElement>("levels").value)!;
  active = level.boats[0].id;
  state.selected = level.id;
  $("advice").hidden = true;
  persist({ kind: "select", id: level.id });
  render();
};
$("rewind").onclick = () => {
  resetPreview();
  draw();
};
$("step").onclick = () => {
  stop();
  started = true;
  tick = Math.min(tick + 1, level.horizon);
  draw();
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
$("hint").onclick = () => {
  $("advice").hidden = !$("advice").hidden;
};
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
