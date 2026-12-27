import type { Sample } from "./chart-motion.ts";
import type { Layout } from "./chart-layout.ts";

// Reserve the complete animated envelope, including the whale's plume and
// the splash at the far end of a jump. Search in chart units once per map.
export function openWater(map: Layout) {
  const sparse = map.labels.length <= 3 && map.labels.every(l => l.center[1] < 137);
  const blocks: number[][] = [];
  const s = Math.max(1, map.size);
  for (const l of map.labels) {
    blocks.push([l.x, l.center[1] - 9 * s, 54 * s, 32 * s], [l.x, l.y, l.width / 2 + 14, l.font + 6]);
  }
  if (sparse) blocks.push([47, 221, 32, 35], [434, 255, 82, 36], [298, 190, 28, 13]);
  else if (map.stamp !== undefined && !map.barrier) blocks.push([map.stamp - 26, 239, 33, 10]);
  if (map.barrier) blocks.push([map.barrier.x, map.barrier.y, map.barrier.width + 3, 17]);
  for (const t of map.tracks) blocks.push([...t.buoy, 13, 13]);
  const shores = blocks.length;
  const lines = map.barrier ? [...map.tracks, map.barrier.track] : map.tracks;
  for (const line of lines) {
    for (let j = 1; j < 22; j++) {
      const [x, y] = line.at(j / 22);
      blocks.push([x, y - 10 * s, 29 * s, 30 * s]);
    }
  }
  let best = 0, spot;
  for (const padding of [0, 12]) {
    for (let y = 226; y >= 82; y -= 8) {
      for (let x = 30; x < 478; x += 10) {
        let k = Math.min((x - 12) / 32, (488 - x) / 32, (y - 65) / 22,
          ((map.barrier ? 229 : 254) - y) / 22, 1.65);
        for (let i = 0; i < blocks.length && k > best; i++) {
          const b = blocks[i], relief = i >= shores ? padding : 0;
          k = Math.min(k, Math.max((Math.abs(x - b[0]) - b[2] + relief) / 32, (Math.abs(y - b[1]) - b[3] + relief) / 22));
        }
        if (k > best) {
          best = k;
          spot = { x, y, scale: Math.floor(k * 100) / 100 };
          if (k === 1.65) return spot;
        }
      }
    }
    if (best > .85) break;
  }
  return spot;
}

type Pool = NonNullable<ReturnType<typeof openWater>>;

// The travel arc can bow out beyond the ink. Submerge the illustration for
// the swept segment without redirecting boats or changing a single command.
export function nearby(p: Pool, s: number, a: { x: number; y: number }, b = a) {
  return Math.abs((a.x + b.x) / 2 - p.x) <= 32 * p.scale + 21 * s + Math.abs(a.x - b.x) / 2 &&
    Math.abs((a.y + b.y) / 2 - p.y - 11 * s) <= 22 * p.scale + 25 * s + Math.abs(a.y - b.y) / 2;
}

export function dive(pool: Pool, s: number, voyages: Iterable<{ samples: Sample[] }>) {
  let from = 1, to = 0;
  for (const { samples } of voyages) for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (!nearby(pool, s, a, b)) continue;
    from = Math.min(from, a.offset);
    to = Math.max(to, b.offset);
  }
  if (to > from) return [
    { opacity: from ? 1 : 0, offset: Math.max(0, from - .18) },
    { opacity: 0, offset: from }, { opacity: 0, offset: to },
    { opacity: to < 1 ? 1 : 0, offset: Math.min(1, to + .18) },
  ];
}

const deep = "#0b3752", foam = "#c4fbec", pearl = "#fffae1";
const path = (fill: string, d: string) => `<path fill="${fill}" d="${d}"/>`;
const stroke = (color: string, d: string, width = 1.2) =>
  `<path stroke="${color}" d="${d}" fill="none" stroke-width="${width}"/>`;
const eye = (x: number, y: number) =>
  `<circle cx="${x}" cy="${y}" r="1.2" fill="#081731" stroke="${pearl}" stroke-width=".6"/>`;
const bubbles = stroke(foam, "M-18-5h.1M-22 1h.1M17-8h.1M21 4h.1M19-12h.1", 1.8);
const splash = path(foam, "M-21 10Q-17 7-19 3L-15 7-12 2-13 7-9 6-12 10ZM10 10L13 7 16 9 20 4 18 9Z") +
  stroke(pearl, "M-22 1l1 1m8-3v1m32 0 1-1m3 5h1", 1.6);

// Body and articulated detail share a local origin in the middle of the pool.
const animals = [
  ["dolphin",
    path("#083c60", "M-18 6Q-15-2-6-6L-10-11Q-2-12 2-7Q12-8 16-2L21 0Q19 3 14 2Q9 4 5 2L1 7-3 7 0 1Q-9-1-14 6L-20 9-24 7-21 4-24-1Z") +
    path("#64c7ed", "M-17 5Q-10-8-1-5L-7-10-1-8 1-5Q13-7 16-1L20 0 12 1 5-2Q-8-5-17 5Z") +
    path(pearl, "M-10 1Q0-5 11 0L17 2 12 3 1 0ZM-22 11Q-15 4-8 8Q-15 7-18 11Z") +
    path("#17537e", "M-21 10Q-18 6-15 6L-17 3-12 5Q-6 4-5 8L-2 9-6 10Q-12 6-21 10Z") +
    stroke("#defcff", "M-2-5Q5-7 10-5M-15 6Q-11 4-8 6") + eye(12, -2), splash],
  ["whale",
    path("#102e52", "M-17 2Q-11-4 1-5Q24-10 22 3Q20 12-2 9L-18 5Q-23 0-25-6L-19-3-13-9Q-12-3-17 2Z") +
    path("#3f85b4", "M-16 3Q-9-5 9-5Q20-6 21 0L15 3 2 4-5 9-3 4Z") +
    path("#a3dcec", "M-7 0Q0-5 10-4L16-3Q7-3-7 0ZM6 6Q16 6 21 2Q14 10 6 6Z") +
    stroke("#0a3f64", "M11 5l2 2m2-3 1 2") + eye(9, 2),
    path(foam, "M5-5Q5-14-5-13Q-2-20 5-13Q10-22 16-15Q8-16 6-5Z") +
    stroke(pearl, "M-5-16l1-1M-7-11v1M17-13v1M7-18l1-1M3-16l-2-2", 1.7)],
  ["salmon",
    path("#692f3a", "M-23 5L-14 2Q-4-10 2-6Q14-8 20-1Q9 8-3 4L-11 5-19 10Z") +
    path("#ff8950", "M-20 5L-12 2Q-1-10 18-1L5 3-9 2-17 8Z") +
    path("#ffe29b", "M-9 2Q1-2 17-1Q11 5-9 2ZM-5-5L-2-9 4-8Z") +
    path("#ef6233", "M-2 2L4 1-1 6ZM-4 11Q3 5 14 8L18 10Q7 13 0 12L-6 14Z") +
    stroke("#a53922", "M-3-3h.1M1-4h.1M5-3h.1M1-1h.1M9-2l1 4", 1.6) + eye(13, -2), splash],
  ["manta",
    path("#75daed", "M-11 0Q-20-6-26 0Q-19-4-10 2L-2 6 10 3 17 5 13 0 17-5 8-3-3-5Z") +
    path(deep, "M-11 0Q-2-7 12-3L15 0 11 3Q-2 7-11 0Z") + eye(10,-2) + eye(10,2),
    path("#77d3fc","M-9 0Q-1-5 3-17Q15-14 10 0Q14 11 4 17Q0 6-9 0Z") +
    path("#295895","M-9 0Q1-4 4-16Q9-12 9 0Q10 11 4 16Q1 5-9 0Z") +
    stroke(foam,"M2-8h.2M5-12h.1M3-4h.1M1 6h.1M5 10h.1M5 4h.1M7-3v5",1.8)],
  ["turtle",
    path("#064544","M-12-3L-17-8-10-9-6-7Q3-13 9-3Q17-6 19 0Q16 6 10 3Q3 12-6 7L-16 9-12 3-17 0Z") +
    path("#b9e25c","M8-2Q14-6 18 0Q15 5 8 2ZM-12 0Q-11-11 4-8Q14-2 5 7Q-9 12-12 0Z") +
    path("#258767","M-11-1L-8-5-4-6-6-1ZM-5 0L-2-5 4-4 6 0 3 5-2 4ZM-11 0L-7 0-4 6-8 5Z") +
    stroke(pearl,"M-3-7l5 1M-9 5l3 1") + eye(15,-2),
    path("#074d46","M3-7Q7-17 16-17L10-6 7-4ZM4 7Q8 17 16 16L11 6 7 4Z") +
    path("#90cb51","M4-7Q9-14 14-16L8-6ZM5 7Q9 14 14 15L8 6Z") + bubbles],
  ["orca",
    path("#0a1731","M-21 4Q-9-3-6-4L-8-15Q-4-15 2-6Q21-7 22 2Q13 11-11 6L-19 7-24 4-25-3Z") +
    path("#e7fff8","M-16 5Q-8 3-3 4L1 0 3 4Q11 7 21 2Q13 11-14 6ZM8-2Q12-6 17-3Q12 0 8-2Z") +
    path("#17203b","M2 2L7 3Q3 13-4 10Z") +
    stroke("#64c9ec","M-7-13l2 9m7-1q6-2 11 0M-20 3l-4-5") + eye(17,0), splash],
  ["octopus",
    path("#b23e37","M-8 4Q-18-13 0-14Q16-9 6 5L0 8Z") +
    path("#ff8852","M-8 3Q-15-10-3-13Q12-14 8 2L4 6-5 5Z") +
    path("#ffe083","M-9-3Q-9-11-2-11L-6-6ZM-1 1L4 1 3 5-1 5Z") +
    stroke("#9b2836","M-3-6h.1m4-2h.1m3 4h.1M-1 2q1 2 3 0",1.8) + eye(-5,-1)+eye(6,-1),
    stroke("#e3553f","M-8 1Q-16 7-18-1T-24-3M7 2Q15 6 17-4T22-5M-6 5Q-10 14-18 8M5 5Q11 16 17 8M-2 4Q2 16-5 13",3.7) +
    stroke("#ffbf57","M-12 4h.1M-15 4h.1M16 3h.1M18 0h.1M-1 10h.1M10 11h.1",1.9)],
  ["jellyfish",
    path("#786bec","M-13 0Q-10-22 5-14Q14-10 13 1L8 4 3 1-2 4-8 1Z") +
    path("#6af5e6","M-13 0Q-12-14 0-15Q11-15 13 1L7-3 4-1 0-3-6 0-9-2Z") +
    path("#4898cd","M-10-2Q-8-10-2-12L-7-3ZM-4-2Q-4-10 2-12L1-5ZM6-4L5-11 11-3Z") +
    stroke("#ffe4ff","M-7-11Q-3-14 2-13M-10-6l1-2M9-5h.1",1.8) + bubbles,
    stroke("#bfb4fa","M-9 2q-4 5 1 11M-4 3q4 4 0 8t1 5M1 2q-3 4 2 8m4-8q5 4 0 10l-2 4M11 2q4 4 2 8",1.7) +
    stroke("#78ffdc","M-9 12h.1M7 11h.1M-3 16h.1M13 10h.1",2.6)],
];

export function wildlife(region: number, pool: Pool, hidden: boolean) {
  const [name, body, detail] = animals[region];
  const fins = `<g data-fluke="">${detail}</g>`;
  const { x, y, scale } = pool;
  return `<g data-fauna="${name}" aria-hidden="true" pointer-events="none" opacity="${hidden ? 0 : 1}"
    transform="translate(${x} ${y}) scale(${scale})" stroke-linecap="round">
    <defs><g id="drift">${body}</g></defs>
    <ellipse cy="8" rx="23" ry="6" fill="#042a49" opacity=".4"/>
    <g data-swirl="" opacity=".7">${stroke("#95fff0","M-26 5Q-32 11-14 13M-12 14Q9 19 21 12M24 11Q31 8 24 5M-21 15h3M-7 18H3M17 16h3")}</g>
    <g data-drift="">${region === 4 ? fins : ""}<use href="#drift"/>${region !== 4 && detail !== splash ? fins : ""}</g>
    ${detail === splash ? fins : ""}
    ${stroke(foam,"M-22 10h7M13 10h8m3-2h2M-29 6h3")}
  </g>`;
}
