import { coasts } from "./chart-coasts.ts";

// A miniature travel poster made from vector shapes. Only the local progress
// booleans and expedition number vary. No strings from storage enter the SVG.
const inks = [
  ["#448ebb", "#fbe4a3", "#68b3b9", "#26737d", "#25999c", "#07516a"],
  ["#7775a7", "#ffd084", "#e08b63", "#804755", "#ae6957", "#343b64"],
  ["#849fcc", "#e9f3f3", "#9ebcd0", "#3f638a", "#498ab2", "#163566"],
  ["#191e48", "#8f87ac", "#605e84", "#323154", "#4c6d98", "#142146"],
  ["#3ab6cb", "#fff3c7", "#60baa5", "#258974", "#40c6b1", "#05686d"],
  ["#07133b", "#306482", "#3566a1", "#23416b", "#318d97", "#0b2845"],
  ["#c53c47", "#ffbc55", "#af484e", "#6a3448", "#ac6448", "#381d39"],
  ["#110b39", "#a66bd8", "#644a9c", "#382364", "#57398d", "#0d183e"],
];
const watch = `<path fill="#172f3c" d="M0 73l20-12 15-1 22-8 17 15 45 7-38 5H0Z"/>
  <path d="M21 64v-16h21v14" fill="#ffe7b3"/><path d="M16 49l10-9h16v9" fill="#ad422a"/>
  <path d="M36 61l5-37h13l5 37Z" fill="#fff1c7" stroke="#4b3341" stroke-width="2"/>
  <path d="M40 33h15l2 9H38ZM37 52h21l1 9H36Z" fill="#d54725"/>
  <path d="M39 25V14h17v11Z" fill="#ffb32c" stroke="#3c2f37" stroke-width="2"/>
  <path d="M36 24h23M36 14l12-9 11 9Z" fill="#c83f29" stroke="#392c39" stroke-width="2"/>
  <path d="M53 16l162 13-162-7Z" fill="#fff9b2" opacity=".47"/>`;

export function panorama(index: number, states: boolean[]) {
  const region = index % inks.length;
  const [sky, glow, peaks, cliffs, water, depth] = inks[region];
  const coast = coasts[region - 4];
  // The poster and the main chart may be visible together. Prefix all
  // internal paint and shape references in the miniature.
  const horizon = coast && `<g transform="scale(1.504 1.26)">
    <g fill="${peaks}">${coast.far}</g>
    <g fill="${cliffs}">${coast.cliff}</g>
    <g fill="#163345">${coast.trees}</g>
  </g>`.replace(/(id="|href="#|url\(#)/g, "$1postal-").replaceAll("data-climate=", "data-poster=");
  const moon = region === 3 || region === 5 || region === 7;
  const ice = region === 2;
  const x = [400, 364, 430, 446][region - 4] ?? 189 + (index * 103 + 93) % 340;
  const stops = states.map((_,i) => [76 + 150 * i, 105 + ((index + i) % 2 ? 22 : -7)]);
  const course = stops.map(([px,py], i) => i ?
    `C${px - 75} ${stops[i-1][1]},${px - 75} ${py},${px} ${py}` : `M${px} ${py}`).join("");
  const light = moon ? '<path d="M4-20a21 21 0 1 0 14 34A20 20 0 0 1 4-20"/>' : '<circle r="21"/>';
  return `<svg viewBox="0 0 752 164" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="postal-horizon" x2="0" y2="1">
        <stop stop-color="${sky}"/><stop offset=".42" stop-color="${glow}"/>
        <stop offset=".43" stop-color="${water}"/><stop offset="1" stop-color="${depth}"/>
      </linearGradient>
      <pattern id="postal-wave" width="135" height="28" patternUnits="userSpaceOnUse">
        <path d="M1 18q4 4 9 0t9 0M41 5h21m6 0h5m16 10h28m-11 5h10" stroke="#dbf1be" stroke-width="1.4" opacity=".48" fill="none"/>
      </pattern>
    </defs>
    <rect width="752" height="164" fill="url(#postal-horizon)"/>
    <g transform="translate(${x} 37)" fill="#fff5c4">
      <circle r="40" opacity=".11"/><circle r="29" opacity=".22"/>${light}
      <path opacity=".7" d="M-32 33h68L3 36l21 2-54 3 12-3 10-1ZM-16 44l37 1-30 2ZM-22 51l35-2 7 2-34 2Z"/>
    </g>
    ${horizon ?? `<path fill="${peaks}" d="M0 66V43L80 15l48 23 37-17 69 26 44-14 87 31 45-11 30 9 64-20 23 5 59-34 58 27 56-17 52 24v19Z"/>
    ${ice ? '<path fill="#fffded" d="M53 25l27-10 28 13-29-5-5 5-9-5ZM134 35l31-14 39 15-39-5-5 5-7-6ZM546 36l40-23 37 17-33-6-9 5-4-5ZM686 27l14-4 31 14-30-7-5 2Z"/>' : ""}
    <path fill="${cliffs}" d="M0 68V30l30 17 43-4 24 10 62-7 45 15 35-3 37 10ZM421 68l85-13 22 4 39-12 26 5 16-4 27-10 18 5 45-14 59-11v50Z"/>
    <path fill="#123d4a" d="M752 73l-62-4-11 2-67-2 38-5 9-13 4 9 5-21 6 20 4-10 4 9 12-29 7 22 7-32 7 25 9-20 4 16 11-23 7 18 6-13Z"/>`}
    ${watch}
    ${coast ? "" : '<path d="M184 19q11-3 15 4 4-8 13-7m10 12q8-4 13 2 1-6 9-7m255 9q10-2 13 4 2-7 11-7" stroke="#fffada" stroke-width="2.7" fill="none"/>'}
    <rect y="70" width="752" height="94" fill="url(#postal-wave)"/>
    <path d="${course}" fill="none" stroke="#043d4c" stroke-width="6" opacity=".65"/>
    <path class="sea-course" d="${course}" fill="none" stroke="#ffdf8e" stroke-width="3" stroke-dasharray="7 5"/>
    ${stops.map(([px,py],i) => `<g transform="translate(${px} ${py})">
      <ellipse rx="35" ry="13" cy="9" fill="#032d48" opacity=".46"/>
      <ellipse rx="31" ry="11" cy="7" fill="none" stroke="#b3ecd6" stroke-width="1.4"/>
      <circle r="24" fill="#123b4a" stroke="#ffe4a9" stroke-width="2"/>
      <circle r="20" fill="${states[i] ? "#11715c" : "#ffedbc"}"/>
      ${states[i] ? '<path class="finish-mark" d="M-10 0l7 7L11-8" fill="none" stroke="#fff6db" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' :
        `<text y="9" text-anchor="middle" font-family="Georgia,serif" font-size="27" font-weight="bold" fill="#6f311e">${i+1}</text>`}
    </g>`).join("")}
  </svg>`;
}
