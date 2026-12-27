import type { Barrier } from "./chart-storm.ts";
import type { Frame, Hull, Level } from "./core.ts";

export type Point = [number, number];
export interface Track {
  path: string;
  at: (t: number) => Point;
  buoy: Point;
}

const limit = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const distance = ([x, y]: Point, [u, v]: Point) => Math.hypot(x - u, y - v);
const rounded = (v: number) => Math.round(v * 100) / 100;

// Resolve tight pairs once, independent of the current boats and tide. Include
// the label below and space for a moored boat above each island.
function places(l: Level, size: number) {
  const xs = (x: number) => limit(x, size > 1.2 ? 70 : 56, size > 1.2 ? 430 : 444);
  const ys = (y: number) => limit(y, size > 1.2 ? 72 : 60, size > 1.2 ? 195 : 209);
  const points = l.ports.map(({ xy: [x, y] }): Point => [xs(x * 5), ys(y * 2.65)]);
  const w = 94 * size, h = 80 * size;
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    for (const [i, p] of points.entries()) {
      for (const q of points.slice(i + 1)) {
        const dx = Math.abs(p[0] - q[0]), dy = Math.abs(p[1] - q[1]);
        if (dx >= w - 0.1 || dy >= h - 0.1) continue;
        moved = true;
        if (dx / w > dy / h) {
          const d = Math.sign(p[0] - q[0]) * (w - dx) * 0.65;
          p[0] = xs(p[0] + d);
          q[0] = xs(q[0] - d);
        } else {
          const d = (p[1] > q[1] ? 1 : -1) * (h - dy) * 0.65;
          p[1] = ys(p[1] + d);
          q[1] = ys(q[1] - d);
        }
      }
    }
    if (!moved) break;
  }
  const ports = new Map(l.ports.map(({ id }, i) => [id, points[i].map(rounded) as Point]));
  return (id: string) => ports.get(id)!;
}

interface Obstacle {
  center: Point;
  y: number;
  width: number;
  font: number;
}

// A straight line can run through another island (TP-0169). Try progressively
// wider bends, shifting the control point along the channel only if needed.
// Use the same quadratic for the ink and for each intermediate animation frame.
function course(a: Point, b: Point, others: Obstacle[], size: number, ticks: number) {
  const [x, y] = a, dx = b[0] - x, dy = b[1] - y;
  const length = Math.hypot(dx, dy) || 1;
  const tight = (length < 100 * size && Math.abs(dx) < 65 * size) ||
    (ticks >= 2 && length < 54 * ticks);
  let bestScore = Infinity, control: Point = a;
  const bends = [0, 14, -14, 28, -28, 44, -44, 62, -62, 84, -84, 104, -104];
  for (const shift of [0, .35, -.35, .6, -.6]) {
    if (shift && bestScore < 150) break;
    for (const bow of bends) {
      // A short north–south leg needs room beside the upper nameplate.
      if (tight && Math.abs(bow) < 42) continue;
      const u = x + dx * (.5 + shift) - (2 * bow * dy) / length;
      const v = y + dy * (.5 + shift) + (2 * bow * dx) / length;
      const cost = Math.abs(bow) + 40 * Math.abs(shift);
      let score = cost;
      for (let i = 1; i < 36; i++) {
        const t = i / 36, k = 2 * t * (1 - t);
        const px = x + t * dx + k * (u - x - dx / 2);
        const py = y + t * dy + k * (v - y - dy / 2);
        if (px < 28 || px > 472 || py < 44 || py > 235) score += 1000;
        for (const { center: [cx, cy], y: labelY, width, font } of others) {
          const gap = Math.max(Math.abs(px - cx) - 38 * size, Math.abs(py - cy - 9 * size) - 39 * size);
          score += 6 * Math.max(0, -gap);
          const labelGap = Math.max(Math.abs(px - cx) - width / 2, Math.abs(py - labelY) - font * .76);
          score += 200 * Math.max(0, 4 - labelGap, -gap - 8 * size);
        }
        if (score >= bestScore) break;
      }
      if (score < bestScore) {
        bestScore = score;
        control = [u, v];
        if (score === cost) break;
      }
    }
  }
  const [u, v] = control;
  function at(t: number): Point {
    const k = 2 * t * (1 - t);
    return [x + t * dx + k * (u - x - dx / 2), y + t * dy + k * (v - y - dy / 2)];
  }
  const straight = u === x + dx / 2 && v === y + dy / 2;
  return { at, path: straight ? `M${a}L${b}` : `M${a}Q${control.map(rounded)} ${b}` };
}

export function layout(level: Level) {
  const size = level.ports.length <= 3 ? 1.38 : level.ports.length === 4 ? 1.06 : 0.89;
  const point = places(level, size);
  const islands = level.ports.map(p => point(p.id));
  const font = size > 1.2 ? 17 : size > 1 ? 15 : 14;
  const labels = level.ports.map(({ name }, i) => ({
    center: islands[i], x: islands[i][0], y: islands[i][1] + Math.round(17 * size + font * .85),
    width: Math.min(96, Math.round((name.length * .67 + .9) * font)), font,
  }));
  const courses = level.lanes.map(({ a, b, length }) => course(
    point(a), point(b), labels.filter(p => p.center !== point(a) && p.center !== point(b)), size, length,
  ));
  const samples = courses.map(({ at }) => Array.from({ length: 11 }, (_, i) => at(i / 10)));
  const top = islands.filter(([, y]) => y < 78);
  for (const points of samples) top.push(...points.filter(([, y]) => y < 78));
  const title = [21, 179, 333].find(x =>
    top.every(([u]) => u + 48 < x || u - 48 > x + 145),
  );
  const stamp = [477, 267, 62].find(x =>
    islands.every(([u, v]) => v <= 196 || u + 46 < x - 53 || u - 46 > x),
  );

  // Avoid putting two gate crosses on top of each other at an intersection.
  const marks: Point[] = [];
  const tracks: Track[] = courses.map((line, index) => {
    let best = -Infinity, buoy = line.at(0.5);
    if (level.lanes[index].phases.length !== level.period) {
      const nearby = samples.filter((_, i) => i !== index).flat();
      for (const t of [0.5, 0.41, 0.59, 0.32, 0.68, 0.23, 0.77, 0.46, 0.54, 0.36, 0.64, 0.27, 0.73, 0.18, 0.82]) {
        const p = line.at(t);
        let score = 0;
        for (const q of marks) score -= 40 * Math.max(0, 23 - distance(p, q));
        for (const { x, y, width } of labels) {
          const gap = Math.max(Math.abs(p[0] - x) - width / 2, Math.abs(p[1] - y) - font * .76);
          score -= 50 * Math.max(0, 10 - gap);
        }
        for (const q of nearby) score -= Math.max(0, 15 - distance(p, q));
        for (const [x, y] of islands)
          score -= 12 * Math.max(0, 37 * size + 9 - distance(p, [x, y + 6]));
        if (score > best) {
          best = score;
          buoy = p;
          if (score === 0) break;
        }
      }
      marks.push(buoy);
    }
    return { ...line, buoy };
  });
  return { size, point, labels, tracks, title, stamp };
}
export type Layout = ReturnType<typeof layout> & { barrier?: Barrier; pool?: { x: number; y: number; scale: number } };

export interface BoatPose {
  hull: Hull;
  x: number;
  y: number;
  reverse: boolean;
  mail?: Point;
}

export function poses(level: Level, map: Layout, frame: Frame, previous: BoatPose[] = []): BoatPose[] {
  const fleet: BoatPose[] = [];
  const scale = Math.max(1, map.size);
  // A berth remains reserved while its occupant is waiting. In particular,
  // delivering to a relay must not send an idle boat sliding across the island.
  const spacing = (level.boats.length === 3 ? 32 : 26) * scale;
  for (const hull of frame.hulls) {
    const docked = previous.find(p => p.hull.id === hull.id && hull.port && p.hull.port === hull.port);
    if (docked) fleet.push({ ...docked, hull });
  }
  for (const hull of frame.hulls) {
    if (!hull.port || fleet.some(p => p.hull === hull)) continue;
    const [x, y] = map.point(hull.port);
    const from = previous.find(p => p.hull.id === hull.id);
    const receiver = level.boats.find(b => b.id === hull.id)!.from;
    const prefer = from ? (from.x < x ? -1 : 1) : receiver || x >= 250 ? 1 : -1;
    const free = [prefer, -prefer, 0].filter(n =>
      !fleet.some(p => p.hull.port === hull.port && p.x === x + n * spacing));
    const side = free.find(n => !fleet.some(p =>
      Math.abs(p.x - x - n * spacing) < 30 * scale && Math.abs(p.y - y) < 32 * scale)) ?? free[0];
    fleet.push({ hull, x: x + side * spacing, y: y + (side ? 2 : -6), reverse: side > 0 });
  }
  // Independent lanes may cross on exactly the same tick (TP-0217). Prefer
  // nearby positions along this same lane before separating the hulls sideways.
  for (const hull of frame.hulls) {
    if (hull.port) continue;
    const { a, b, length } = level.lanes[hull.lane];
    const remaining = (hull.eta - frame.tick) / length;
    const t = a === hull.dest ? remaining : 1 - remaining;
    const { at } = map.tracks[hull.lane];
    const [cx, cy] = at(t);
    let best = Infinity, x = cx, y = cy;
    for (const delta of [0, .04, -.04, .08, -.08, .12, -.12, .16, -.16]) {
      const [u, v] = at(t + delta);
      for (const dy of [4, 12, -6, 20, -15, 30, -26, 40, -36]) {
        const py = v + dy;
        if (u < 25 || u > 475 || py < 37 * scale || py > 246) continue;
        let score = Math.hypot(cx - u, cy - v) + Math.abs(dy - 4);
        for (const label of map.labels) {
          const gap = Math.max(Math.abs(u - label.x) - label.width / 2 - 14 * scale,
            Math.abs(py - 11 * scale - label.y) - label.font * .76 - 15 * scale);
          score += 10 * Math.max(0, -gap);
        }
        for (const p of level.ports) {
          if (p.id === a || p.id === b) continue;
          const [px, ay] = map.point(p.id);
          const gap = Math.max(Math.abs(u - px) - 31 * scale, Math.abs(py - 8 - ay) - 25 * scale);
          score += 12 * Math.max(0, -gap);
        }
        if (map.barrier) {
          // A closure remains readable even while a vessel crosses the old
          // channel on an independent route. Try another point on this arc.
          const { x, y, width } = map.barrier;
          const gap = Math.max(Math.abs(u - x) - width - 18 * scale,
            Math.abs(py - 11 * scale - y) - 35 * scale);
          score += 18 * Math.max(0, -gap);
        }
        for (const other of fleet) {
          const gap = Math.max(Math.abs(u - other.x) - 32 * scale, Math.abs(py - other.y) - 36 * scale);
          score += 20 * Math.max(0, -gap);
        }
        if (score < best) {
          best = score;
          x = u;
          y = py;
        }
      }
      if (best === 0) break;
    }
    fleet.push({ hull, x, y, reverse: map.point(hull.dest)[0] < cx });
  }
  return fleet;
}
