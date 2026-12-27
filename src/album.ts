import type { Signal } from "./audio.ts";
import { levels, boatName } from "./levels.ts";
import type { Level, Plan, Run } from "./core.ts";
import { commissions } from "./commissions.ts";
import { stampArt, coasts } from "./postage.ts";
import { advice, called, collection, stampPrefix } from "./postmark.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const num = (i: number) => String(i + 1).padStart(2, "0");
const total = commissions.length;
const byLevel = new Map(commissions.map((c, i) => [levels[c.index], i]));
const port = (l: Level, id: string) => l.ports.find(p => p.id === id)!.name;
function rule(i: number) {
  const c = commissions[i];
  return "«" + boatName(c.boat) + "» должна прибыть в порт «" + port(levels[c.index], c.port) +
    "» ровно на такте " + c.tick + ".";
}

interface Game {
  level(): Level;
  plan(): Plan;
  pause(): void;
  launch(index: number): void;
  select(boat: string, tick: number): void;
  sound: Signal;
}

export function mountAlbum(game: Game, storage?: Storage) {
  const book = collection(storage);
  const album = $<HTMLDialogElement>("album");
  const box = $("stamp-box");
  const receipt = $("stamp-receipt");
  const link = $("letter-open");
  const banner = $("mail-call");
  const tiles: HTMLButtonElement[] = [];
  let current = 0;
  let shown: number | undefined;
  let draft: Plan | undefined;
  let pending: ReturnType<typeof advice>;
  let saved = commissions.map(c => book.state(levels[c.index], c));
  const earned = (i: number) => saved[i] !== "missing";
  const count = () => saved.filter(s => s !== "missing").length;
  function score() {
    $("print-count").textContent = count() + "/" + total;
    $("album-score").textContent = count() + " / " + total;
    $("open-album").setAttribute("aria-label", "Марки. Собрано " + count() + " из " + total);
  }
  function tile(i: number) {
    const button = tiles[i];
    if (button.dataset.state === saved[i]) return;
    button.dataset.state = saved[i];
    button.innerHTML = stampArt(i, earned(i));
    button.title = num(i) + " · " + commissions[i].title + (earned(i) ? " · Получена" : "");
    button.setAttribute("aria-label", button.title);
  }
  function choose(i: number, turn = true) {
    current = (i + total) % total;
    if (turn) game.sound.play("leaf");
    const c = commissions[current], level = levels[c.index];
    const print = $("print");
    print.innerHTML = stampArt(current, earned(current));
    $("print-coast").textContent = "№ " + num(current) + " · " + coasts[Math.floor(current / 3)];
    $("print-title").textContent = c.title;
    $("print-text").textContent = c.message;
    $("print-rule").textContent = rule(current);
    $("print-status").textContent = saved[current] === "session" ? "✓ Получена в этой вкладке"
      : earned(current) ? "✓ Марка в альбоме" : "Контракт " + level.id.slice(3) + " · " +
        ["Одна лодка", "Две лодки", "Три лодки"][level.boats.length - 1];
    $("sail").textContent = game.level() === level ? "Вернуться к рейсу" :
      (earned(current) ? "Повторить рейс" : "Взять письмо") + " · " + level.id.slice(3);
    $("unread").hidden = !earned(current) || count() === total;
    tiles.forEach((button, idx) => {
      button.setAttribute("aria-pressed", String(idx === current));
      button.tabIndex = idx === current ? 0 : -1;
    });
    const target = tiles[current];
    if (box.scrollWidth > box.clientWidth)
      box.scrollLeft = target.offsetLeft - (box.clientWidth - target.offsetWidth) / 2;
  }

  function close() {
    if (album.open) album.close();
  }
  function open(index?: number) {
    if (album.open || document.querySelector("main")?.inert) return;
    game.pause();
    game.sound.play("album");
    if (!tiles.length) {
      commissions.forEach((_, i) => {
        const b = document.createElement("button");
        b.dataset.print = String(i);
        b.onclick = () => choose(i);
        tiles.push(b);
        box.append(b);
      });
    }
    commissions.forEach((_, i) => tile(i));
    album.showModal();
    choose(index ?? current, false);
    $("album-pages").scrollTop = 0;
    tiles[current].focus({ preventScroll: true });
  }
  $("open-album").onclick = () => open();
  receipt.onclick = link.onclick = () => open(byLevel.get(game.level()));
  $("stamp-prev").onclick = () => choose(current - 1);
  $("stamp-next").onclick = () => choose(current + 1);
  $("album-close").onclick = close;
  $("unread").onclick = () => {
    for (let d = 1; d <= total; d++) {
      const i = (current + d) % total;
      if (!earned(i)) { choose(i); $("sail").focus(); return; }
    }
  };
  $("sail").onclick = () => {
    close();
    game.launch(commissions[current].index);
  };
  box.onkeydown = event => {
    const cols = box.scrollWidth > box.clientWidth ? 1 : 6;
    const step = ({ArrowLeft:-1, ArrowRight:1, ArrowUp:-cols, ArrowDown:cols})[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    choose(current + step);
    tiles[current].focus();
  };

  function refresh() {
    saved = commissions.map(c => book.state(levels[c.index], c));
    score();
    if (album.open) {
      commissions.forEach((_, i) => tile(i));
      choose(current, false);
    }
    if (shown !== undefined) artwork(shown);
  }
  function artwork(i: number) {
    link.innerHTML = stampArt(i, earned(i));
    link.setAttribute("aria-label", "Марка «" + commissions[i].title + "». Открыть альбом");
    $("letter-title").textContent = (earned(i) ? "Марка в альбоме" : "Дополнительное письмо") +
      " · " + commissions[i].title;
  }
  window.addEventListener("storage", e => {
    if (e.key === null || e.key.startsWith(stampPrefix)) refresh();
  });

  $("letter-coach").onclick = () => {
    if (shown === undefined) return;
    const c = commissions[shown];
    if (pending && draft === game.plan()) {
      const next = pending;
      pending = undefined;
      $("letter-coach").textContent = "Ход для марки";
      game.select(next.boat, next.tick);
      return;
    }
    game.sound.play("hint");
    pending = advice(game.level(), game.plan(), c);
    const tip = $("letter-tip");
    tip.hidden = false;
    tip.textContent = pending ? c.tip + " " + boatName(pending.boat) + ", такт " + pending.tick +
      " · " + (pending.destination ? "→ " + port(game.level(), pending.destination) : "постой") + "."
      : "План подходит. Запустите рейс.";
    if (pending) $("letter-coach").textContent = "К этому такту";
  };

  score();
  return {
    close,
    receive(run: Run, writable: boolean) {
      const i = byLevel.get(game.level());
      if (i === undefined || !called(run, commissions[i])) return false;
      const fresh = book.issue(game.level(), commissions[i], game.plan(), writable);
      current = i;
      refresh();
      return fresh;
    },
    update(full: Run, playback?: Run) {
      const i = byLevel.get(game.level());
      if (shown !== i) {
        shown = i;
        banner.hidden = i === undefined;
        receipt.hidden = true;
        if (i === undefined) return;
        artwork(i);
        $("letter-rule").textContent = rule(i);
        $("map").querySelector('[data-port="' + commissions[i].port + '"]')?.setAttribute("data-call", "");
      }
      if (i === undefined) return;
      if (draft !== game.plan()) {
        draft = game.plan();
        pending = undefined;
        $("letter-tip").hidden = true;
        $("letter-coach").textContent = "Ход для марки";
      }
      const c = commissions[i];
      const reached = called(playback ?? full, c);
      const delivered = playback?.status === "won";
      const match = reached && delivered;
      $("letter-state").textContent = match ? "✓ Письмо доставлено"
        : delivered ? "Основной рейс завершён. Попробуйте другое расписание."
        : playback ? reached ? "Заход выполнен. Осталось доставить почту." : ""
        : reached ? full.status === "won" ? "По плану всё готово. Запустите рейс." : "Заход есть в плане."
        : "Раннее прибытие с ожиданием не считается.";
      banner.toggleAttribute("data-arrival", reached);
      receipt.hidden = !delivered;
      if (!delivered) return;
      receipt.dataset.arrived = String(match);
      receipt.replaceChildren();
      const seal = document.createElement("span");
      seal.innerHTML = stampArt(i, earned(i));
      receipt.append(seal, match ? "✓ " + c.title + (saved[i] === "session" ?
        " · Марка только в этой вкладке" : count() === total ? " · Все марки собраны!" : " · К альбому")
        : "Другой маршрут · Посмотреть задание");
    },
  };
}
