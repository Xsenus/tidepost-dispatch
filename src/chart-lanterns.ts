import { lit, type Lighting } from "./chart-light.ts";
import type { Layout, Point } from "./chart-layout.ts";

// Paper shades in two planes. A distant lamp is only a spark, while a near
// one has folded ribs, a small burner, an open mouth and two silk ribbons.
const paper = `<defs>
  <linearGradient id="paper" x2="0" y2="1">
    <stop stop-color="#bd3444"/><stop offset=".25" stop-color="#ff6339"/>
    <stop offset=".64" stop-color="#ffba32"/><stop offset="1" stop-color="#ffea75"/>
  </linearGradient>
  <g id="flying-lamp">
    <circle r="19" fill="url(#oil-light)"/>
    <path d="M-5-7Q0-10 5-7L6-2 4 6Q0 8-4 6L-6-2Z" stroke="#83233d" stroke-width="1.2" fill="url(#paper)"/>
    <path d="M-4-6Q0-8 4-6M-4-4Q-5 0-3 4M3-6Q5-2 3 4" fill="none" stroke="#fff39c" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M-3 5Q0-4 3 5L0 7Z" fill="#fffcd6"/>
    <path d="M-3 6Q0 7 3 6" stroke="#922333" stroke-width="1.6" fill="none"/>
    <path d="M-2 7Q-2 9 1 11M2 7L0 9" stroke="#ffb644" stroke-width="1.2" fill="none"/>
    <path d="M-8 6h.1M8 1h.1M5-10h.1" stroke="#ffef9f" stroke-width="1.35" stroke-linecap="round"/>
  </g>
  <g id="sky-ember">
    <circle r="7.5" fill="url(#oil-light)"/>
    <path d="M-2-3L1-4 2-1 1 2H-2Z" fill="#ffad37" stroke="#f96332" stroke-width=".7"/>
    <path d="M-1-1H1L0 2Z" fill="#fffdda"/>
  </g>
</defs>`;

// The complete ascent stays behind the skyline and never crosses the chart
// title. Prefer gaps between the northernmost ports for the larger lanterns.
export function lanterns(map: Layout, day: Lighting) {
  const clear = (x: number, y: number, padding: number) =>
    (map.title === undefined || x < map.title - padding || x > map.title + 140 + padding || y > 58) &&
    map.labels.every(l => Math.abs(x - l.x) > 43 + padding || y < l.center[1] - 32 - padding);
  const near: Point[] = [];
  for (const [x, y] of [[35, 42], [122, 57], [207, 39], [302, 52], [391, 41], [475, 54]]) {
    const offset = [0, -20, 20, -37, 37].find(dx => {
      const u = x + dx;
      return u >= 22 && u <= 484 && near.every(([p]) => Math.abs(p - u) >= 46) && clear(u, y, 10);
    });
    if (offset !== undefined) near.push([x + offset, y]);
  }
  // One particularly tight northern passage can still take a second lamp
  // higher in the sky. Keep the entire final silhouette inside the chart.
  if (near.length < 2) {
    for (const x of [121, 158, 345, 276, 73, 438]) {
      if (clear(x, 34, 8) && near.every(([u]) => Math.abs(u - x) >= 46)) {
        near.push([x, 34]);
        break;
      }
    }
  }
  const far: Point[] = [[19, 23], [70, 40], [94, 17], [161, 35], [197, 22], [241, 50],
    [264, 24], [322, 37], [344, 16], [375, 29], [434, 35], [447, 17], [487, 28]];
  return `<g data-lanterns="">
    ${paper}
    <g ${lit(day, "far")}>
      ${far.filter(([x, y]) => clear(x, y, 4) && near.every(([p, q]) =>
        Math.abs(p - x) > 13 || q < y - 13 || q > y + 25)).map(([x, y], i) =>
        `<use href="#sky-ember" transform="translate(${x} ${y}) scale(${i % 2 ? .73 : 1.15})"/>`).join("")}
    </g>
    <g ${lit(day, "near")}>
      ${near.map(([x, y], i) =>
        `<use href="#flying-lamp" transform="translate(${x} ${y}) rotate(${i % 2 ? 7 : -8}) scale(${i % 3 === 1 ? .84 : 1.08})"/>`).join("")}
    </g>
  </g>`;
}

const windows = {
  tower: `<circle cx="1" cy="-29" r="15" fill="url(#oil-light)"/>
    <path d="M-2-31H5V-27H-2ZM0-11H2V-8H0Z"/>`,
  post: '<path d="M7-8H9V-5H7ZM-5-3H-1V0H-5Z"/>',
  mill: '<path d="M-4-9H-2V-7H-4ZM4-9H7V-7H4ZM1-4H3V0H1Z"/>',
  lock: '<path d="M-10-12H-8V-8H-10ZM8-12H10V-8H8Z"/>',
  fort: '<path d="M-10-14H-8V-10H-10ZM8-14H10V-10H8ZM-2 1V-4Q0-6 2-4V1Z"/>',
  quay: '<circle cy="-12" r="2.1"/><path d="M-6-3Q0-11 6-3L5-6Q0-12-5-6Z"/>',
  warehouse: '<path d="M2-8H4V-5H2ZM6-8H8V-5H6ZM10-8H12V-5H10Z"/>',
  bell: '<path d="M-2 0V-4Q0-7 2-4V0Z"/><circle cy="-15" r="2.1"/>',
  village: '<path d="M-6-16H-4V-13H-6ZM6-6H8V-4H6ZM14-3H16V0H14Z"/>',
  cottage: '<path d="M-4-13H-1V-10H-4ZM8-8H10V-4H8ZM-4-6H-1V0H-4Z"/>',
};

export function lanternAtPort(id: keyof typeof windows, [x, y]: Point, scale: number) {
  return `<g data-windows="${id}" transform="translate(${x} ${y}) scale(${scale})" fill="#fff996">
    <ellipse cy="-8" rx="18" ry="14" fill="url(#oil-light)" opacity=".63"/>
    ${windows[id]}
    <circle cx="-26" cy="-5" r="8" fill="url(#oil-light)"/>
    <path d="M-27-6h2v2h-2Z" fill="#fffce2"/>
    <path d="M-30 11h7m-5 2h3" fill="none" stroke="#ffdc68" stroke-width="1.3" stroke-linecap="round"/>
    <use href="#quay-lamp" x="21" y="-1"/>
    <path fill="#ffcc55" d="M16 8L25 7 22 9 13 10ZM18 11h7l-6 1Z"/>
  </g>`;
}
