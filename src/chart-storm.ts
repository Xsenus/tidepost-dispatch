import { openWater } from "./chart-fauna.ts";
import { layout, type Layout, type Point, type Track } from "./chart-layout.ts";
import type { Level } from "./core.ts";

export interface StormChart {
  original: Level;
  lane: number;
}

export interface Barrier {
  lane: number;
  label: string;
  track: Track;
  anchor: Point;
  x: number;
  y: number;
  width: number;
}

// A permanent closure has its own marker, never a tide gate. Keep the actual
// curve of the old channel. Prefer its centre over a bend, move the warning
// to one side on a very short reach and tether it to the closed line.
function closure(level: Level, map: Layout, track: Track, { original, lane }: StormChart): Barrier {
  const { a, b } = original.lanes[lane];
  const port = (id: string) => original.ports.find(p => p.id === id)!.name;
  const label = `Пролив «${port(a)}» — «${port(b)}» закрыт на весь рейс`;
  const lanes = map.tracks.flatMap(t => Array.from({ length: 29 }, (_, i) => t.at(i / 28)));
  const tide = map.tracks.filter((_, i) => level.lanes[i].phases.length < level.period);
  const berth = Math.max(1, map.size) * (level.boats.length === 3 ? 32 : 26);
  const middle = track.at(.5);
  let best = Infinity;
  let mark: Barrier = { lane, label, track, anchor: middle, x: middle[0], y: middle[1], width: 12 };
  for (const shift of [0, 15, -15, 27, -27, 40, -40]) {
    for (let step = 0; step <= 34; step++) {
      const t = .5 + (step % 2 ? 1 : -1) * Math.ceil(step / 2) / 50;
      const anchor = track.at(t), p = track.at(t + .002);
      const angle = Math.atan2(p[1] - anchor[1], p[0] - anchor[0]);
      const x = anchor[0] - shift * Math.sin(angle), y = anchor[1] + shift * Math.cos(angle);
      if (x < 22 || x > 478 || y < 48 || y > 240) continue;
      // Reserve an extra margin for the pair of striped channel buoys.
      for (const width of [23, 12]) {
        let cost = Math.abs(t - .5) * 28 + Math.abs(shift) * 2 + (width < 20 ? 15 : 0);
        if (cost >= best) continue;
        const overlap = (u: number, v: number, w: number, h: number) =>
          Math.max(0, Math.min(width + w - Math.abs(x - u), 13 + h - Math.abs(y - v)));
        for (const l of map.labels) {
          const [cx, cy] = l.center;
          cost += 500 * overlap(l.x, l.y, l.width / 2 + 2, l.font * .76 + 2);
          cost += 45 * overlap(cx, cy - 8 * map.size, 28 * map.size, 24 * map.size);
          for (const dx of [-berth, berth]) cost += 18 * overlap(cx + dx, cy - 10, 17, 21);
        }
        for (const gate of tide) cost += 260 * overlap(...gate.buoy, 10, 10);
        if (cost >= best) continue;
        for (const q of lanes) cost += 7 * overlap(...q, 4, 4);
        if (cost < best) {
          best = cost;
          mark = { lane, label, track, anchor, x, y, width };
          if (cost === 0) return mark;
        }
      }
    }
    if (best < 25) break;
  }
  return mark;
}

export function chartLayout(level: Level, storm?: StormChart): Layout {
  // Compute all ports, buoys and tracks once in the original geometry. The
  // simulation's indices after removal correspond to this shorter track list.
  const map: Layout = layout(storm?.original ?? level);
  if (storm) {
    const [track] = map.tracks.splice(storm.lane, 1);
    map.barrier = closure(level, map, track, storm);
  }
  map.pool = openWater(map);
  return map;
}

export function barrierInk({ lane, label, track, anchor, x, y, width }: Barrier) {
  return `<g data-barrier="${lane}" pointer-events="none" stroke-linejoin="round">
    <title>${label}</title>
    <path d="${track.path}" stroke="#3e172a" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="${track.path}" stroke="#ff5845" stroke-width="5.4" fill="none"/>
    <path d="${track.path}" stroke="#fff4ca" stroke-dasharray="6 7" stroke-width="5.4" fill="none"/>
    ${x !== anchor[0] || y !== anchor[1] ? `<path d="M${anchor}L${x},${y}" stroke="#541427" stroke-width="5"/>
      <path d="M${anchor}L${x},${y}" stroke="#ffb66a" stroke-width="2"/>` : ""}
    <g transform="translate(${x},${y})">
      ${width === 23 ? `<defs><g id="hazard-float">
        <path d="M-5 6H5L3 9H-3Z" fill="#ffbb48" stroke="#451f2d"/>
        <path d="M-3 6L-1-5H1L3 6Z" fill="#ff4c31" stroke="#531029" stroke-width="1.2"/>
        <path d="M-2 1H2M-6 9H6" stroke="#fff3cb" stroke-width="2"/>
        <circle r="2.4" cy="-6" fill="#ffcc66" stroke="#781926"/>
        <circle r="1" cy="-6" fill="white"/>
      </g></defs>
      <g data-buoys="">
        <path d="M-17 4Q0 14 17 4" stroke="#3e1f28" stroke-width="3.5" fill="none"/>
        <path d="M-17 4Q0 14 17 4" stroke="#ffcd5d" stroke-width="1.4" fill="none"/>
        <use href="#hazard-float" x="-17"/><use href="#hazard-float" x="17"/>
      </g>` : ""}
      <g data-warning="">
        <path d="M-5-11H5L11-5V5L5 11H-5L-11 5V-5Z" fill="#491429" stroke="#29142e" stroke-width="2.5"/>
        <path d="M-4-10H4L10-4V4L4 10H-4L-10 4V-4Z" fill="#dc3024" stroke="#fff1c5" stroke-width="1.8"/>
        <path d="M-7-4L-3-8H3L7-4Z" fill="#ff6a48"/>
        <path d="M-6-2H6V2H-6Z" fill="#fffadc"/>
      </g>
    </g>
  </g>`;
}
