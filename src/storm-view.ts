import "./storm.css";
import type { mountSounding } from "./sounding-view.ts";
import { beacons } from "./beacons.ts";
import { chapter, levels, boatName } from "./levels.ts";
import { centerBoat, drawChart, settleChart } from "./chart.ts";
import { mountDepartures } from "./departures.ts";
import { boatMiniature } from "./chart-boats.ts";
import { simulate, type Plan, type Run } from "./core.ts";
import { commands, mountOrders, type Cell } from "./orders.ts";
import { mountRelays } from "./relay.ts";
import { fleetForecast } from "./fleet.ts";
import { guide, crossingLabel } from "./guide.ts";
import { debrief } from "./debrief.ts";
import { mountBand } from "./signal-band.ts";
import { mountTides } from "./tide-table.ts";
import { forecast } from "./planning.ts";
import { crossings } from "./records.ts";
import { passageSound } from "./position.ts";
import { storms, stormLevel } from "./storm.ts";
import { returns, returnLevel } from "./return-trip.ts";
import { stormLog } from "./storm-log.ts";
import type { Signal } from "./audio.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const watchNames = ["Бухта шквалов", "Каменные ворота", "Почтовый пролив", "Мыс трёх ветров"];
const homeNames = ["Письма домой", "Встречный прилив", "Из рук в руки", "Последний паром"];
const number = (i: number) => String(i + 1).padStart(2, "0");
type Edit = Cell & { before: string; after: string; next: number };

export function mountStorm(sound: Signal, store: Storage | undefined, pauseCampaign: () => void,
  openSounding: ReturnType<typeof mountSounding>["open"], home: () => number) {
  const room = $<HTMLDialogElement>("storm-room");
  const map = $("storm-map"), main = $("map");
  const picker = $<HTMLSelectElement>("storm-picker");
  const select = $<HTMLSelectElement>("storm-command");
  const grid = mountOrders($("storm-orders"), choose);
  const showRelays = mountRelays($("storm-relays"), target => {
    choose(target);
    sound.play("select");
  });
  const book = stormLog(store);
  const voyages = [
    { tasks: storms, charts: storms.map(stormLevel), names: watchNames, total: "watch-total", entry: "storm-open", last: -1 },
    { tasks: returns, charts: returns.map(returnLevel), names: homeNames, total: "return-total", entry: "return-open", last: -1 },
    { tasks: beacons, charts: beacons, names: ["Первый сигнал", "Эстафета огней", "Парные огни", "Узкие воды", "Тройной сигнал"], total: "beacon-total", entry: "beacon-open", last: -1 },
  ];
  const seek = $<HTMLInputElement>("storm-seek");
  const paintBand = mountBand(seek, $("beacon-band"));
  const record = $("storm-record");
  const fleet = $("storm-fleet");
  const narrow = window.matchMedia("(max-width: 840px), (max-width: 960px) and (max-height: 520px)");
  const shortcuts = document.createElement("div");
  const hint = $("storm-hint");
  // Keep one set of buttons and one draft across rotations. The picker
  // stays at the top; only the eight shortcuts move below the chart.
  function arrange() {
    const compact = narrow.matches;
    if (!compact && !shortcuts.isConnected) return;
    const active = room.querySelector<HTMLElement>(":focus");
    $(compact ? "watch-crews" : "desk-crews").append(fleet);
    if (compact) {
      picker.after($("storm-meter"));
      shortcuts.append($("storm-series"), $("storm-lights"));
      $("storm-body").append(shortcuts);
      $("storm-departures").before($("storm-guide"));
      if (!hint.hidden && !hint.hasAttribute("data-command")) $("storm-guide").after(hint);
    } else {
      $("storm-title").before($("storm-series"));
      $("storm-mix").before($("storm-meter"));
      picker.after($("storm-lights"));
      shortcuts.remove();
      $("storm-caption").before($("storm-guide"), hint);
    }
    active?.focus({ preventScroll: true });
  }
  narrow.addEventListener("change", arrange);
  arrange();
  let collection = voyages[0], charts = collection.charts;
  let homeward = false;
  const parked = document.createDocumentFragment();
  const mix = document.querySelector<HTMLElement>(".mast .mix")!;
  const marker = document.createComment("mixer");
  const past: Edit[] = [], future: Edit[] = [];
  let current = -1, tick = 0, speed = 1, timer = 0;
  let phase: "plan" | "running" | "paused" | "result" = "plan";
  let level = charts[0], draft: Plan, full: Run, cell: Cell;
  let log: ReturnType<typeof book.open>;
  // Present only while playing the first verified win on the shared chart.
  let heldDraft: { plan: Plan; cell: Cell } | undefined;
  let calls: ReturnType<typeof fleetForecast>;
  let flags: boolean[], options = new Map<string, number>();
  const port = (id: string) => level.ports.find(p => p.id === id)!.name;

  const showDepartures = mountDepartures($("storm-departures"), $("storm-run"), port, id => {
    if (phase === "plan" && options.has(id)) order(id, true);
  });

  function progress() {
    flags = collection.tasks.map(book.saved);
    $("storm-score").textContent = $(collection.total).textContent = flags.filter(Boolean).length + " / " + charts.length;
  }
  function route() {
    const series = collection.names;
    const groups = series.map(name => {
      const group = document.createElement("optgroup");
      group.label = name;
      return group;
    });
    charts.forEach((l, i) => groups[i >> 3].append(
      new Option(number(i) + " · " + l.title + (flags[i] ? " ✓" : ""), String(i)),
    ));
    picker.replaceChildren(...groups);
    picker.value = String(current);
    const start = current - current % 8;
    $("storm-series").textContent = "Серия " + (1 + (current >> 3)) + " / " + series.length + " · " + series[current >> 3];
    $("storm-lights").replaceChildren(...charts.slice(start, start + 8).map((l, offset) => {
      const i = start + offset;
      const b = document.createElement("button");
      b.title = number(i) + " · " + l.title + (flags[i] ? homeward ? " · ответ вручён" : " · огонь зажжён" : "");
      b.setAttribute("aria-label", b.title);
      b.toggleAttribute("data-lit", flags[i]);
      if (i === current) b.setAttribute("aria-current", "step");
      b.textContent = number(i);
      b.onclick = () => {
        if (i !== current) load(i);
        else room.scrollTop = 0;
        picker.focus({ preventScroll: true });
      };
      return b;
    }));
  }

  function controls() {
    const live = phase === "running";
    $("storm-sounding").toggleAttribute("disabled", !!heldDraft);
    $("storm-run").textContent = live ? "Пауза" : phase === "paused" ? "Дальше" : phase === "result" ? "Повтор" : "Пуск";
    $("storm-step").toggleAttribute("disabled", phase === "result");
    $("storm-undo").toggleAttribute("disabled", !!heldDraft || live || !past.length);
    $("storm-redo").toggleAttribute("disabled", !!heldDraft || live || !future.length);
    $("storm-tip").toggleAttribute("disabled", live || !!heldDraft);
    $("storm-save").textContent = log.local() ? "Изменения остаются только в этой вкладке." : "";
    select.disabled = phase !== "plan" || cell.tick >= level.horizon;
  }
  function pause() {
    if (!room.open) return;
    clearTimeout(timer);
    if (phase === "running") {
      phase = "paused";
      controls();
    }
    sound.stopVoyage();
    settleChart(map);
  }
  function close() {
    if (!room.open) return;
    pause();
    leaveRecord();
    map.replaceChildren();
    main.append(parked);
    marker.replaceWith(mix);
    room.close();
    sound.scene(home());
    $(collection.entry).focus({ preventScroll: true });
  }
  function message(text: string, kind = "") {
    $("storm-result").className = kind;
    $("storm-result").textContent = text;
    $("storm-next").hidden = kind !== "win";
    $("storm-fix").hidden = kind !== "bad";
  }
  function hideHint() {
    hint.hidden = true;
    $("storm-tip").setAttribute("aria-expanded", "false");
  }
  function paint(advance = false) {
    const edit = phase === "plan";
    const preview = edit ? forecast(level, draft, cell.tick, cell.boat, full) : undefined;
    const f = preview?.frame ?? full.frames[tick];
    const task = collection.tasks[current];
    options = preview?.options ?? new Map();
    showDepartures(options, boatName(cell.boat));
    const blocked = phase === "result" ? full.problem : preview?.problem;
    drawChart(map, level, f, blocked, cell.boat, advance ? 320 / speed : heldDraft ? 0 : 160,
      [...options.keys()], edit ? draft : undefined, full,
      "lane" in task ? { original: levels[task.index], lane: task.lane } : undefined, homeward);
    paintBand(level, full, f.tick);
    const at = edit ? cell : { boat: cell.boat, tick: f.tick };
    showRelays(level, draft, full, f, edit);
    tides.paint(level, draft, full, cell.boat, at.tick, edit);
    grid.paint(level, draft, full, at, undefined, true);
    $("storm-time").textContent = "Такт " + f.tick + " из " + level.horizon;
    $("storm-phase").textContent = "Фаза " + f.tick % level.period + " · цикл " + level.period;
    $("storm-caption").textContent = boatName(cell.boat) + " · такт " + Math.min(at.tick, level.horizon - 1);
    select.value = draft[cell.boat][Math.min(at.tick, level.horizon - 1)];
    for (const [i, b] of level.boats.entries()) {
      const btn = fleet.children[i];
      btn.setAttribute("aria-pressed", String(b.id === cell.boat));
      btn.toggleAttribute("data-delivered", f.hulls[i].arrived !== null);
    }
    const hull = f.hulls.find(h => h.id === cell.boat)!;
    $("storm-wait").toggleAttribute("disabled", !edit || !!blocked || !hull.port ||
      hull.arrived !== null || f.tick >= level.horizon);
    if (edit) {
      const ship = level.boats.find(b => b.id === cell.boat)!;
      const end = full.status === "won" && f.tick === full.frames.at(-1)!.tick;
      message(end ? (homeward ? "План готов. Нажмите «Пуск», чтобы вручить ответ." :
          "План готов. Нажмите «Пуск», чтобы зажечь огонь.") :
        blocked?.code === "early" ? "Ранний подход. Проверьте выход на такте " + blocked.tick + "." :
        blocked ? "Проверьте приказы с такта " + f.tick + ". Можно запустить рейс для разбора." :
        hull.arrived !== null ? "Письмо у цели. Выберите следующую лодку." :
        !hull.port ? "В пути до порта «" + port(hull.dest) + "» · такт " + hull.eta + "." :
        options.size ? boatName(cell.boat) + " в порту «" + port(hull.port) + "». Выберите порт назначения." :
        ship.from && !hull.eta && f.hulls.find(h => h.id === ship.from)!.arrived === null
          ? "Дождитесь письма от лодки «" + boatName(ship.from) + "»." :
        ship.from && !hull.eta && f.hulls.find(h => h.id === ship.from)!.arrived === f.tick
          ? "Выдача письма с такта " + (f.tick + 1) + "." :
        level.exact ? "Цель доступна только по сигналу. Проверьте время выхода или подождите." :
        "Сейчас нет выхода. Проверьте прилив, срок и другие лодки.");
    } else if (heldDraft) {
      const label = phase === "result" ? "Конец записи" : "Первая победа";
      record.querySelector("strong")!.textContent = label;
      message("");
    } else if (phase !== "result") {
      message("Доставлено " + f.hulls.filter(h => h.arrived !== null).length + " из " + f.hulls.length);
    }
    controls();
  }

  function choose(next: Cell) {
    pause();
    if (heldDraft) {
      tick = Math.min(next.tick, full.frames.length - 1);
      phase = tick === full.frames.length - 1 ? "result" : "paused";
    } else phase = "plan";
    cell = next;
    hideHint();
    paint();
  }
  function recalculate(plan: Plan) {
    draft = plan;
    full = simulate(level, draft);
    calls = fleetForecast(level, draft, full);
  }
  function update(edit: Edit, undo = false) {
    const { boat, tick, next } = edit;
    const row = [...draft[boat]];
    const dest = undo ? edit.before : edit.after;
    if (row[tick] !== dest) {
      row[tick] = dest;
      recalculate({ ...draft, [boat]: row });
      log.save(draft);
    }
    choose({ boat, tick: undo ? tick : next });
  }
  function order(after: string, chart = false, guided = false) {
    if (phase !== "plan" || cell.tick >= level.horizon) return;
    const before = draft[cell.boat][cell.tick];
    if (before === after && !chart) return;
    const next = chart ? options.get(after) ?? cell.tick + 1 : cell.tick;
    const entry = { ...cell, before, after, next };
    past.push(entry);
    if (past.length > 64) past.shift();
    future.length = 0;
    update(entry);
    const target = level.ports.find(p => p.id === (after || before));
    sound.play(guided ? "passage" : after ? "plot" : before ? "erase" : "wait", target ? { x: target.xy[0], boat: cell.boat } : undefined);
  }
  function undo(redo: boolean) {
    if (heldDraft || phase === "running") return;
    const entry = (redo ? future : past).pop();
    if (!entry) return;
    (redo ? past : future).push(entry);
    update(entry, !redo);
    sound.play(redo ? "redo" : "rewind");
  }

  function zoom(on: boolean) {
    $("storm-zoom").setAttribute("aria-pressed", String(on));
    map.classList.toggle("wide", on);
    if (on) {
      centerBoat(map);
      map.tabIndex = 0;
    } else {
      if (map.hasAttribute("tabindex")) map.scrollLeft = 0;
      map.removeAttribute("tabindex");
    }
  }
  const panel = $<HTMLDetailsElement>("storm-tides");
  const tides = mountTides(panel, map, sound, at => {
    choose({boat: cell.boat, tick: at});
    panel.open = false;
    select.focus();
  });
  function leaveRecord() {
    if (!heldDraft) return;
    heldDraft = undefined;
    room.removeAttribute("data-record");
    record.setAttribute("aria-pressed", "false");
    record.querySelector("b")!.textContent = "Смотреть";
    record.querySelector("strong")!.textContent = "Первая победа";
    seek.setAttribute("aria-label", "Такт прогноза");
  }

  function showRecord() {
    const proof = book.replay(collection.tasks[current]);
    record.hidden = !proof;
    if (!proof) return;
    const finish = simulate(level, proof).frames.at(-1)!.tick;
    record.querySelector("small")!.textContent = "Такт " + finish + " · " + crossingLabel(crossings(proof, finish));
    record.onclick = () => {
      pause();
      panel.open = false;
      if (heldDraft) {
        const held = heldDraft;
        leaveRecord();
        recalculate(held.plan);
        choose(held.cell);
      } else {
        // Use the same chart, controls and sound clock. The draft and undo
        // stacks stay untouched until the visitor returns to planning.
        heldDraft = { plan: draft, cell };
        room.setAttribute("data-record", "");
        record.setAttribute("aria-pressed", "true");
        record.querySelector("b")!.textContent = "К плану";
        seek.setAttribute("aria-label", "Такт первой победы");
        recalculate(proof);
        phase = "result";
        $("storm-run").click();
      }
      map.scrollIntoView({ block: "nearest", behavior: "instant" });
    };
  }

  seek.oninput = () => {
    const at = Math.min(seek.valueAsNumber, full.frames.length - 1);
    choose({ boat: cell.boat, tick: at });
    sound.play("scrub", passageSound(level, full.frames, at));
  };

  function load(i: number, open = false) {
    pause();
    leaveRecord();
    current = collection.last = i;
    route();
    zoom(false);
    level = charts[i];
    panel.open = false;
    const task = collection.tasks[i];
    if ("lane" in task) {
      const pass = levels[task.index].lanes[task.lane];
      $("storm-pass").textContent = "Закрыт пролив " + port(pass.a) + " — " + port(pass.b);
    } else if ("shift" in task) {
      $("storm-pass").textContent = "Обратно из рейса № " + (task.index + 1);
    } else {
      $("storm-pass").textContent = "Доставка точно по сигналу";
      sound.scene((Number(chapter(level.id).number) - 1) % 8);
    }
    $("storm-cause").textContent = "cause" in task ? task.cause : task.brief;
    fleet.replaceChildren(...level.boats.map(b => {
      const btn = document.createElement("button");
      btn.innerHTML = boatMiniature(b.id);
      const name = document.createElement("b");
      const itinerary = document.createElement("span");
      name.textContent = b.id + " · " + boatName(b.id);
      itinerary.textContent = port(b.start) + " → " + port(b.goal) + (level.exact ? " · ровно в " : " · до ") + b.due +
        (b.from ? " · от " + b.from : "");
      const goal = document.createElement("small");
      goal.textContent = b.id + " · " + port(b.goal);
      const due = document.createElement("strong");
      due.textContent = (level.exact ? "ровно в " : "до ") + b.due + (b.from ? " · от " + b.from : "");
      goal.append(due);
      btn.title = itinerary.textContent;
      btn.setAttribute("aria-label", name.textContent + " · " + itinerary.textContent);
      btn.append(name, itinerary, goal);
      btn.onclick = () => {
        const target = calls.find(c => c.id === b.id)!;
        choose({ boat: b.id, tick: heldDraft ? tick : target.tick });
        sound.play("select");
      };
      return btn;
    }));
    log = book.open(task);
    showRecord();
    recalculate(log.plan);
    past.length = future.length = 0;
    commands(level, select);
    const first = level.boats.find(b => !b.from && calls.find(c => c.id === b.id)?.arrival === null);
    choose({ boat: (first ?? level.boats[0]).id, tick: 0 });
    sound.play(level.exact ? (open ? "beacon" : "window") : homeward ? (open ? "doorstep" : "postbag") : (open ? "watch" : "patrol"));
    room.scrollTop = document.querySelector(".storm-plan")!.scrollTop = 0;
  }
  function start() {
    sound.stopVoyage();
    tick = 0;
    hideHint();
    $<HTMLDetailsElement>("storm-tides").open = false;
    phase = "paused";
    paint();
    sound.play("start");
  }
  function advance() {
    if (!room.open) return;
    if (document.hidden || document.body.inert || document.querySelector("main")?.inert) return pause();
    tick = Math.min(tick + 1, full.frames.length - 1);
    if (tick === full.frames.length - 1) phase = "result";
    paint(true);
    const point = passageSound(level, full.frames, tick, 320 / speed);
    if (phase !== "result") {
      const handoff = level.boats.some(b => b.from && draft[b.id].findIndex(Boolean) === tick - 1);
      const delivered = full.frames[tick].hulls.some(h => h.arrived === tick);
      sound.play(handoff ? "exchange" : delivered ? (level.exact ? "beacon" : "delivery") : "step", point);
      if (phase === "running") timer = window.setTimeout(advance, 430 / speed);
      return;
    }
    if (heldDraft) {
      // A replay must not write storage, change the tally, or advance to
      // another voyage. Stay on the exact last frame until explicitly closed.
      sound.play("win", point);
      return;
    }
    if (full.status === "won") {
      const fresh = !flags[current];
      book.award(collection.tasks[current], draft);
      if (fresh) showRecord();
      progress();
      route();
      const all = flags.every(Boolean);
      const reward = all && level.exact ? "Все маяки зажжены!" : all ? (homeward ? "Все 32 письма вернулись домой!" : "Горят все 32 огня!")
        : !fresh ? "Письма доставлены!" : homeward ? "Ответ вручён!" : "Маяк зажжён!";
      message(reward + " Такт " + tick + " · " + crossingLabel(crossings(draft, tick)) + ".", "win");
      $("storm-next").textContent = all ? "В кампанию" : "Дальше";
      sound.play(!fresh ? "win" : homeward ? (all ? "homecoming" : "welcome")
        : all ? "allClear" : "beacon", point);
    } else {
      const issue = debrief(level, draft, full).issue!;
      message(issue.title + ". " + issue.reason, "bad");
      $("storm-fix").onclick = () => {
        choose({ boat: issue.boat, tick: issue.tick });
        showHint(issue.advice, true);
        select.focus();
        sound.play("hint");
      };
      const code = full.problem?.code;
      sound.play(code === "collision" ? "collision" : code === "phase" ? "tide" : "error", point);
    }
    controls();
    const target = $(full.status === "won" ? "storm-next" : "storm-fix");
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  $("storm-sounding").onclick = () => {
    pause();
    const task = collection.tasks[current];
    openSounding({
      map, level, homeward, storm: "lane" in task ? {original: levels[task.index], lane: task.lane} : undefined,
      state: () => ({
        plan: draft, full, cell: phase === "plan" ? cell : {boat: cell.boat, tick}, canUndo: !!past.length,
      }),
      commit(change) {
        choose({ boat: change.boat, tick: change.tick });
        order(change.destination, true, true);
        return true;
      },
      undo: () => undo(false),
      launch: () => { choose({boat: cell.boat, tick: 0}); $("storm-run").click(); },
    });
  };
  $("storm-run").onclick = () => {
    if (phase === "running") {
      pause();
      sound.play("pause");
      return;
    }
    if (phase !== "paused") start();
    phase = "running";
    controls();
    timer = window.setTimeout(advance, 430 / speed);
  };
  $("storm-step").onclick = () => {
    pause();
    if (phase === "plan") start();
    advance();
  };
  $("storm-speed").onclick = () => {
    speed = speed === 1 ? 2 : 1;
    $("storm-speed").textContent = speed + "×";
    sound.play("speed");
  };
  $("storm-back").onclick = () => {
    choose({ boat: cell.boat, tick: 0 });
    sound.play("rewind");
  };
  $("storm-next").onclick = () => {
    if (flags.every(Boolean)) return close();
    let i = current;
    do i = (i + 1) % charts.length; while (flags[i]);
    load(i);
    picker.focus({ preventScroll: true });
  };
  function showHint(text: string, atCommand: boolean) {
    $("storm-tip").setAttribute("aria-expanded", "true");
    hint.toggleAttribute("data-command", atCommand);
    if (narrow.matches && !atCommand) $("storm-guide").after(hint);
    else $("storm-caption").before(hint);
    hint.hidden = false;
    $("storm-help").hidden = false;
    $("storm-advice").textContent = text;
  }
  $("storm-tip").onclick = () => {
    if (!hint.hidden) return hideHint();
    showHint(collection.tasks[current].hint, false);
    if (narrow.matches) hint.scrollIntoView({ block: "nearest", behavior: "instant" });
    sound.play("hint");
  };
  $("storm-help").onclick = () => {
    const clue = guide(level, draft, cell.boat);
    if (clue.target) choose(clue.target);
    showHint(clue.action, !!clue.target);
    $("storm-help").hidden = true;
    (clue.target ? select : $("storm-run")).focus();
    sound.play("paper");
  };
  select.onchange = () => order(select.value);
  picker.onchange = () => load(Number(picker.value));
  map.onclick = e => {
    const id = e.target instanceof Element && e.target.closest("[data-open][data-port]")?.getAttribute("data-port");
    if (id && options.has(id)) order(id, true);
    else if (phase === "plan" && e.target instanceof Element) tides.inspect(e.target, e);
  };
  $("storm-wait").onclick = () => order("", true);
  $("storm-undo").onclick = () => undo(false);
  $("storm-redo").onclick = () => undo(true);
  $("storm-zoom").onclick = () => zoom(!map.classList.contains("wide"));
  window.matchMedia("(max-width: 720px)").addEventListener("change", () => zoom(false));
  $("storm-close").onclick = close;
  room.oncancel = e => { e.preventDefault(); close(); };
  room.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("mixer").hidden) e.preventDefault();
  }, true);
  function enter(next: typeof collection) {
    if (room.open || document.querySelector("main")?.inert) return;
    pauseCampaign();
    collection = next;
    charts = next.charts;
    homeward = next.tasks === returns;
    const exact = next.tasks === beacons;
    room.toggleAttribute("data-beacons", exact);
    room.toggleAttribute("data-homeward", homeward);
    $("storm-title").textContent = exact ? "Огни маяков" : homeward ? "Обратная почта" : "Штормовая вахта";
    $("storm-meter").setAttribute("aria-label", homeward ? "Вручено ответов" : "Зажжено огней");
    $("storm-unit").textContent = homeward ? "ответов" : "огней";
    $("storm-close").setAttribute("aria-label", exact ? "Закрыть огни маяков" : homeward ? "Закрыть обратную почту" : "Закрыть вахту");
    picker.setAttribute("aria-label", exact ? "Выбрать маяк" : homeward ? "Выбрать обратный рейс" : "Выбрать штормовой рейс");
    while (main.firstChild) parked.append(main.firstChild);
    mix.before(marker);
    $("storm-mix").append(mix);
    progress();
    room.showModal();
    if (!exact) sound.scene(homeward ? 9 : 8);
    load(next.last < 0 ? Math.max(0, flags.indexOf(false)) : next.last, true);
    picker.focus({ preventScroll: true });
  }
  for (const item of voyages) {
    $(item.entry).onclick = () => enter(item);
    $(item.total).textContent = item.tasks.filter(book.saved).length + " / " + item.tasks.length;
  }
  return { close, pause };
}
