import type { Level } from "./core.ts";
import type { Layout } from "./chart-layout.ts";

// Original cut-paper scenery in viewBox units. Reuse small silhouettes instead
// of filters or raster textures. Everything is local, including offline builds.
const themes = [
  ["#0b4962", "#117d89", "#27aaa6", "#4ad9c0", "#96bc4b", "#24634d"],
  ["#123759", "#20638a", "#318ca6", "#63cbd1", "#8db885", "#224d56"],
  ["#154d5a", "#1c8183", "#3da69a", "#76ddbc", "#d3b84d", "#426246"],
  ["#24375f", "#3b6386", "#438f9c", "#7fc6c1", "#b8af79", "#414c57"],
];

function definitions(series: number) {
  const [deep, sea, sun, reef, grass, forest] = themes[(series - 1) % themes.length];
  return `<defs>
    <radialGradient id="depth" cx=".47" cy=".36" r=".74">
      <stop stop-color="${sun}"/><stop offset=".53" stop-color="${sea}"/><stop offset="1" stop-color="${deep}"/>
    </radialGradient>
    <linearGradient id="reef" x2="0" y2="1"><stop stop-color="${reef}" stop-opacity=".14"/><stop offset="1" stop-color="${reef}" stop-opacity=".73"/></linearGradient>
    <pattern id="sea" width="133" height="80" patternUnits="userSpaceOnUse">
      <path fill="none" stroke="#bffaf1" opacity=".34" stroke-linecap="round" d="M10 7q3 3 6 0q3 3 6 0m-7 5h3M77 57q3 3 6 0t6 0M117 28h4m3 0h1M39 36h5m3 0h2M21 65h2m9 9h5M71 18h3M3 46h1M112 71h3"/>
      <path fill="none" stroke="${deep}" opacity=".27" stroke-linecap="round" d="M65 43h9m-7 3h2M116 14h5m-78 46h6m-43-32h3m98 10h5"/>
    </pattern>
    <g id="pine">
      <path fill="#784f31" d="M-1 0h2v-7h-2z"/>
      <path fill="${forest}" d="M0-23l-4 9 2-1-4 7 3-1-4 6 7 1 7-2-5-6 3 1-3-6 2 1Z"/>
      <path fill="#7cab55" d="M0-23l-4 9 3-1-4 6 3-1-4 6 5-1Z"/>
      <path fill="#cdd966" d="M0-23l-3 8 2-1Z"/>
    </g>
    <g id="rocks">
      <path fill="#4c6263" d="M-9 1l4-5 4 2 4-5 5 2 2 5-6 2Z"/>
      <path fill="#b9b49a" d="M-9 1l4-5 3 2-4 3M-1-2l4-5 5 2-4 1-2 4-4 1Z"/>
    </g>
    <g id="cottage">
      <path fill="#fff3c7" d="M-9 1v-12l7-7 7 7V1Z"/>
      <path fill="#dcab71" d="M4 1v-12h9V0Z"/>
      <path fill="#6b4135" d="M8-16v-5h3v8M-5 1v-8h5v8M8-4v-4h2v4M-4-10v-3h3v3"/>
      <path fill="#9f402f" d="M-13-9l10-11H8l8 11H4l-7-8-7 8Z"/>
      <path fill="#f47042" d="M-3-20H8l8 9H5Z"/>
      <path fill="none" stroke="#ffc683" d="M-11-11l8-9H8"/>
    </g>
    <g id="shore">
      <path fill="#925837" d="M-30-1l3 9 13 6 15 1 14-2 13-5 2-10Z"/>
      <path fill="#c88848" d="M-29 0l3 7 8 4-1-7 3 7 12 3-2-7 5 7 8-2 2-8 1 7 9-2 5-12Z"/>
      <path data-shore="" d="M-30 0Q-31-5-22-7L-12-11 -3-10Q4-15 17-10L23-8Q36-1 26 5L15 9 6 10 -4 12 -17 9 -26 6Z" fill="#ffe298" stroke="#ffeeb0" stroke-width="1.2"/>
      <path fill="#e3b057" d="M-26-1l7-5 29-3 11 4 5 6-13 6-20-2-9 2-7-3Z"/>
      <path fill="${grass}" d="M-25-1l6-6 21-5 16 3 6 6-6 6-11 2-9-1-14 1Z"/>
      <path fill="${forest}" opacity=".77" d="M-17-7l19-5 16 3 4 7-6 4-8 1-18-2-4 1-7-5Z"/>
      <path stroke="#995534" stroke-width="1.4" d="M10 4l3 9 8-2-3-9Z" fill="#e5a456"/>
      <path fill="none" stroke="#885132" d="M10 6l8-2M11 8l8-2M12 10l8-2M11 13V8M21 11V6"/>
    </g>
    <path id="shoal" d="M-40 4Q-47-3-35-10L-22-14 -9-13Q6-19 21-14L33-11Q41-9 39-4Q48 4 32 11L17 14 8 19 -9 19 -18 15Q-34 16-40 4Z"/>
    <g id="gulls" stroke="#edfff4" stroke-width="1.6" stroke-linecap="round" fill="none">
      <path d="M-8 0q6-1 8 4 2-6 9-6m-2 13q4 0 5 3 1-4 6-4M-23 8q3-1 5 2 1-3 5-3"/>
    </g>
  </defs>`;
}

const rose = `<g transform="translate(47,222) scale(.84)" stroke="#fce8ae" fill="none" opacity=".82">
  <circle r="23" stroke-width=".7"/><circle r="20" stroke-dasharray=".8 3.128" stroke-width="2"/>
  <path d="M-15-15L15 15M15-15L-15 15M-28 0H28M0-28V28" opacity=".6"/>
  <path d="M0-24L5-5 25 0 5 5 0 24 -5 5 -25 0 -5-5Z" fill="#164255"/>
  <path d="M0 0V-24L5-5ZM0 0H25L5 5ZM0 0V24L-5 5ZM0 0H-25L-5-5Z" fill="#fce8ae"/>
  <circle r="2" fill="#d75838"/><text y="-30" font-size="10" fill="#fff8df" stroke="none" text-anchor="middle">С</text>
</g>`;

export function ocean(series: number, sparse: boolean) {
  return `${definitions(series)}
    <rect width="500" height="265" fill="url(#depth)"/>
    <g fill="url(#reef)" opacity=".44" stroke="#98f0d6" stroke-opacity=".26">
      <path d="M0 0H305Q253 24 215 19T133 32Q100 52 63 47T0 86Z"/>
      <path d="M0 0H230Q148 8 106 27T0 52Z"/>
      <path d="M500 265H105Q157 240 192 245T313 219Q348 197 399 200T500 126Z"/>
      <path d="M500 265H213Q269 260 330 232T500 182Z"/>
    </g>
    <rect width="500" height="265" fill="url(#sea)"/>
    ${sparse ? `<g>
      <use href="#gulls" x="150" y="57"/><use href="#gulls" x="380" y="40" opacity=".75"/>
      <use href="#gulls" x="295" y="187" opacity=".66"/>
      <g transform="translate(475,273) scale(1.6)">
        <use href="#shoal" fill="url(#reef)" stroke="#b8ead7" stroke-width=".7"/>
        <use href="#shore"/><use href="#pine" x="2" y="-5"/><use href="#pine" x="13" y="-8"/><use href="#pine" x="-7" y="1"/>
        <use href="#rocks" x="-20" y="-3"/>
      </g>
      <use href="#rocks" x="413" y="239"/><path d="M405 241h16m-21 3h7" stroke="#b9f4dc"/>
      ${rose}</g>` : ""}
    <rect x="8" y="8" width="484" height="249" rx="4" stroke="#daedce" opacity=".57" stroke-width=".8" fill="none"/>
    <path stroke="#f5dc9f" stroke-width="1.3" fill="none" d="M8 32V12q0-4 4-4h20M468 8h20q4 0 4 4v20M492 233v20q0 4-4 4h-20M32 257H12q-4 0-4-4v-20"/>
  `;
}

const tower = `<use href="#rocks" x="12" y="1"/>
  <path fill="#fff8db" stroke="#754539" d="M-6 2l3-26H6L9 2Z"/>
  <path fill="#eb5233" d="M-4-18H7l1 6H-5ZM-5-7H8l1 5H-6Z"/>
  <path fill="#933d35" opacity=".42" d="M2-24H6L9 2H4Z"/>
  <path fill="#42393b" d="M-1 2v-5h4v5M0-8v-3h2v3M-6-25H9v2H-6Z"/>
  <path fill="#ffe57e" stroke="#713c2a" d="M-3-25v-7H6v7Z"/>
  <path fill="#e9472e" stroke="#813525" d="M-5-32l6-5 7 5Z"/>
  <path d="M-9-25l-8 2m9-7-9-1m28 5 9 2m-9-6 8-2" stroke="#fbe899" stroke-width="1.3" stroke-linecap="round"/>`;

const post = `<use href="#cottage" x="-1" y="0"/>
  <path fill="#fff2cd" stroke="#a8452e" stroke-width=".9" d="M-10-12H2v8H-10ZM-10-12l6 5 6-5" />
  <path d="M-7-18v-11" stroke="#653923" stroke-width="1.3"/>
  <path d="M-7-29H4l-3 3 3 3H-7Z" fill="#ef5538"/>`;

const mill = `<path fill="#f7dc9e" stroke="#815339" d="M-7 1l4-17h10l3 17Z"/>
  <path d="M-7-16l9-9 8 9Z" fill="#d95530"/>
  <path stroke="#714731" stroke-width="3" d="M2 1v-6"/>
  <path d="M-9-27L13-5M13-27L-9-5" stroke="#70462c" stroke-width="3.7"/>
  <path d="M-9-27L13-5M13-27L-9-5" stroke="#fff6d3" stroke-width="2.5"/>
  <circle cx="2" cy="-16" r="2.4" fill="#c85b37"/>`;

const lock = `<path fill="#e8bf82" stroke="#7e513c" d="M-12 2v-18h6V2zm18 0v-18h6V2Z"/>
  <path d="M-14-16l5-7 5 7M4-16l5-7 5 7" fill="#d85432" stroke="#7f3e2d"/>
  <path d="M-7-13H7V1H-7Z" fill="#7c4931"/>
  <path stroke="#f4b965" stroke-width="1.6" d="M-6-11L6-1M6-11L-6-1M-7-13H7M-7 1H7"/>
  <path fill="#75cbb9" d="M-4 1H4l4 7H-8Z"/><path stroke="#fff4cf" d="M-4 4h6m-2 2h5"/>`;

const fort = `<path fill="#e8c280" stroke="#846044" d="M-14 2v-24h4v4h3v-4h4v9h6v-9h4v4h3v-4h4V2Z"/>
  <path fill="#6e4433" d="M-4 2v-6Q0-10 4-4v6ZM-10-14h2v4h-2ZM8-14h2v4H8Z"/>
  <path d="M-14-5h6M7-2h6M-11-8h8M3-8h4" stroke="#b28757"/>`;

function landmark(name: string, index: number) {
  if (["Шлюз", "Вход", "Выход", "Мост"].includes(name)) return lock;
  if (["Крепость", "Каменный", "Рейд"].includes(name)) return fort;
  if (["Маяк", "Бакен", "Вышка", "Створ"].includes(name)) return tower;
  if (["Почта", "Пост", "Сторожка"].includes(name)) return post;
  if (["Луга", "Береста", "Кедр"].includes(name)) return mill;
  return index % 2
    ? '<use href="#cottage" transform="translate(-3,-5) scale(.83)"/><use href="#cottage" transform="translate(9,2) scale(.66)"/>'
    : '<use href="#cottage"/><use href="#rocks" x="14" y="2"/>';
}

export function scenery(level: Level, { point, labels, size }: Layout, series: number) {
  const shoals = level.ports.map(({ id }) => `
    <g transform="translate(${point(id)}) scale(${size})">
      <use href="#shoal" fill="url(#reef)" transform="scale(1.29 1.48)" stroke="#a4efda" stroke-width=".6" opacity=".7"/>
      <use href="#shoal" fill="url(#reef)" stroke="#beffe7" stroke-width="1.2"/>
      <path fill="none" stroke="#dcffec" stroke-width="1.4" stroke-linecap="round" d="M-32 6l8 5 3 1m7 2 8 2m27-4 8-3 3-3m-67-7 3-4M0 17h5"/>
    </g>`).join("");
  const ports = level.ports.map(({ id, name }, i) => {
    const [x, y] = point(id);
    const variant = (i + series) % 3;
    const { width, font } = labels[i];
    return `<g data-port="${id}"><g transform="translate(${x} ${y})">
      <ellipse rx="35" ry="34" fill="transparent"/>
      <g transform="scale(${size})">
        <ellipse rx="33" ry="12" cy="5" fill="#13435a" opacity=".36"/>
        <use href="#shore"/>
        <use href="#pine" x="${variant === 0 ? 14 : -14}" y="${variant - 4}"/>
        <use href="#pine" transform="translate(${variant === 0 ? -14 : -20},0) scale(.72)"/>
        <use href="#rocks" transform="translate(-17,4) scale(.64)"/>
        ${landmark(name, variant)}
        <path d="M-21 5h3m7 3h4m-15-1h1m25 1h3" stroke="#fffbd1" stroke-linecap="round"/>
      </g>
      <g transform="translate(0,${labels[i].y - y})">
        <path data-tip="" d="M-5 ${-font * .76}l5-5 5 5Z" fill="#fce9ad"/>
        <rect x="${-width / 2}" y="${-font * .76}" width="${width}" height="${font * 1.52}" rx="6" fill="#083d4e" stroke="#b4e4d4" stroke-width=".7"/>
        <text text-anchor="middle" y="${font * .35}" font-weight="700" font-size="${font}" fill="#fff8dc">${name}</text>
      </g>
    </g></g>`;
  }).join("");
  return { shoals, ports };
}
