import { simulate, type Level, type Plan, type Run } from "./core.ts";
import type { BoatPose, Layout, Point } from "./chart-layout.ts";

export interface Leg {
  from: string;
  to: string;
  tick: number;
  lane: number;
}

// Use accepted simultaneous departures only. A conflict or missed deadline
// stops the trace for every boat, including a valid command in the same row.
export function itinerary(level: Level, plan?: Plan, active?: string, full?: Run): Leg[] {
  if (!active || !plan?.[active]?.some(Boolean)) return [];
  const { frames } = full ?? simulate(level, plan);
  const legs: Leg[] = [];
  for (let i = 0; i + 1 < frames.length; i++) {
    const frame = frames[i];
    const to = plan[active][frame.tick];
    if (!to) continue;
    const from = frame.hulls.find(h => h.id === active)!.port;
    const lane = level.lanes.findIndex(({ a, b }) =>
      (from === a && to === b) || (from === b && to === a),
    );
    legs.push({ from, to, tick: frame.tick, lane });
  }
  return legs;
}

export function chartLabel(level: Level, tick: number, legs: Leg[], active?: string) {
  const title = "Схема островов и лодок на такте " + tick;
  if (!legs.length) return title;
  const port = (id: string) => level.ports.find(p => p.id === id)!.name;
  return title + ". Маршрут лодки " + active + ". " + legs.map(({ tick, from, to }) =>
    `Такт ${tick}, из порта «${port(from)}» в порт «${port(to)}»`,
  ).join(". ");
}

// One direction sign per traversed lane. Preserve the tide symbol, even on
// a planned leg whose departure window hasn't opened yet.
export function arrows(level: Level, map: Layout, fleet: BoatPose[], legs: Leg[]) {
  if (!legs.length) return "";
  const occupied: Point[] = [];
  if (map.barrier) {
    const { x, y, width } = map.barrier;
    occupied.push([x, y], [x - width + 8, y], [x + width - 8, y]);
  }
  for (const [i, lane] of level.lanes.entries())
    if (lane.phases.length !== level.period) occupied.push(map.tracks[i].buoy);

  let marks = "";
  for (const index of new Set(legs.map(l => l.lane))) {
    const { at } = map.tracks[index];
    const traversals = legs.filter(l => l.lane === index);
    const first = traversals[0];
    const both = traversals.some(l => l.to !== first.to);
    const direction = level.lanes[index].a === first.from ? 1 : -1;
    let best = Infinity, x = 0, y = 0, angle = 0;
    // Prefer the lane centre. In a very short gap between a buoy and a
    // nameplate the chevron may sit just beside the line.
    for (const side of [0, 9, -9, 15, -15]) {
      for (let step = -1; step <= 26; step++) {
        // Start past the centre to leave mid-channel intersections visible.
        const offset = step < 0 ? .11 : (step % 2 ? -1 : 1) * Math.ceil(step / 2) / 40;
        const t = .5 + direction * offset;
        const [cx, cy] = at(t);
        const [u, v] = at(t - direction * .01);
        const [p, q] = at(t + direction * .01);
        const heading = Math.atan2(q - v, p - u);
        const px = cx - side * Math.sin(heading), py = cy + side * Math.cos(heading);
        if (px < 19 || px > 481 || py < 20 || py > 245) continue;
        let cost = Math.abs(side) / 4;
        for (const [a, b] of occupied)
          cost += Math.max(0, 18 - Math.hypot(a - px, b - py));
        for (const boat of fleet)
          cost += Math.max(0, 17 * Math.max(1, map.size) + 7 - Math.hypot(boat.x - px, boat.y - 9 - py));
        for (const label of map.labels) {
          const dx = Math.abs(px - label.x);
          cost += Math.max(0, 10 - Math.max(dx - label.width / 2, Math.abs(py - label.y) - label.font * .76));
          cost += Math.max(0, 34 * map.size + 5 - Math.hypot(dx, py - label.center[1]));
        }
        if (cost < best) {
          best = cost;
          x = px;
          y = py;
          angle = heading * 180 / Math.PI;
          if (!cost) break;
        }
      }
      if (best < 2) break;
    }
    occupied.push([x, y]);
    const shape = both ? "M-2-6L-9 0-2 6M2-6L9 0 2 6" : "M-4-6L4 0-4 6";
    marks += `<g data-course="${index}" data-from="${first.from}" data-to="${first.to}"
      transform="translate(${x},${y}) rotate(${angle})" stroke-linejoin="round">
      <path d="${shape}" stroke="#402c29" stroke-width="6.5"/>
      <path d="${shape}" stroke="#fff5ca" stroke-width="3.3"/>
    </g>`;
  }
  return marks;
}
