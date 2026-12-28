import { levels, study, chapter } from "./levels.ts";
import { lessons } from "./training.ts";
import type { Level } from "./core.ts";
import type { Category } from "./records.ts";
import { goals } from "./goals.ts";

const clean = (s: string) => s.toLowerCase().replaceAll("ё", "е").replace(/[^а-яa-z0-9]+/g, " ").trim();
const pageSize = 8;

// Build the search index only when the player first visits the atlas.
export function buildIndex() {
  return levels.map((level, index) => {
    const { id, title, boats, ports } = level;
    const tier = study.get(id)!.tier;
    const handoff = boats.some(b => b.from);
    const chapterName = chapter(id).name;
    const tags = [String(boats.length), "tier" + tier];
    if (handoff) tags.push("relay");
    if (!goals(level).together) tags.push("split");
    const names = clean([title, chapterName, ...ports.map(p => p.name)].join(" "));
    return { id, index, title, tier, chapterName, tags, names };
  });
}
type Tab = "school" | "catalog" | "trips" | "unison";
type Entry = ReturnType<typeof buildIndex>[number];
export function search(entries: Entry[], query: string, tag: string, pending: boolean,
  done: (id: string) => boolean) {
  const phrase = clean(query.replace(/^\s*(?:tp|тр)\s*[-–]?\s*(?=\d)/i, ""));
  const terms = phrase.split(" ");
  return entries.filter(item => (!pending || !done(item.id)) && (!tag || item.tags.includes(tag)) &&
    ((terms.length > 1 && item.names.includes(phrase)) || terms.every(word => /^\d+$/.test(word)
      ? Number(item.id.slice(3)) === Number(word) : item.names.includes(word))));
}

export function mountAtlas(active: () => string, done: (id: string) => boolean,
  launch: (index: number, lesson: number) => void, pause: () => void, click: () => void,
  earned: (level: Level) => Category[], showTrips: () => void, tripSound: () => void, showRaces: () => void) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const dialog = get<HTMLDialogElement>("logbook");
  const query = get<HTMLInputElement>("lookup");
  const tag = get<HTMLSelectElement>("filter");
  const pending = get<HTMLInputElement>("pending");
  const pages = get("log-pages");
  const school = get("school");
  const catalog = get("catalog");
  const trips = get("trips");
  const list = get("matches");
  let entries: Entry[] | undefined;
  let matched: Entry[] = [];
  let page = 0;
  let collection: Category[][] = [];

  function row(entry: Entry, lesson = -1) {
    const { id, index, title, tier, chapterName, tags } = entry;
    const item = document.createElement("button");
    const number = document.createElement("span");
    const info = document.createElement("span");
    const detail = document.createElement("small");
    const stamp = document.createElement("span");
    const finished = done(id);
    if (active() === id) item.setAttribute("aria-current", "true");
    number.textContent = lesson < 0 ? id.slice(3) : String(lesson + 1).padStart(2, "0");
    info.textContent = lesson < 0 ? title : lessons[lesson].title;
    const boatCount = tags[0] + (tags[0] === "1" ? " лодка" : " лодки");
    detail.textContent = lesson < 0
      ? [chapterName, boatCount, tags.includes("relay") ? "пересадка" : "", "сложность " + tier].filter(Boolean).join(" · ")
      : "№ " + Number(id.slice(3)) + " · " + title;
    info.append(detail);
    const medals = collection[index];
    if (medals.length) {
      const badges = document.createElement("b");
      badges.className = "collect";
      badges.textContent = medals.map(m => m === "fastest" ? "✦ Экспресс" : "✥ Точный курс").join(" · ");
      info.append(badges);
    }
    stamp.className = finished ? "ink-stamp" : "";
    stamp.textContent = finished ? "✓" : "›";
    stamp.setAttribute("aria-label", finished ? "Доставлено" : "Открыть");
    item.append(number, info, stamp);
    item.onclick = () => {
      if (!dialog.open) return;
      dialog.close();
      launch(index, lesson);
    };
    return item;
  }

  function showPage(next: number) {
    const count = matched.length;
    page = Math.max(0, Math.min(next, Math.ceil(count / pageSize) - 1));
    const first = page * pageSize;
    const rows = matched.slice(first, first + pageSize);
    list.replaceChildren(...rows.map(e => row(e)));
    list.scrollTop = 0;
    pages.hidden = !count;
    get("empty-log").hidden = !!count;
    get("range").textContent = (first + 1) + "–" + (first + rows.length) + " из " + count;
    get<HTMLButtonElement>("back-page").disabled = !first;
    get<HTMLButtonElement>("forward-page").disabled = first + rows.length >= count;
  }
  function filter(current = false) {
    const filter = tag.value;
    const byAward = filter === "both" || filter.startsWith("need-");
    matched = search(entries!, query.value, byAward ? "" : filter, pending.checked, done);
    if (byAward) {
      matched = matched.filter(e => filter === "both" ? collection[e.index].length === 2 :
        !collection[e.index].includes(filter === "need-fastest" ? "fastest" : "fewest"));
    }
    showPage(current ? Math.floor(matched.findIndex(e => e.id === active()) / pageSize) : 0);
  }
  function show(tab: Tab) {
    const race = tab === "unison", travel = tab === "trips", training = tab === "school";
    get("unison").setAttribute("aria-pressed", String(race));
    get("race-page").hidden = !race;
    trips.setAttribute("aria-pressed", String(travel));
    list.hidden = travel || race;
    get("voyages").hidden = !travel;
    school.setAttribute("aria-pressed", String(training));
    catalog.setAttribute("aria-pressed", String(tab === "catalog"));
    get("filters").hidden = get("award-summary").hidden = training || travel || race;
    get("lesson-note").hidden = !training;
    if (race) {
      pages.hidden = get("empty-log").hidden = true;
      click();
      showRaces();
      return;
    }
    if (travel) {
      pages.hidden = get("empty-log").hidden = true;
      tripSound();
      showTrips();
      return;
    }
    entries ??= buildIndex();
    if (!collection.length) {
      collection = levels.map(l => done(l.id) ? earned(l) : []);
      const total = (key: Category) => collection.filter(row => row.includes(key)).length + " / " + levels.length;
      get("fast-count").textContent = "Экспресс " + total("fastest");
      get("short-count").textContent = "Точный курс " + total("fewest");
    }
    if (training) {
      const chosen = lessons.map(l => entries![l.index]);
      list.replaceChildren(...chosen.map(row));
      list.scrollTop = 0;
      get("lesson-count").textContent = chosen.filter(e => done(e.id)).length + " из " + chosen.length;
      pages.hidden = get("empty-log").hidden = true;
    } else filter(true);
  }
  function open(tab: Tab = "catalog") {
    if (dialog.open || document.querySelector("main")?.inert) return;
    pause();
    if (tab !== "trips" && tab !== "unison") click();
    collection = [];
    query.value = tag.value = "";
    pending.checked = false;
    get("stamp-count").textContent = levels.filter(e => done(e.id)).length + " / " + levels.length;
    show(tab);
    dialog.showModal();
    get(tab).focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
  query.oninput = tag.onchange = pending.onchange = () => filter();
  query.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing && matched.length === 1)
      list.querySelector("button")?.click();
  };
  get("back-page").onclick = () => showPage(page - 1);
  get("forward-page").onclick = () => showPage(page + 1);
  catalog.onclick = () => show("catalog");
  school.onclick = () => show("school");
  get("unison").onclick = () => show("unison");
  get("race-list").onclick = () => open("unison");
  trips.onclick = () => show("trips");
  get("reset-filter").onclick = () => {
    query.value = tag.value = "";
    pending.checked = false;
    filter(true);
    query.focus();
  };
  get("open-log").onclick = () => open();
  get("lesson-list").onclick = () => open("school");
  for (const id of ["open-trips", "trip-list", "trip-finish"]) get(id).onclick = () => open("trips");
  get("close-log").onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom)
      dialog.close();
  };
  return { open, close: () => { if (dialog.open) dialog.close(); } };
}
