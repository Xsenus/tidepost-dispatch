import "./bridge.css";
import type { Level, Plan, Run } from "./core.ts";
import type { Signal } from "./audio.ts";
import { passageSound } from "./position.ts";
import { boatName } from "./levels.ts";
import { boatMiniature } from "./chart-boats.ts";
import { drawChart } from "./chart.ts";
import { debrief, type Debrief } from "./debrief.ts";

const get = (id: string) => document.getElementById(id)!;
const select = (selector: string) => document.querySelector<HTMLElement>(selector)!;

interface Voyage {
  level: Level;
  plan: Plan;
  full: Run;
  active: string;
  status: Run["status"];
  playing: boolean;
  started: boolean;
  at: number;
}

export function mountBridge(sound: Signal, view: () => Voyage, pause: () => void,
  edit: (boat: string, tick: number) => void, pick: (boat: string) => void, winTarget: () => HTMLElement) {
  const room = get("bridge") as HTMLDialogElement;
  const map = get("map");
  const seek = get("review-seek") as HTMLInputElement;
  let report: Debrief | undefined;
  let fromPlanner = false;
  let opener = get("bridge-toggle");
  const phone = window.matchMedia("(max-width: 960px)");
  let current: Level | undefined;

  // Only one chart, mixer and pilot can be active. Keep their nodes, handlers,
  // zoom and scroll positions when moving between the document and top layer.
  const markers = new Map<Node, Comment>();
  function move(node: HTMLElement, target: string) {
    const marker = document.createComment(node.id);
    node.before(marker);
    markers.set(node, marker);
    get(target).append(node);
  }

  // On phones, time controls share the chart header. Leave Launch beside
  // Wait / Undo / Redo, making room for the destination buttons below them.
  function dock(compact: boolean) {
    const play = get("bridge-play");
    const launch = get("map-run");
    const focused = document.activeElement;
    const tickets = get("bridge-relays");
    const restore = focused === launch || play.contains(focused) || tickets.contains(focused);
    if (compact) {
      select(".course-buttons").prepend(launch);
      select(".charthead").append(play);
      get("bridge-departures").after(tickets);
    } else {
      get("bridge-fleet").after(tickets);
      get("bridge-result").before(play);
      play.append(launch);
    }
    if (restore && focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
  phone.addEventListener("change", () => { if (room.open) dock(phone.matches); });

  function refresh() {
    if (!room.open || report) return;
    const { level, status, playing, active, started, full, at } = view();
    const terminal = status !== "planned";
    const fleet = get("bridge-fleet");
    if (current !== level) {
      current = level;
      get("bridge-number").textContent = "Мостик  /  " + level.id.slice(3);
      get("bridge-title").textContent = level.title;
      get("bridge-brief").textContent = level.brief;
      room.scrollTop = get("helm").scrollTop = 0;
      fleet.replaceChildren(...level.boats.map(b => {
        const btn = document.createElement("button");
        btn.innerHTML = boatMiniature(b.id);
        const name = document.createElement("b");
        const eta = document.createElement("small");
        name.textContent = b.id + " · " + boatName(b.id);
        eta.dataset.goal = level.ports.find(p => p.id === b.goal)!.name;
        btn.append(name, eta);
        btn.onclick = () => pick(b.id);
        return btn;
      }));
    }
    for (const [i, b] of level.boats.entries()) {
      const button = fleet.children[i];
      button.setAttribute("aria-pressed", String(b.id === active));
      button.toggleAttribute("disabled", playing);
      const eta = button.querySelector("small")!;
      const arrived = full.frames[Math.min(at, full.frames.length - 1)].hulls[i].arrived;
      const detail = arrived === null ? "→ " + eta.dataset.goal + " · до " + b.due
        : "✓ " + eta.dataset.goal + " · " + arrived;
      if (eta.textContent !== detail) eta.textContent = detail;
    }
    get("bridge-speed").textContent = get("speed").textContent;
    get("bridge-step").toggleAttribute("disabled", terminal);
    get("bridge-result").hidden = !terminal;
    get("bridge-pilot").hidden = started;
    get("bridge-play").hidden = terminal;
    get("bridge-plot").hidden = terminal;
    get("bridge-alert").textContent = get("save-state").textContent === "Прогресс на этом устройстве"
      ? "" : get("save-state").textContent;
    if (terminal) {
      const won = status === "won";
      const target = won ? winTarget() : get("review-error");
      get("bridge-score").textContent = won ? "Все письма доставлены! " + (get("result").querySelector(".challenge")?.textContent ?? "")
        : get("result").textContent;
      get("bridge-continue").textContent = target === get("result") ? "К итогу" : target.textContent;
    }
  }

  function open(planner: boolean, source = planner ? "review" : "bridge-toggle") {
    if (room.open) return;
    pause();
    fromPlanner = planner;
    opener = get(source);
    move(select(".mix"), "bridge-mix");
    for (const selector of [".charthead", "#map", ".chartfoot"]) move(select(selector), "bridge-water");
    move(get("zoom"), "bridge-zoom");
    move(get("timeline"), "bridge-seek");
    move(get("relays"), "bridge-relays");
    move(select(".course"), "bridge-plot");
    move(get("map-run"), "bridge-play");
    move(get("departures"), "bridge-departures");
    move(get("pilot"), "bridge-pilot");
    move(get("passages"), "bridge-passages");
    if (phone.matches) dock(true);
    room.showModal();
    room.scrollTop = 0;
    refresh();
    get("bridge-close").focus({ preventScroll: true });
    if (!planner) sound.play("bridge");
  }

  function close(restore = true) {
    if (!room.open) return;
    pause();
    if (report) endReview();
    room.close();
    if (get("bridge-play").parentElement !== get("bridge-orders")) dock(false);
    for (const [node, marker] of markers) marker.replaceWith(node);
    markers.clear();
    current = undefined;
    if (restore) (opener.getClientRects().length ? opener : get("bridge-toggle")).focus();
  }

  function show(at: number, silent = false) {
    if (!report) return;
    const { level, full, active } = view();
    const frame = report.frames[at];
    if (!frame) return;
    seek.value = String(at);
    seek.setAttribute("aria-valuetext", "Такт " + at + " из " + seek.max);
    get("review-time").textContent = at + " / " + seek.max;
    get("review-prev").toggleAttribute("disabled", at === 0);
    get("review-next").toggleAttribute("disabled", at === report.frames.length - 1);
    get("clock").textContent = "Такт " + at + " · фаза " + frame.phase;
    for (const [i, dot] of Array.from(get("tides").children).entries())
      dot.classList.toggle("high", i === frame.phase);
    const block = at === full.problem?.tick ? full.problem : undefined;
    drawChart(map, level, full.frames[at], block, active, silent ? 0 : 190);
    get("review-events").replaceChildren(...frame.events.map(({boat, kind, text}) => {
      const row = document.createElement("div");
      row.dataset.event = kind;
      row.innerHTML = boatMiniature(boat);
      const title = document.createElement("b");
      title.textContent = boat + " · " + boatName(boat);
      row.append(title, text);
      return row;
    }));
    if (!silent) sound.play("scrub", passageSound(level, full.frames, at));
  }

  function mode(review: boolean) {
    get("bridge-orders").hidden = get("bridge-seek").hidden = review;
    get("review-bar").hidden = get("review-report").hidden = !review;
    get("helm").scrollTop = 0;
    room.scrollTop = 0;
  }
  function beginReview() {
    const { level, plan, full, status } = view();
    if (status === "planned" || report) return;
    if (!room.open) open(true);
    (get("passages") as HTMLDetailsElement).open = false;
    pause();
    // Stay outside the game loop. Inspection must never write scores or
    // award a second collectible, even when seeking straight to the finish.
    report = debrief(level, plan, full);
    mode(true);
    get("review-summary").textContent = report.summary;
    const issue = report.issue;
    get("review-problem").hidden = !issue;
    if (issue) {
      get("review-title").textContent = issue.title;
      get("review-reason").textContent = issue.reason;
      get("review-advice").textContent = issue.advice;
      (get("review-clue") as HTMLDetailsElement).open = false;
      get("review-edit").textContent = "К приказу · " + boatName(issue.boat) + " · такт " + issue.tick;
    }
    seek.max = String(report.frames.length - 1);
    show(report.frames.length - 1, true);
    seek.focus({ preventScroll: true });
    sound.play("review");
  }
  function endReview() {
    show(Number(seek.max), true);
    report = undefined;
    mode(false);
  }
  function back() {
    if (fromPlanner) close();
    else {
      endReview();
      get("bridge-review").focus();
    }
  }
  for (const id of ["bridge-toggle", "phone-play", "plan-bridge", "voyage-play"])
    get(id).onclick = () => open(false, id);
  get("bridge-close").onclick = () => close();
  get("bridge-restart").onclick = () => { get("rewind").click(); get("map-run").focus(); };
  get("bridge-plan").onclick = () => {
    close(false);
    get("planner").focus();
  };
  get("bridge-continue").onclick = () => {
    const target = view().status === "won" ? winTarget() : get("review-error");
    if (target.id !== "next-contract") close(false);
    if (target.id === "result") target.focus();
    else target.click();
  };
  for (const [button, target] of [["bridge-back", "rewind"], ["bridge-step", "step"], ["bridge-speed", "speed"]]) {
    get(button).onclick = () => get(target).click();
  }
  get("review").onclick = get("bridge-review").onclick = beginReview;
  get("review-prev").onclick = () => show(seek.valueAsNumber - 1);
  get("review-next").onclick = () => show(seek.valueAsNumber + 1);
  seek.oninput = () => show(seek.valueAsNumber);
  get("review-edit").onclick = () => {
    const issue = report?.issue;
    if (!issue) return;
    close(false);
    edit(issue.boat, issue.tick);
  };
  get("review-return").onclick = back;
  room.oncancel = event => {
    event.preventDefault();
    if (report) back();
    else close();
  };
  room.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (get("bridge-mix").contains(event.target as Node) && !get("mixer").hidden)
      event.preventDefault();
  }, true);
  return { refresh, close, active: () => room.open };
}
