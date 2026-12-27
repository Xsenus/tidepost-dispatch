import { lighting, lit, type Lighting } from "./chart-light.ts";
import { lanternAtPort } from "./chart-lanterns.ts";
import { coast, quaySymbols } from "./chart-quays.ts";
import { tempest } from "./chart-tempest.ts";
import { skyline } from "./chart-sky.ts";
import type { Level } from "./core.ts";
import type { Layout } from "./chart-layout.ts";

// Original cut-paper scenery in viewBox units. Reuse small silhouettes instead
// of filters or raster textures. Everything is local, including offline builds.
const themes = [
  ["#073c61", "#067892", "#20b7b2", "#53f1cc", "#96bc4b", "#24634d"],
  ["#1a2d59", "#275f94", "#599ec4", "#96e0ee", "#d0e6dd", "#355376"],
  ["#253855", "#595471", "#b16e71", "#ffc57c", "#e1be4e", "#935c2b"],
  ["#091032", "#19275b", "#305687", "#5cc3ca", "#799696", "#203259"],
  ["#046771", "#079e95", "#3ccbb3", "#fff39b", "#a8d256", "#168c55"],
  ["#0c2848", "#195170", "#217b89", "#7bf7e6", "#9fd0ef", "#284787"],
  ["#29182d", "#57334b", "#8a4545", "#fe8133", "#a36b4a", "#572f35"],
  ["#0f123c", "#2b235f", "#5d388a", "#25efdc", "#8dcad3", "#2f376c"],
];

const foliage = [
  '<path fill="#7cab55" d="M0-23l-4 9 3-1-4 6 3-1-4 6 5-1Z"/><path fill="#cdd966" d="M0-23l-3 8 2-1Z"/>',
  '<path fill="#e9fbff" d="M0-24l-5 10 4-1 2 2 3-1ZM-3-12l-3 4 5-1 3 2 3-2-6-2ZM-4-6l-3 3 5-1 4 2 5-2-8-1Z"/>',
  '<path fill="#ad4a29" d="M0-3C-11-3-9-16-4-16Q-3-26 4-19C11-12 8-4 0-3Z"/><path fill="#f79833" d="M0-4C-9-4-9-15-4-16Q-1-24 3-17Q7-11 0-4Z"/><path fill="#ffd766" d="M-4-16Q-1-24 2-17L-3-8Q-8-12-4-16Z"/>',
  '<path fill="#427587" d="M0-23l-4 9 3-1-4 6 3-1-4 6 5-1Z"/><path fill="#8cbab0" d="M0-23l-3 8 2-1Z"/>',
];

const flora = [
  `<path d="M-1 1Q-7-10 1-21L3-20Q-3-10 2 1Z" fill="#9c5628"/>
    <path fill="#105e43" d="M1-19q-9 3-11 9-2-8 8-12-6-1-10 3 2-9 13-5 1-6 10-5l-6 6q10-2 10 7-5-5-11-4 6 3 3 10Z"/>
    <path fill="#93d842" d="M-11-20q2-6 11-4l-4 2ZM2-23q10-2 12 6l-6-4ZM0-20l-7 6 3-5Z"/>`,
  `<path d="M-1 0h2v-6h-2Z" fill="#634440"/>
    <path d="M0-27l-8 22 8 3 9-3Z" fill="#4879a0"/>
    <path d="M0-27l-5 12 4-1-5 7 5-1-6 6 6 1Z" fill="#a9fff2"/>
    <path d="M0-27l3 8-3-2ZM1-14l4 4-4-1M-5-6l3-2-3 4Z" fill="#ffffff"/>`,
  `<path fill="#4a3844" d="M-9-2l3-16 5-4 5 11 5 2-2 7Z"/>
    <path fill="#935552" d="M-8-3l2-15 5-4-2 16ZM2-2l2-9 4 2-1 6Z"/>
    <path d="M-6-15l1 3 2 1-1 5M4-8v3" fill="none" stroke="#ff9248" stroke-width="1.25"/>`,
  `<path fill="none" d="M0 1v-22m0 13-6-4v-4m6 4 5-4v-8m0 5 5-3m-10 7-5-5v-3" stroke="#26758a" stroke-width="4.2" stroke-linecap="round"/>
    <path fill="none" d="M-1 0v-21m1 12-6-4v-4m6 5 5-4v-8m0 5 5-3m-10 7-5-5v-3" stroke="#58ebdb" stroke-width="2" stroke-linecap="round"/>
    <path d="M-6-17h.1M-5-23h.1M5-24h.1M10-22h.1" stroke="#f8daff" stroke-width="3" stroke-linecap="round"/>`,
];

function definitions(region: number, storm: boolean) {
  const [deep, sea, sun, reef] = storm ? ["#09172e", "#0d4761", "#259796", "#55ccc6"] : themes[region];
  const [, , , , grass, forest] = themes[region];
  return `<defs>
    <radialGradient id="depth" cx=".47" cy=".36" r=".74">
      <stop stop-color="${sun}"/><stop offset=".53" stop-color="${sea}"/><stop offset="1" stop-color="${deep}"/>
    </radialGradient>
    <radialGradient id="shoal-light">
      <stop stop-color="#f3ffd2" stop-opacity=".8"/><stop offset=".62" stop-color="${reef}" stop-opacity=".46"/>
      <stop offset="1" stop-color="${reef}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="reef" x2="0" y2="1"><stop stop-color="${reef}" stop-opacity=".14"/><stop offset="1" stop-color="${reef}" stop-opacity=".73"/></linearGradient>
    <pattern id="sea" width="133" height="80" patternUnits="userSpaceOnUse">
      <path fill="none" stroke="#bffaf1" opacity=".34" stroke-linecap="round" d="M10 7q3 3 6 0q3 3 6 0m-7 5h3M77 57q3 3 6 0t6 0M117 28h4m3 0h1M39 36h5m3 0h2M21 65h2m9 9h5M71 18h3M3 46h1M112 71h3"/>
      <path fill="none" stroke="${deep}" opacity=".27" stroke-linecap="round" d="M65 43h9m-7 3h2M116 14h5m-78 46h6m-43-32h3m98 10h5"/>
    </pattern>
    <g id="pine">
      ${flora[region - 4] ?? `<path fill="#784f31" d="M-1 0h2v-7h-2z"/>
      <path fill="${forest}" d="M0-23l-4 9 2-1-4 7 3-1-4 6 7 1 7-2-5-6 3 1-3-6 2 1Z"/>
      ${foliage[region]}`}
    </g>
    <g id="rocks">
      <path fill="#4c6263" d="M-9 1l4-5 4 2 4-5 5 2 2 5-6 2Z"/>
      <path fill="#b9b49a" d="M-9 1l4-5 3 2-4 3M-1-2l4-5 5 2-4 1-2 4-4 1Z"/>
    </g>
    <g id="port-halo" fill="none" stroke-linecap="round">
      <path d="M-35-4Q-41 6-24 13M24 13Q41 6 35-4M-28-11Q-23-15-12-16M12-16Q23-15 28-11" stroke="#673711" stroke-width="4.2" opacity=".7"/>
      <path d="M-35-4Q-41 6-24 13M24 13Q41 6 35-4M-28-11Q-23-15-12-16M12-16Q23-15 28-11" stroke-width="2.2"/>
      <path d="M-38 0h4m72 0h-4M-22 14h2m40 0h2" stroke="#fff7cc" stroke-width="2"/>
    </g>
    <g id="cottage">
      <path fill="#fff3c7" d="M-9 1v-12l7-7 7 7V1Z"/>
      <path fill="#dcab71" d="M4 1v-12h9V0Z"/>
      <path fill="#6b4135" d="M8-16v-5h3v8M-5 1v-8h5v8M8-4v-4h2v4M-4-10v-3h3v3"/>
      <path fill="#9f402f" d="M-13-9l10-11H8l8 11H4l-7-8-7 8Z"/>
      <path fill="#f47042" d="M-3-20H8l8 9H5Z"/>
      <path fill="none" stroke="#bd482e" stroke-width=".75" d="M0-19l7 8M4-19l7 8M2-15h10"/>
      <path d="M7-21h5" stroke="#ffd998" stroke-width="1.6"/>
      <path fill="none" stroke="${region % 4 === 1 ? "#eafbff" : "#ffc683"}" stroke-width="${region % 4 === 1 ? 2.7 : 1}" d="M-11-11l8-9H8"/>
      ${region % 4 === 3 ? '<path fill="#ffdf76" d="M8-4v-4h2v4M-4-10v-3h3v3M-4 0v-6h3v6"/>' : ""}
    </g>
    <g id="shore">
      <path fill="${deep}" opacity=".47" d="M-30 2l4 8 13 6 22 1 19-6 6-7-3-6-15 6Z"/>
      <path fill="${region === 6 ? "#422737" : "#925837"}" d="M-30-1l3 9 13 6 15 1 14-2 13-5 2-10Z"/>
      <path fill="#c88848" d="M-29 0l3 7 8 4-1-7 3 7 12 3-2-7 5 7 8-2 2-8 1 7 9-2 5-12Z"/>
      <path data-shore="" d="M-30 0Q-31-5-22-7L-12-11 -3-10Q4-15 17-10L23-8Q36-1 26 5L15 9 6 10 -4 12 -17 9 -26 6Z" fill="${region === 4 ? "#ffcfab" : region === 6 ? "#b26e52" : region === 7 ? "#75c5d7" : "#ffe298"}" stroke="${region === 7 ? "#7bfff3" : "#ffeeb0"}" stroke-width="1.2"/>
      <path fill="#e3b057" d="M-26-1l7-5 29-3 11 4 5 6-13 6-20-2-9 2-7-3Z"/>
      <path fill="${grass}" d="M-25-1l6-6 21-5 16 3 6 6-6 6-11 2-9-1-14 1Z"/>
      <path fill="${forest}" opacity=".77" d="M-17-7l19-5 16 3 4 7-6 4-8 1-18-2-4 1-7-5Z"/>
      <path fill="#fff1b7" d="M-25 3l8 2-5 1ZM-13 8l11-2 7 2-9 2ZM20 4l5-4 3 1-6 4Z"/>
      <path d="M-20 2h1m8 5h4m9 2h2m4-2h1" stroke="#fffce3" stroke-linecap="round"/>
      <path d="M9 6l6 10 10-4-6-9Z" fill="#5a3432" opacity=".38"/>
      <path stroke="#995534" stroke-width="1.4" d="M10 4l3 9 8-2-3-9Z" fill="#e5a456"/>
      <path fill="none" stroke="#885132" d="M10 6l8-2M11 8l8-2M12 10l8-2M11 13V8M21 11V6"/>
      <path d="M10 8h2m8-2h2" stroke="#ffe1a1" stroke-linecap="round" stroke-width="1.3"/>
      <path d="M-17 10q5 4 15 3m3 0h3m4 0h2" fill="none" stroke="#fff0ac" stroke-linecap="round" stroke-width="1.2"/>
      <path d="M21 7q4 0 4-5m-4 8 5-2" fill="none" stroke="#724430" stroke-width=".8"/>
      <circle cx="24" cy="4" r="2.1" fill="#9c5b2e" stroke="#ffca7a" stroke-width=".9"/>
      <path d="M24 2v1m0 2v1m-2-2h1m2 0h1" stroke="#fff4cd" stroke-width="1.1"/>
    </g>
    <path id="shoal" d="M-40 4Q-47-3-35-10L-22-14 -9-13Q6-19 21-14L33-11Q41-9 39-4Q48 4 32 11L17 14 8 19 -9 19 -18 15Q-34 16-40 4Z"/>
    <g id="wash" fill="none" stroke="#eaffea" stroke-linecap="round">
      <path d="M-48-3q-4 5 5 10m-5-13 2-2m7 19q9 5 17 5m5 3 4 1m24 1 17-5m4-1q8-2 11-7m3-3v-2" stroke-width="1.2"/>
      <path d="M-47 10l3 2m6 3 2 1m8 2h3m7 4h2m17 1h4m19-2h2m9-4h3m8-6 2-3" stroke-width=".8"/>
    </g>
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

const waters = [
  `<g fill="#093e54" opacity=".39">
    <path d="M-11 0q6-6 14 0-8 6-14 0l-5 3v-6Z"/>
    <path d="M3 7q5-4 10 0-5 4-10 0l-3 2V5ZM4-7q3-3 8 0-5 3-8 0L1-5v-4Z"/>
  </g>`,
  `<path fill="#8ecbe2" d="M-15-2l6 6L8 2l5-7v4L9 5-9 7-15 3Z"/>
   <path fill="#e0f9ff" d="M-15-2l7-6 15 1 6 2-5 7-17 2Z M-24 6l7 1-2 4-6-2ZM15-8l5-4 9 3-7 4Z"/>`,
  `<path fill="#ffbd50" d="M-8 0Q-6-9 6-6Q1 2-8 0M6 6Q12 1 18 3Q16 9 6 6Z"/>
   <path fill="none" stroke="#d46a36" d="M-12 2l12-6M4 7l9-2M-26-9l4 2"/>`,
  `<path fill="#fff0b5" d="M0-8l1 6 5 2-5 1-1 6-1-6-5-1 5-2ZM-18 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1ZM21-10l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/>
   <circle cx="7" cy="9" r="1.1" fill="#f8df84"/>`,
  `<path fill="#04565d" d="M-10-1q2-10 15-7l-1-6q11 2 8 10l3 2q9-2 5 5l-6 1-4-1q2 7-8 10l2-6q-12 3-14-4l-7 2 4-6-4-6Z"/>
    <path d="M-4-4l6-2 5 4-5 5-6-2Z" fill="#4eb78a"/>`,
  `<path fill="#a6ffe2" d="M-25 4l10-6h8l5-8L4 2l6-2 9 5-26 4Z"/>
    <path fill="#4e97bb" d="M-23 4l17 3 6-4-2-13 6 13 13 2-24 4Z"/>
    <path d="M-21 9h11m1 2h19" stroke="#d7ffff"/>`,
  `<path d="M-23 5h13m10-7h21m-29 2h4m-8 11h28" stroke="#ffc272" stroke-linecap="round"/>
    <path d="M-14 3l4-8 7-3L4 4Z" fill="#261833"/><path d="M-14 3l4-8 7-3-6 6Z" fill="#d56941"/>`,
  `<path d="M-11-1Q-9-14 1-12Q9-10 11-1L4 1 1-1-4 1Z" fill="#91fcf5"/>
    <path d="M-6-7q4-4 8-2m-9 9q-4 5 1 9m4-10q5 3 0 11m6-11q4 3 2 9" stroke="#6fffdc" fill="none" stroke-width="1.7"/>
    <path d="M18-4h.1m-33 10h.1m14 8h.1" stroke="#ffd7ff" stroke-width="2.6" stroke-linecap="round"/>`,
];

export function ocean(series: number, sparse: boolean, map: Layout, day?: Lighting) {
  const region = (series - 1) % themes.length;
  return `${definitions(region, !!map.barrier)}
    ${quaySymbols(region)}
    <rect width="500" height="265" fill="url(#depth)"/>
    <g fill="url(#reef)" opacity=".44" stroke="#98f0d6" stroke-opacity=".26">
      <path d="M0 0H305Q253 24 215 19T133 32Q100 52 63 47T0 86Z"/>
      <path d="M0 0H230Q148 8 106 27T0 52Z"/>
      <path d="M500 265H105Q157 240 192 245T313 219Q348 197 399 200T500 126Z"/>
      <path d="M500 265H213Q269 260 330 232T500 182Z"/>
    </g>
    <rect width="500" height="265" fill="url(#sea)"/>
    ${map.barrier ? tempest(map) : skyline(series, map, day ?? lighting(map, series, 2, 1, false))}
    <g data-ripples="" fill="none" stroke="#d4ffee" stroke-linecap="round" stroke-width="1.3" opacity=".59">
      <path d="M114 37h11m-7 3h4m227 53h7m-4 3h13M136 177h9m4 0h3M307 222h12m-23 3h14M458 149h9m-5 3h2M30 112h7m-3 3h5"/>
    </g>
    ${map.barrier ? "" : `<defs><g id="drift">${waters[region]}</g></defs>
    <g data-drift="" opacity="${sparse ? .9 : region >= 4 ? .65 : .47}">
      <use href="#drift" x="148" y="215"/><use href="#drift" x="333" y="77"/>
      <use href="#drift" transform="translate(29,159) scale(.64)"/>
      <use href="#drift" transform="translate(364,210) scale(.8)"/>
    </g>`}
    ${sparse && !map.barrier ? `<g>
      <g data-gulls="">
        <use href="#gulls" x="149" y="60"/><use href="#gulls" x="370" y="51" opacity=".94"/>
        <use href="#gulls" x="295" y="187" opacity=".66"/>
      </g>
      <g transform="translate(461,265) scale(1.55)">
        <path fill="url(#reef)" stroke="#b8ead7" stroke-width=".8" d="M-63 0q6-8 23-7 11-1 13-5 8-6 25-6 10-5 30-4V0Z"/>
        <path d="M-50-2q17 0 26-7t19-3l11-3" fill="none" stroke="#9cffe1"/>
        <path fill="#495f61" d="M-38 2l9-6 14-2 7-7 16-2 5-5 17 1V1Z"/>
        <path fill="#eab773" d="M-38 2l9-6 14-2 7-7 16-2-9 3-5 6-16 4-3 3Z"/>
        <path fill="#63894a" d="M-18 2l16-7 8-8 20-4V2Z"/>
        <use href="#pine" transform="translate(17,-7) scale(1.5)"/>
        <use href="#pine" transform="translate(8,-8) scale(1.19)"/>
        <use href="#pine" transform="translate(-1,-4) scale(.81)"/>
        <use href="#rocks" x="-14" y="-1"/><use href="#rocks" x="6" y="-2"/>
        <use href="#rocks" x="23" y="-1"/>
      </g>
      <use href="#rocks" x="368" y="248"/><path d="M360 250h16m-21 3h7" stroke="#b9f4dc"/>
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
  <path d="M-6-24v-4H9v4m-12-4v4m3-4v4m3-4v4m3-4v4" fill="none" stroke="#5d4535" stroke-width=".65"/>
  <path d="M-3-21h2m3 0h2m-8 5h2m5 3h3M-5-5h2" stroke="#fff7d4" stroke-width="1.1"/>
  <path d="M-2-31h7m-4 0v5" fill="none" stroke="#e99e42" stroke-width=".8"/>
  <path fill="#e9472e" stroke="#813525" d="M-5-32l6-5 7 5Z"/>
  <path fill="#ffae5c" d="M-4-32l5-4-1 4Z"/><circle cx="1" cy="-30" r="1.6" fill="#fffee4"/>
  <path data-beacon="" fill="#fff4a0" opacity=".13" d="M-4-29l-31-6v12L-4-27ZM7-29l31-6v12L7-27Z"/>
  <path d="M-9-25l-8 2m9-7-9-1m28 5 9 2m-9-6 8-2" stroke="#fbe899" stroke-width="1.3" stroke-linecap="round"/>`;

const post = `<g data-smoke="" opacity=".82"><use href="#hearth" x="9" y="-21"/></g>
  <use href="#cottage" x="-1" y="0"/>
  <path fill="#fff2cd" stroke="#a8452e" stroke-width=".9" d="M-10-12H2v8H-10ZM-10-12l6 5 6-5" />
  <path d="M-7-18v-11" stroke="#653923" stroke-width="1.3"/>
  <g data-ensign="">
    <path d="M-7-29Q-3-31 5-29L1-26 4-23Q1-22-7-23Z" fill="#f14d29" stroke="#8d422a" stroke-width=".65"/>
    <path d="M-6-28l6 1" stroke="#ffce6d" stroke-width="1"/>
  </g>
  <path fill="#bc3f24" d="M-4-5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 1 0 0 3"/>
  <path d="M-5-29v6" stroke="#fff1b6"/><path d="M2 2h13M3 0h11" stroke="#854330"/>
  <path fill="#fff6cc" stroke="#753c21" stroke-width=".6" d="M4 0v-5h4v5ZM9 0v-4h5v4Z"/>
  <path d="M6 0v-5M11 0v-4" stroke="#db703c"/>`;

const mill = `<path fill="#f7dc9e" stroke="#815339" d="M-7 1l4-17h10l3 17Z"/>
  <path d="M-7-16l9-9 8 9Z" fill="#d95530" stroke="#7d3827"/>
  <path d="M2-24L8-16 10 0H6Z" fill="#8d3d27" opacity=".4"/>
  <path d="M-7-5l17-1M-6-11H9" stroke="#955433" stroke-width="1.1"/>
  <path d="M-4-8h2m6 0h3" stroke="#73432f" stroke-width="2"/>
  <path stroke="#714731" stroke-width="3" d="M2 1v-6"/>
  <g data-rotor="" style="transform-box:fill-box;transform-origin:center">
    <path d="M-10-28L14-4M14-28L-10-4" stroke="#633729" stroke-width="2.6"/>
    <path d="M-10-28L0-18-6-20-13-26ZM14-28L4-18 6-24 12-31ZM14-4L4-14 10-12 17-6ZM-10-4L0-14-2-8-8-1Z"
      fill="#ffefbc" stroke="#6d3e27" stroke-width="1"/>
    <path d="M-9-26l-2 2m6 2-2 2M12-26l-2-2m-2 6-2-2M12-6l2-2m-6-2 2-2M-8-6l2 2m2-6 2 2"
      fill="none" stroke="#ad6f3c" stroke-width=".85"/>
  </g>
  <circle cx="2" cy="-16" r="2.4" fill="#c85b37"/>`;

const lock = `<path fill="#e8bf82" stroke="#7e513c" d="M-12 2v-18h6V2zm18 0v-18h6V2Z"/>
  <path d="M-14-16l5-7 5 7M4-16l5-7 5 7" fill="#d85432" stroke="#7f3e2d"/>
  <path d="M-7-13H7V1H-7Z" fill="#7c4931"/>
  <path stroke="#f4b965" stroke-width="1.6" d="M-6-11L6-1M6-11L-6-1M-7-13H7M-7 1H7"/>
  <path d="M-12-14h5M7-14h5M-11-4h3M8-4h3" stroke="#a76540" stroke-width="1.4"/>
  <path d="M-9-12v5M9-12v5" stroke="#553936" stroke-width="1.85"/>
  <path d="M-8 1H8" stroke="#6b4436" stroke-width="2.5"/>
  <path fill="#75cbb9" d="M-4 1H4l4 7H-8Z"/><path data-spill="" stroke="#efffcd" stroke-width="1.5" d="M-5 2h7m-6 2h3m1 2h6"/>`;

const fort = `<path fill="#e8c280" stroke="#846044" d="M-14 2v-24h4v4h3v-4h4v9h6v-9h4v4h3v-4h4V2Z"/>
  <path d="M-14-16H-3L-5-12H-14ZM3-16H14V-12H5Z" fill="#ba824e"/>
  <path d="M-14-15h11m6 0h11M-3-11h6" stroke="#ffe8ac" stroke-width="1.4"/>
  <path d="M-1-13v-14l8 3-8 2" fill="#ef602e" stroke="#6b3828" stroke-width="1.1"/>
  <path fill="#6e4433" d="M-4 2v-6Q0-10 4-4v6ZM-10-14h2v4h-2ZM8-14h2v4H8Z"/>
  <path d="M-14-5h6M7-2h6M-11-8h8M3-8h4" stroke="#b28757"/>`;

// Landmarks use differences in silhouette, so busy waterfronts can be
// recognised at a glance even when their roof colours are similar.
const quay = `<path fill="#aa5632" stroke="#58322e" d="M-11 2v-13L0-19l12 9V2Z"/>
  <path fill="#498299" stroke="#173f53" d="M-15-9L0-22 15-9H8L0-16-9-9Z"/>
  <path fill="#ffedbe" d="M-10-10L0-18l10 8V2H-10Z"/>
  <path fill="#663b30" d="M-6 2v-8Q0-12 6-6v8Z"/>
  <path d="M-11-10L0-19l11 9m-20-1V1m18 0v-12" fill="none" stroke="#924229" stroke-width="1.8"/>
  <circle cy="-12" r="2.5" fill="#367284" stroke="#5f3426"/>
  <path d="M-3-13l3-2 3 2M0-16v6" stroke="#93d6cd" stroke-width=".9" fill="none"/>
  <path d="M-12-10L0-21 13-10M-9 0h2m10 0h4" fill="none" stroke="#74bfc1" stroke-width="1.3"/>
  <path d="M-4 1l3-5h4l2 5Z" stroke="#6b3332" stroke-width=".9" fill="#e07535"/>
  <path fill="#50afba" d="M-5 1H5L8 8H-9Z"/>
  <path d="M-7 4h6m1 2h7" stroke="#fff4c1"/>`;

const warehouse = `<path fill="#da9350" stroke="#6c392e" d="M-14 2v-15l7-6H7l7 6V2Z"/>
  <path fill="#fff2bd" d="M-13 2v-15l6-5 7 5V2Z"/>
  <path fill="#287278" stroke="#24424b" d="M-16-11l9-10H6l10 10H0l-7-7-6 7Z"/>
  <path d="M-14-4H0m-13-9h11m6 4v4m7-4v4" fill="none" stroke="#ffe5a2" stroke-width="1.35"/>
  <path d="M-4-20h12M-1-16H9" stroke="#bde1af" fill="none"/>
  <path fill="#589581" d="M-6-20H5l6 5H0Z"/>
  <path d="M-12 2V-8h10V2ZM1-10h13M3-8v5m4-5v5m4-5v5" stroke="#78432f" stroke-width="2"/>
  <path d="M-11 1l8-8m-8 0 8 8" stroke="#d2a96a" stroke-width="1.4"/>
  <path fill="#e2b765" stroke="#683f29" d="M4 3v-5h6v5ZM10 3v-6h6v6ZM7-2v-5h5v5Z"/>
  <path d="M7 3v-5m6 5v-6m-4 1v-5" stroke="#985231"/>`;

const bell = `<path d="M-12 3l5-5H7l5 5Z" fill="#82583d"/>
  <path fill="#f8daa0" stroke="#804530" d="M-7 0v-21H7V0Z"/>
  <path fill="#704232" d="M-4-11v-6q4-6 8 0v6ZM-2 0v-6q2-3 4 0v6Z"/>
  <g data-bell="">
    <circle cy="-11.6" r="1.5" fill="#ffc55c"/>
    <path fill="#ffb530" d="M-4-12l2-4v-2h4v2l2 4Z"/>
    <path d="M-2-13L-1-17" stroke="#fff5b9" stroke-width="1.2"/>
  </g>
  <path fill="#45777c" stroke="#234556" d="M-10-20l7-9h6l7 9ZM-10-10H10L8-8H-8Z"/>
  <path d="M0-29v-5l7 1-7 2" stroke="#80432c" fill="#f4a138"/>
  <path d="M-7-21l5-7h2l-3 7Z" fill="#6bb297"/>`;

const buildings = {
  warehouse, quay, bell, lock, fort, tower, post, mill,
  village: '<use href="#cottage" transform="translate(-3,-5) scale(.83)"/><use href="#cottage" transform="translate(9,2) scale(.66)"/>',
  cottage: '<use href="#cottage"/><use href="#rocks" x="14" y="2"/>',
};

function landmark(name: string, index: number): keyof typeof buildings {
  if (["Амбар", "База", "Склад"].includes(name)) return "warehouse";
  if (["Якорь", "Гавань", "Причал"].includes(name)) return "quay";
  if (["Яр", "Коса", "Пик"].includes(name)) return "bell";
  if (["Шлюз", "Вход", "Выход", "Мост"].includes(name)) return "lock";
  if (["Крепость", "Каменный", "Рейд"].includes(name)) return "fort";
  if (["Маяк", "Бакен", "Вышка", "Створ"].includes(name)) return "tower";
  if (["Почта", "Пост", "Сторожка"].includes(name)) return "post";
  if (["Луга", "Береста", "Кедр"].includes(name)) return "mill";
  return index % 2 ? "village" : "cottage";
}

export function scenery(level: Level, { point, labels, size }: Layout, series: number, day?: Lighting) {
  const lights: string[] = [];
  const shadow = day ? `<g ${lit(day, "shadow")} fill="#081e3e">${level.ports.map(({ id }) =>
    `<ellipse transform="translate(${point(id)}) scale(${size})" cy="6" rx="35" ry="13"/>`,
  ).join("")}</g>` : "";
  const shoals = level.ports.map(({ id }) => `
    <g transform="translate(${point(id)}) scale(${size})">
      <ellipse rx="64" ry="33" fill="url(#shoal-light)"/>
      <path d="M-57 2q-5-11 21-20m-9 31q17 15 41 14m12 1q29 0 43-15" stroke="#aaf8db" stroke-opacity=".32" fill="none" stroke-width=".8"/>
      <use href="#shoal" fill="url(#reef)" transform="scale(1.29 1.48)" stroke="#a4efda" stroke-width=".6" opacity=".7"/>
      <use href="#shoal" fill="url(#reef)" stroke="#beffe7" stroke-width="1.2"/>
      <path fill="none" stroke="#dcffec" stroke-width="1.4" stroke-linecap="round" d="M-32 6l8 5 3 1m7 2 8 2m27-4 8-3 3-3m-67-7 3-4M0 17h5"/>
    </g>`).join("");
  const foam = `<g data-foam="" opacity=".48">${level.ports.map(({ id }) =>
    `<use href="#wash" transform="translate(${point(id)}) scale(${size})"/>`,
  ).join("")}</g>`;
  const rollers = `<g data-rollers="" opacity=".69">${level.ports.map(({ id }) =>
    `<use href="#shore-roller" transform="translate(${point(id)}) scale(${size})"/>`,
  ).join("")}</g>`;
  const ports = level.ports.map(({ id, name }, i) => {
    const [x, y] = point(id);
    const variant = (i + series) % 3;
    const building = landmark(name, variant);
    if (day) lights.push(lanternAtPort(building, [x, y], size));
    const { width, font } = labels[i];
    return `<g data-port="${id}"><g transform="translate(${x} ${y})">
      <ellipse rx="35" ry="34" fill="transparent"/>
      <g transform="scale(${size})">
        <ellipse rx="33" ry="12" cy="5" fill="#13435a" opacity=".36"/>
        <use data-tip="" data-corona="" href="#port-halo" stroke="#ffdc75" pointer-events="none"/>
        <g data-landing="" opacity="0" fill="none" stroke="#fffcd4" stroke-linecap="round">
          <path d="M-35 0q0 9 15 13m7 2 7 1m17 0q19-3 22-13" stroke-width="2"/>
          <path d="M-41 3q1 4 5 7m-3 3 9 4m57-2 6-2m3-3 4-6M-36-4l-3-4m73 5 3-5"/>
        </g>
        <use href="#shore"/>
        ${coast(variant)}
        ${(series - 1) % 4 === 1 ? '<path d="M-28-1l8-7 13-2 18-2 10 4 5 7-9 2h-24l-9 4-8-2Z" fill="#ebfaff"/>' : ""}
        <use href="#pine" x="${variant === 0 ? 14 : -14}" y="${variant - 4}"/>
        <use href="#pine" transform="translate(${variant === 0 ? -14 : -20},0) scale(.72)"/>
        <use href="#rocks" transform="translate(-17,4) scale(.64)"/>
        ${buildings[building]}
        <path d="M-21 5h3m7 3h4m-15-1h1m25 1h3" stroke="#fffbd1" stroke-linecap="round"/>
      </g>
      <g transform="translate(0,${labels[i].y - y})">
        <path d="M${-width / 2 + 1} ${font * .56}q2 5 6 5h${width - 14}q4 0 6-5Z" fill="#0a293b" opacity=".66"/>
        <path data-tip="" data-marker="" d="M-6 ${-font * .76 + 1}l6-7 6 7Z" fill="#ffefba" stroke="#885028" stroke-width="1"/>
        <rect x="${-width / 2}" y="${-font * .76}" width="${width}" height="${font * 1.52}" rx="6" fill="#083d4e" stroke="#b4e4d4" stroke-width=".7"/>
        <path d="M${-width / 2 + 4} ${-font * .52}h${width - 8}" stroke="#fff5c7" stroke-width=".8" opacity=".33"/>
        <text text-anchor="middle" y="${font * .35}" font-weight="700" font-size="${font}" fill="#fff8dc">${name}</text>
      </g>
      <g data-pennant=""></g>
    </g></g>`;
  }).join("");
  const lamps = day ? `<g ${lit(day, "lamps")} pointer-events="none">${lights.join("")}</g>` : "";
  return { shoals: shoals + foam + rollers + shadow, ports: ports + lamps };
}
