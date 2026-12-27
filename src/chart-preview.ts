import type { Level } from "./core.ts";
import type { BoatPose, Layout, Point } from "./chart-layout.ts";

interface Box { x: number; y: number; w: number; h: number }
const intersects = (a: Box, b: Box, gap = 2) =>
  Math.abs(a.x - b.x) < a.w + b.w + gap && Math.abs(a.y - b.y) < a.h + b.h + gap;
const inside = ({ x, y, w, h }: Box) =>
  x >= w + 10 && x <= 490 - w && y >= h + 10 && y <= 255 - h;

// Half extents in viewBox units. Use chart geometry, never DOM text metrics
// or client rectangles, so hovering does not force a layout pass.
function obstacles(level: Level, map: Layout, fleet: BoatPose[]) {
  const s = Math.max(1, map.size);
  const boxes: Box[] = map.labels.map(l => ({ x: l.x, y: l.y, w: l.width / 2, h: l.font * .76 }));
  if (map.barrier) {
    const { x, y, width } = map.barrier;
    boxes.push({ x, y, w: width, h: 13 });
  }
  for (const [i, track] of map.tracks.entries()) {
    if (level.lanes[i].phases.length === level.period) continue;
    const [x, y] = track.buoy;
    boxes.push({ x, y, w: 9, h: 9 });
  }
  for (const { x, y } of fleet) boxes.push({ x, y: y - 12 * s, w: 18 * s, h: 23 * s });
  if (map.title !== undefined) boxes.push({ x: map.title + 64, y: 24, w: 72, h: 11 });
  if (map.stamp !== undefined) boxes.push({ x: map.stamp - 26, y: 239, w: 29, h: 8 });
  if (level.ports.length <= 3 && map.labels.every(l => l.center[1] < 137))
    boxes.push({ x: 47, y: 222, w: 29, h: 34 });
  return boxes;
}

export function pennant(level: Level, map: Layout, fleet: BoatPose[], goal: string) {
  const label = map.labels[level.ports.findIndex(p => p.id === goal)];
  if (!label) return;
  const blocks = obstacles(level, map, fleet);
  const side = label.width / 2 + 11;
  const up = label.font * .76 + 13;
  const spots: Point[] = [
    [side, 0], [-side, 0], [side, -7], [-side, -7],
    [side, 7], [-side, 7], [0, up], [-14, up], [14, up],
    [side - 3, -up], [-side + 3, -up], [side - 8, -up], [-side + 8, -up], [side - 7, up], [-side + 7, up],
  ];
  for (const [dx, dy] of spots) {
    const mark = { x: label.x + dx, y: label.y + dy, w: 10, h: 11 };
    if (inside(mark) && !blocks.some(b => intersects(mark, b, 1))) return mark;
  }
}

export function flagInk(box?: Box) {
  if (!box) return "";
  return `<g transform="translate(${box.x},${box.y})">
    <path d="M-9-6Q-9-10-5-10H5Q9-10 9-6V5L0 10-9 5Z" fill="#a53629" stroke="#ffdb8f" stroke-width="1.6"/>
    <path d="M-7-6L-5-8H6V2L0 6-7 3Z" fill="#d94b31"/>
    <path d="M-3-5.4V5.4" stroke="#fff4c9" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M-3-5Q0-7 2-5L6-5 4-2 6 1Q2 2 0 0L-3 1Z" fill="#fff7cd"/>
  </g>`;
}

// Try nearby free water first, then a grid for the most crowded archipelagos.
// Prefer a slightly longer distance to covering a navigable channel.
function arrivalPosition(map: Layout, destination: number, blocks: Box[], trace: Point[]) {
  const label = map.labels[destination];
  const w = 41, h = 12, side = label.width / 2 + w + 5, below = label.font * .76 + h + 4;
  const [x, y] = label.center;
  const sites: Point[] = [
    [x, label.y + below], [x + side, label.y], [x - side, label.y],
    [x + w, label.y + below], [x - w, label.y + below],
    [x + side, y + 2], [x - side, y + 2],
    [x, y - 39 * map.size - h - 4],
    [x + side, y - 34], [x - side, y - 34],
  ];
  let best: Box | undefined, cost = Infinity;
  const consider = (px: number, py: number, rank: number) => {
    const box = { x: Math.round(px), y: Math.round(py), w, h };
    if (!inside(box) || blocks.some(b => intersects(box, b))) return;
    let score = rank;
    for (const [tx, ty] of trace)
      if (Math.abs(tx - box.x) < w + 4 && Math.abs(ty - box.y) < h + 4) score += 18;
    if (score < cost) { cost = score; best = box; }
  };
  sites.forEach(([u, v], i) => consider(u, v, i * 3));
  if (cost > 24) {
    for (let v = 23; v <= 243; v += 11) {
      for (let u = 52; u <= 448; u += 22) {
        const rank = 24 + Math.hypot(u - x, v - label.y) / 4;
        if (rank < cost) consider(u, v, rank);
      }
    }
  }
  return best;
}

export function coursePreview(level: Level, map: Layout, fleet: BoatPose[], tick: number,
  active: string, destination: string, goalFlag?: Box) {
  const from = fleet.find(p => p.hull.id === active)?.hull.port;
  if (!from) return;
  const i = level.lanes.findIndex(l =>
    (l.a === from && l.b === destination) || (l.a === destination && l.b === from));
  if (i < 0) return;
  const track = map.tracks[i], lane = level.lanes[i];
  const eta = tick + lane.length;
  const port = level.ports.findIndex(p => p.id === destination);
  const blocks = obstacles(level, map, fleet);
  if (goalFlag) blocks.push(goalFlag);
  for (const { center: [x, y] } of map.labels)
    blocks.push({ x, y: y - 11 * map.size, w: 29 * map.size, h: 26 * map.size });
  const trace: Point[] = [];
  for (const line of map.tracks) {
    for (let j = 1; j < 12; j++) trace.push(line.at(j / 12));
  }
  const badge = arrivalPosition(map, port, blocks, trace);
  const at = (t: number) => track.at(lane.a === from ? t : 1 - t);
  const transform = (t: number) => {
    const [x, y] = at(t), [u, v] = at(t - .002), [p, q] = at(t + .002);
    return { x, y, angle: Math.atan2(q - v, p - u) * 180 / Math.PI };
  };
  // Leave room for tide symbols on very short reaches. A chevron may
  // ride along the side of the line, in the same way as the itinerary.
  const path: ReturnType<typeof transform>[] = [];
  for (const side of [0, 9, -9, 15, -15]) {
    const offset = (t: number, amount: number) => {
      const p = transform(t);
      const heading = p.angle * Math.PI / 180;
      p.x -= Math.sin(heading) * amount;
      p.y += Math.cos(heading) * amount;
      return p;
    };
    const stop = [.62, .56, .68, .5, .44, .38, .32, .74, .26, .8, .2].find(t => {
      const { x, y } = offset(t, side);
      const box = { x, y, w: 8, h: 8 };
      return inside(box) && !blocks.some(b => intersects(box, b, 0)) && !(badge && intersects(box, badge));
    });
    if (stop === undefined) continue;
    for (let j = 0; j < 10; j++) {
      const p = offset(.1 + (stop - .1) * j / 9, side * j / 9);
      // Avoid an artificial full spin across the ±180° seam.
      if (j) p.angle += Math.round((path[j - 1].angle - p.angle) / 360) * 360;
      path.push(p);
    }
    break;
  }
  return { eta, lane: i, stroke: track.path, badge, path, heading: transform(.5).angle,
    reversed: lane.b === from, name: level.ports[port].name };
}

type Preview = NonNullable<ReturnType<typeof coursePreview>>;

export function previewInk({ stroke, path, eta, badge, heading }: Preview) {
  const end = path.at(-1);
  const channel = `<path d="${stroke}" fill="none" stroke="#05435a" stroke-width="14"/>
    <path d="${stroke}" fill="none" stroke="#ffce4c" stroke-width="11" pathLength="1" stroke-dasharray="1 1"/>`;
  const arrow = end ? `<g data-runner="" transform="translate(${end.x},${end.y}) rotate(${end.angle})">
    <path d="M-9-8L7 0-9 8-5 0Z" fill="#fff8cc" stroke="#083949" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M-6-5L4 0-6 5-3 0Z" fill="#f4952c"/>
  </g>` : "";
  const label = badge ? `<g data-arrival="${eta}" transform="translate(${badge.x},${badge.y})">
    <rect x="-40" y="-11" width="80" height="22" rx="11" fill="#073549" stroke="#ffdc75" stroke-width="1.8"/>
    <g transform="translate(-26,0)">
      <circle r="7" fill="#ffdb70"/>
      ${end ? '<path d="M0-4V0L3 2" stroke="#14364a" fill="none" stroke-width="1.8" stroke-linecap="round"/>'
        : `<path data-compass="" transform="rotate(${heading})" d="M-5-4L5 0-5 4-3 0Z" fill="#14364a"/>`}
    </g>
    <text x="9" y="4.9" text-anchor="middle" font-size="13.5" font-weight="750" fill="#fff6d5">Такт ${eta}</text>
  </g>` : "";
  return { channel, arrow, label };
}
