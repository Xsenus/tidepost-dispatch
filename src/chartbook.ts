import "./chartbook.css";
import { levels, chapter, study } from "./levels.ts";
import { simulate, type Level, type Run } from "./core.ts";
import type { Records, Category } from "./records.ts";
import type { Signal } from "./audio.ts";
import { passageSound } from "./position.ts";
import { coasts } from "./postage.ts";
import { ocean, scenery } from "./chart-art.ts";
import { layout } from "./chart-layout.ts";
import { drawChart, settleChart } from "./chart.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pageSize = 8;
const chapters = levels.length / pageSize;
const landmarks = ["Почта", "Луга", "Якорь", "Амбар", "Крепость", "Яр", "Мост", "Маяк"];

// Eight ordered stops, never eight more playable ports. Give every symbol
// in the overview its own name so the mounted game keeps its paint servers.
function islands(n: number) {
  const template = levels[n * pageSize];
  const ports = landmarks.map((name, i) => {
    const j = i < 4 ? i : 7 - i;
    const y = (i < 4 ? 31 : 70) + [0, 5, -4, 1][(i + n) % 4];
    return { id: String(i), name, xy: [13 + j * 24 + (i < 4 ? -1 : 1), y] as [number, number] };
  });
  const diagram = { ...template, ports, lanes: [] };
  const map = layout(diagram);
  const { shoals, ports: towns } = scenery(diagram, map, n + 1);
  const centers = ports.map(p => map.point(p.id));
  const route = centers.map((point, i) => i === 0 ? "M" + point :
    i === 4 ? "Q502 132 " + point : "Q" + (point[0] + centers[i-1][0]) / 2 + " " +
      (point[1] + (i % 2 ? 31 : -29)) + " " + point).join(" ");
  const ink = `<svg viewBox="0 0 500 265">
    ${ocean(n + 1, false, map)}${shoals}
    <path d="${route}" stroke="#0c314b" opacity=".7" stroke-width="6" fill="none"/>
    <path d="${route}" stroke="#ffe5a2" stroke-width="2.5" stroke-dasharray="3 6"
      stroke-linecap="round" fill="none"/>${towns}</svg>`;
  return { centers, ink: ink.replace(/(id="|href="#|url\(#)/g, "$1book-").replaceAll("data-port=", "data-stop=") };
}

function unfinished(from: number, done: (id: string) => boolean) {
  for (let step = 1; step <= levels.length; step++) {
    const index = (from + step) % levels.length;
    if (!done(levels[index].id)) return index;
  }
  return -1;
}

type Game = {
  current(): Level; done(id: string): boolean; draft(id: string): boolean;
  personal(level: Level): Records; medals(level: Level): Category[];
  sound: Signal; pause(): void; launch(index: number): void;
};

export function mountChartbook(game: Game) {
  const room = $<HTMLDialogElement>("chartbook");
  const pick = $<HTMLSelectElement>("book-chapter");
  const chart = $("book-map"), main = $("map");
  const seek = $<HTMLInputElement>("book-seek");
  const nodes = $("book-islands"), list = $("book-index");
  const parked = document.createDocumentFragment();
  let page = -1, index = 0, timer = 0, at = 0;
  let run: Run | undefined;
  let last: HTMLElement | undefined;
  const count = (n: number) => levels.slice(n * pageSize, (n + 1) * pageSize).filter(l => game.done(l.id)).length;
  function pause() {
    if (!run) return;
    clearTimeout(timer);
    timer = 0;
    game.sound.stopVoyage();
    settleChart(chart);
    $("book-play").textContent = at === run.frames.length - 1 ? "Заново" : "Пуск";
  }
  function end() {
    if (!run) return;
    pause();
    run = undefined;
    chart.replaceChildren();
    main.append(parked);
    $("book-chart").hidden = false;
    $("book-replay").hidden = true;
    $("book-coast").textContent = coasts[page % 8];
    $("book-finished").textContent = count(page) + " из 8";
  }
  function close() {
    if (!room.open) return;
    end();
    room.close();
    $("book-land").replaceChildren();
    page = -1;
  }
  function frame(tick: number, moving = false) {
    if (!run) return;
    const level = levels[index], frame = run.frames[tick];
    seek.value = String(at = tick);
    drawChart(chart, level, frame, undefined, undefined, moving ? 320 : 0, [], undefined, run);
    $("book-time").textContent = tick + " / " + seek.max;
    const done = tick === run.frames.length - 1;
    if (moving) {
      const point = passageSound(level, run.frames, tick, 320);
      const delivered = frame.hulls.some(h => h.arrived === tick);
      game.sound.play(point?.motion?.pickup ? "exchange" : delivered ? "delivery" : "step", point);
    }
    if (done) timer = 0;
    $("book-play").textContent = done ? "Заново" : timer ? "Пауза" : "Пуск";
  }
  function advance() {
    if (!run || !room.open || document.hidden || document.body.inert || room.closest("[inert]")) return pause();
    frame(at + 1, true);
    if (timer) timer = window.setTimeout(advance, 540);
  }
  function replay(metric: Category, button: HTMLElement) {
    const l = levels[index], record = game.personal(l)[metric];
    if (!record) return;
    const saved = simulate(l, record.plan);
    if (saved.status !== "won") return;
    end();
    while (main.firstChild) parked.append(main.firstChild);
    last = button;
    $("book-chart").hidden = true;
    $("book-replay").hidden = false;
    $("book-coast").textContent = metric === "fastest" ? "Личное время" : "Личный маршрут";
    $("book-finished").textContent = "№ " + (index + 1);
    run = saved;
    seek.max = String(saved.frames.length - 1);
    frame(0);
    $("book-play").focus({preventScroll: true});
    $("book-replay").scrollIntoView({block: "nearest", behavior: "instant"});
    $("book-play").click();
  }

  function select(i: number, scroll = false) {
    end();
    index = i;
    const n = Math.floor(i / pageSize);
    if (n !== page) {
      page = n;
      pick.value = String(page);
      $("book-prev").toggleAttribute("disabled", !page);
      $("book-next").toggleAttribute("disabled", page === chapters - 1);
      $("book-coast").textContent = coasts[n % 8];
      $("book-finished").textContent = count(n) + " из 8";
      const { ink, centers } = islands(n);
      $("book-land").innerHTML = ink;
      nodes.replaceChildren();
      list.replaceChildren();
      for (const [j,[x,y]] of centers.entries()) {
        const id = n * pageSize + j;
        const l = levels[id];
        const done = game.done(l.id);
        const label = done ? "Доставлено" : game.draft(l.id) ? "Черновик" : "Без штампа";
        const number = String(id + 1);
        const node = document.createElement("button");
        node.textContent = number;
        node.title = number + ". " + l.title + " · " + label;
        node.setAttribute("aria-label", node.title);
        node.style.left = x/5 + "%";
        node.style.top = (y+19)/2.65 + "%";
        const row = document.createElement("button");
        const num = document.createElement("b"), title = document.createElement("span");
        const note = document.createElement("small");
        num.textContent = number;
        title.textContent = l.title;
        note.textContent = label + " · " + (l.boats.length === 1 ? "1 лодка" : l.boats.length + " лодки") +
          (done ? " · " + game.medals(l).length + " из 2 наград" : "");
        title.append(note);
        row.append(num, title);
        for (const b of [node, row]) {
          b.toggleAttribute("data-stamp", done);
          b.onclick = () => { select(id, true); game.sound.play("select"); };
        }
        nodes.append(node);
        list.append(row);
      }
    }
    for (const group of [nodes,list]) Array.from(group.children).forEach((b,j) =>
      b.setAttribute("aria-pressed", String(j === i % pageSize)));
    const l = levels[i], target = game.done(l.id) ? game.personal(l) : {};
    $("book-status").textContent = "Контракт " + l.id.slice(3) + " · сложность " + study.get(l.id)!.tier + " из 5";
    $("book-title").textContent = l.title;
    $("book-note").textContent = l.brief;
    $("book-start").textContent = game.current() === l ? "Вернуться в рейс" :
      game.draft(l.id) ? "Продолжить рейс" : "Открыть рейс";
    $("book-fast").hidden = !target.fastest;
    $("book-short").hidden = !target.fewest ||
      (target.fastest?.fastest === target.fewest.fastest && target.fastest?.fewest === target.fewest.fewest);
    if (scroll) $("book-panel").scrollIntoView({block: "nearest", behavior: "instant"});
  }

  $("book-play").onclick = () => {
    if (!run) return;
    if (timer) return pause();
    if (at === run.frames.length - 1) frame(0);
    timer = window.setTimeout(advance, 540);
    $("book-play").textContent = "Пауза";
  };
  seek.oninput = () => { pause(); frame(+seek.value); };
  $("book-end").onclick = () => { end(); last?.focus({preventScroll: true}); };
  $("book-fast").onclick = () => replay("fastest", $("book-fast"));
  $("book-short").onclick = () => replay("fewest", $("book-short"));
  $("book-start").onclick = () => {
    close();
    if (game.current() !== levels[index]) game.launch(index);
    else $("title").focus();
  };
  function turn(n: number) {
    select(n * pageSize);
    game.sound.play("paper");
    room.scrollTop = 0;
  }
  $("book-prev").onclick = () => turn(page - 1);
  $("book-next").onclick = () => turn(page + 1);
  pick.onchange = () => turn(+pick.value);
  $("book-continue").onclick = () => {
    const next = unfinished(index, game.done);
    if (next >= 0) select(next, true);
  };
  $("chartbook-close").onclick = close;
  room.oncancel = e => { e.preventDefault(); close(); };
  $("chartbook-open").onclick = () => {
    if (room.open || room.closest("[inert]")) return;
    game.pause();
    const counts = Array.from({length: chapters}, (_, n) => count(n));
    pick.replaceChildren(...counts.map((v,n) => {
      const c = chapter(levels[n*pageSize].id);
      return new Option(c.number + " · " + c.name + " · " + v + "/8", String(n));
    }));
    const delivered = counts.reduce((sum,v) => sum + v, 0);
    $("book-count").textContent = delivered + " из 1 000 · глав пройдено " + counts.filter(v => v === 8).length;
    $("book-continue").toggleAttribute("disabled", delivered === levels.length);
    select(levels.indexOf(game.current()));
    room.showModal();
    room.scrollTop = 0;
    pick.focus({preventScroll:true});
    game.sound.play("chartbook");
  };
  return {close,pause};
}
