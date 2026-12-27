import { lit, sunlight, type Lighting } from "./chart-light.ts";
import { lanterns } from "./chart-lanterns.ts";
import { coasts } from "./chart-coasts.ts";
import type { Layout } from "./chart-layout.ts";

// The sky has its own shallow perspective. The horizon stays behind the
// northernmost islands while the chart coordinates remain fixed.
const skies = [
  { name: "bay", zenith: "#328acc", sky: "#91dcef", haze: "#fff0af", light: "#fffac5", far: "#68b4c3", cliff: "#31879b", trees: "#155969" },
  { name: "fjord", zenith: "#5068a0", sky: "#b9ceee", haze: "#ffe6d1", light: "#fffcf1", far: "#839ec4", cliff: "#526d98", trees: "#264d72" },
  { name: "shower", zenith: "#7a5671", sky: "#f38359", haze: "#ffd882", light: "#ffed9f", far: "#d27354", cliff: "#8a4b4d", trees: "#53384a" },
  { name: "moon", zenith: "#11183c", sky: "#404885", haze: "#7fa7d0", light: "#fff6cf", far: "#4c6597", cliff: "#2c3c74", trees: "#132252" },
  { name: "lagoon", zenith: "#26afd0", sky: "#7de7d0", haze: "#fff3c7", light: "#fffac7", far: "#57afa0", cliff: "#248376", trees: "#125f56" },
  { name: "aurora", zenith: "#0c163f", sky: "#263a78", haze: "#70f0d3", light: "#d1fff0", far: "#6282c1", cliff: "#2f487c", trees: "#1b335c" },
  { name: "volcano", zenith: "#b33245", sky: "#fc6e35", haze: "#ffb041", light: "#ffe585", far: "#b94e48", cliff: "#703240", trees: "#321e36" },
  { name: "reef", zenith: "#140d39", sky: "#4d307d", haze: "#ba83ec", light: "#acfef9", far: "#67509b", cliff: "#2c215d", trees: "#151738" },
];

const mountain = `<path d="M0 53V25l29-11 18 8 12-6 22 15 30-20 15 9 9-1 17 13 19-6 25 11 18-3 17 8 30 7 42-7 15-10 18 6 31-17 11 4 23-13 21 13 18-5 21 7 29-13 10 4v35Z"/>`;
const ice = `<path fill="#edf7ff" d="M4 24l25-10 18 8-14-2-3 4-6-4ZM85 28l26-17 15 9 9-1 13 11-16-7-5 3-14-9-5 6-4-3ZM327 36l40-15 11 4 23-13 21 13-16-4-6-5-9 7-5-1-7 7-10-3ZM454 29l36-15 10 4v4l-11-3-12 6-1-2Z"/>
  <path fill="#516f9d" d="M111 12l-9 20-11 1 11-11ZM401 13l6 8 29 12-17-1-13-5-10 2Z"/>`;
const islands = `<path d="M0 55V23q8 6 24 4t30 5l9 3q17-6 30-3l10 6 12-1 19 8 18-1 7 3 38 5Zm500 0V21l-22 8-29 2-9 6-15-3-12 7-28-3-13 5-18-1-20 7-20 4Z"/>
  <path opacity=".58" d="M157 54l16-3 8-6 11 2 11-6 10 6 11 1 17 6Zm139 0 11-6 14 1 15 5Z"/>`;
const cape = `<path d="M0 32l18 3 8 6 24 2 10 5 24-1 15 5 18 1 9 3-37 2-14-1-38 4-37-1Zm500 3-17 4-21-1-13 8-28 3-12 4-18 2-6 2 12 2 28-2 36 2 19-2 20 5Z"/>
  <path d="M11 35l4-11 4 13 2-7 4 10 6-13 3 9 3-3 3 11 3-9 4 10 5-7 3 7 3-4 3 9 4-10 4 8 4-6 3 6 3-4 4 5ZM500 39l-9-17-4 13-5-7-4 10-5-16-4 12-3-6-5 15-4-10-4 10-4-4-4 9-5-12-4 10-4-5-4 9-5-7-2 7-5-3-4 6 88 2Z"/>`;
const clouds = `<path d="M0 21l24-3Q40 4 57 15q9-4 16 2l44 4H0Zm106 17 32-4q12-12 25-6 9-16 39-1 12-4 17 6l42 5Z"/>
  <path d="M335 21l34-5q12-11 25-3 24-16 38 1 8-2 15 3l53 4Zm-76 14 24-3q7-7 19-1l24 4Z"/>`;
const stars = `<path d="M39 13v.2M95 11v.2M178 25v.2M202 10v.2M227 34v.2M249 19v.2M298 12v.2M383 26v.2M465 11v.2" stroke="#fff4be" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M85 28l2-6 1 6 6 1-6 1-1 5-2-5-5-1ZM211 22l1-4 1 4 5 1-5 1-1 5-1-5-5-1ZM410 11l1-4 1 4 6 1-6 1-1 5-1-5-5-1Z"/>`;

function weather(region: number) {
  if (region !== 1 && region !== 2) return "";
  const snow = region === 1;
  const marks = snow ? "M19 3v.1M51 11v.1M38 23v.1M72 32v.1M5 41v.1M95 39v.1M48 49v.1M90 17v.1"
    : "M8 11l-4 6M37 35l-5 7M72 16l-3 5M52 3l-4 6M85 44l-5 7M25 24l-3 5";
  return `<defs>
      <pattern id="squall" width="100" height="57" patternUnits="userSpaceOnUse">
        <path d="${marks}" stroke="#f3fcff" stroke-width="${snow ? 2.4 : 1.2}" stroke-linecap="round"/>
      </pattern>
    </defs>
    <g opacity="${snow ? .77 : .46}" fill="url(#squall)">
      <g data-squall="">
        <rect x="-8" y="-14" width="525" height="65"/>
        <rect x="-8" y="51" width="525" height="57" opacity=".47"/>
      </g>
    </g>`;
}

export function skyline(series: number, map: Layout, day: Lighting) {
  const region = (series - 1) % skies.length;
  const { name, zenith, sky, haze, far, cliff, trees } = skies[region];
  const { height, night, homeward } = day;
  const light = homeward ? "#ffefab" : skies[region].light;
  const custom = coasts[region - 4];
  const left = !!custom && (map.title === 21 || (!map.title && series % 16 < 9));
  const r = height * (homeward ? .29 : .245);
  const scale = `scale(1,${height / 54})`;
  return `<g data-atmosphere="${name}" data-daylight="${day.period}" pointer-events="none">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stop-color="${zenith}"/><stop offset=".58" stop-color="${sky}"/><stop offset="1" stop-color="${haze}"/>
      </linearGradient>
      <radialGradient id="solar"><stop stop-color="${light}" stop-opacity=".91"/><stop offset=".37" stop-color="${light}" stop-opacity=".36"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
      <radialGradient id="gleam" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="68" gradientTransform="scale(1,1.9)">
        <stop stop-color="${light}" stop-opacity=".61"/><stop offset="1" stop-color="${light}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="sunpath" x2="0" y2="1"><stop stop-color="${light}" stop-opacity=".85"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></linearGradient>
      <linearGradient id="fog" x2="0" y2="1"><stop stop-color="${homeward ? "#ffbb56" : haze}" stop-opacity=".66"/><stop offset="1" stop-color="${haze}" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="500" height="${height + 1}" fill="url(#sky)"/>
    ${sunlight(day)}
    <g transform="${scale}">
      <g ${lit(day, "stars")} fill="#fff4be">${stars}</g>
    </g>
    <g ${lit(day, "sun")}>
      <ellipse rx="${r * 6.4}" ry="${r * 3}" fill="url(#solar)" opacity="${night ? .38 : 1}"/>
      <g transform="scale(${r / 12})" fill="${light}">
        ${night ? '<path d="M7-10A12 12 0 1 0 10 7 10 10 0 0 1 7-10Z"/>' :
          '<circle r="15" opacity=".2"/><circle r="12"/><path d="M-11 4H11L9 6H-10ZM-7 8H8L5 10H-6Z" fill="#ffd065"/>'}
      </g>
    </g>
    <g transform="${scale}">
      <g ${lit(day, "clouds")}>
        <g data-clouds="" opacity="${night ? .22 : .82}" fill="${light}">${clouds}</g>
      </g>
      <g transform="${left ? 'translate(500,0) scale(-1,1)' : 'translate(0,0)'}">
        <g fill="${far}">${custom?.far ?? mountain}${region === 1 ? ice : ""}</g>
        <g fill="${cliff}">${custom?.cliff ?? islands}</g>
        <path d="M0 53H500" stroke="${light}" stroke-width="1.6"/>
      </g>
    </g>
    <rect y="${height}" width="500" height="${height + 15}" fill="url(#fog)"/>
    <g transform="${scale}">
      <g fill="${trees}">${custom?.trees ?? cape}</g>
      <path d="M11 62h37m19-3h16m10 0h15m15-4h27m7 1h35m196 5h17m24 1h22m8-2h19m-15 4h6" stroke="${light}" opacity=".81"/>
    </g>
    <g ${lit(day, "reflection")}>
      ${homeward ? `<path fill="url(#sunpath)" opacity=".53" d="M-23 0H23L64 124H-67Z"/>
        <path fill="#ffdd80" opacity=".76" d="M-28 0H29L16 2H-10ZM-13 3H35L22 5H-4ZM-25 15H8L-8 16Z"/>` : ""}
      <path fill="url(#gleam)" d="M-68 0H68V130H-68Z"/>
      <path data-glint="" fill="url(#sunpath)" d="M-23 0H24L16 2H-13L-23 0M-14 3h26l10 1-16 1h-20l-10-1ZM-21 7h46l-13 2h-20ZM-33 12h14l4 1 20-2 20 1-7 2H-9ZM-18 17h12l4-1 26 2-16 2h-20ZM-29 25l36-2 11 2-28 2ZM-18 31l39-1 10 2-18 1ZM-40 39l31-2 4 2-25 2ZM0 41h32l-7 3H12ZM-30 52l23-3 5 3 18 1-24 2ZM0 64h27l11 2-29 1ZM-46 78l33-2-9 4ZM4 83h33l-18 2ZM-23 101h30l-6 2Z"/>
    </g>
    ${weather(region)}
    ${homeward ? lanterns(map, day) : ""}
  </g>`;
}
