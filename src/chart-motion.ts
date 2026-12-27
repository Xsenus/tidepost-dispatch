import type { Layout, BoatPose, Point } from "./chart-layout.ts";
import type { Level } from "./core.ts";

export type Sample = { x: number; y: number; roll: number; offset: number };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// Preserve the curve of the actual channel, but join the berths themselves.
// Project the bend onto the normal to the chord: even a short curved last leg
// can never overshoot its destination and slide back to the jetty.
export function crossing(level: Level, map: Layout, start: BoatPose, end: BoatPose,
  tick: number, waiting: BoatPose[], pickup: boolean) {
  const a = start.hull, b = end.hull;
  const lane = a.lane >= 0 ? a.lane : b.lane >= 0 ? b.lane :
    level.lanes.findIndex(l => (a.port === l.a && b.port === l.b) || (a.port === l.b && b.port === l.a));
  const dx = end.x - start.x, dy = end.y - start.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d, ny = dx / d;
  const s = Math.max(1, map.size);
  const point = (t: number, bend: number): Point => {
    const h = 4 * t * (1 - t) * bend;
    return [start.x + t * dx + nx * h, start.y + t * dy + ny * h];
  };
  let bend = 0;
  if (lane >= 0) {
    const link = level.lanes[lane];
    const dest = b.port || b.dest;
    const t = 1 - ((b.port ? 0 : b.eta - tick) + .5) / link.length;
    const [mx, my] = map.tracks[lane].at(dest === link.a ? 1 - t : t);
    const limit = Math.min(d * .48, 96);
    const ideal = clamp(nx * (mx - start.x) + ny * (my - start.y), -limit, limit);
    let best = Infinity;
    // Choose a gentle side of the fairway past nameplates and moored boats.
    // The unmodified arc wins immediately on an unobstructed reach.
    for (const delta of [0, 10, -10, 22, -22, 37, -37, 56, -56, 76, -76]) {
      const candidate = clamp(ideal + delta, -limit, limit);
      let score = Math.abs(delta);
      for (let j = 1; j < 12; j++) {
        const [u, v] = point(j / 12, candidate);
        if (u < 19 * s || u > 500 - 19 * s || v < 36 * s || v > 251) {
          score = Infinity;
          break;
        }
        for (const label of map.labels) {
          const gap = Math.max(Math.abs(u - label.x) - label.width / 2 - 11 * s,
            Math.abs(v - 10 * s - label.y) - label.font * .76 - 13 * s);
          score += Math.max(0, -gap) * 3;
        }
        for (const other of waiting) {
          const gap = Math.max(Math.abs(u - other.x) - 29 * s, Math.abs(v - other.y) - 31 * s);
          score += Math.max(0, -gap) * 8;
        }
        if (score >= best) break;
      }
      if (score < best) {
        bend = candidate;
        best = score;
        if (!score) break;
      }
    }
  }
  // Parametrise by distance. A cubic ease on the uniformly spaced samples
  // gives a smooth departure and docking, also after the handoff pause.
  const segments = 16;
  const points: Point[] = [[start.x, start.y]];
  const arc = [0];
  for (let i = 1; i <= segments; i++) {
    const p: Point = i === segments ? [end.x, end.y] : point(i / segments, bend);
    const [x, y] = points[i - 1];
    points.push(p);
    arc.push(arc[i - 1] + Math.hypot(p[0] - x, p[1] - y));
  }
  const hold = pickup ? .34 : 0;
  const samples: Sample[] = [{ x: start.x, y: start.y, roll: 0, offset: 0 }];
  if (pickup) samples.push({ ...samples[0], offset: hold });
  let k = 1;
  for (let j = 1; j < segments; j++) {
    const t = j / segments;
    const length = arc[segments] * t * t * (3 - 2 * t);
    while (k < segments && arc[k] < length) k++;
    const u = (length - arc[k - 1]) / (arc[k] - arc[k - 1] || 1);
    const [x, y] = points[k - 1], [p, q] = points[k];
    const heel = Math.sin(2 * Math.PI * t) * 2.2 - 3 * (q - y) / (Math.hypot(p - x, q - y) || 1);
    samples.push({ x: x + u * (p - x), y: y + u * (q - y),
      roll: Math.sin(Math.PI * t) * heel * (end.reverse ? -1 : 1), offset: hold + (1 - hold) * t });
  }
  samples.push({ x: end.x, y: end.y, roll: 0, offset: 1 });
  return { samples, lane };
}

// Interpolate the same linear keyframe segments as the compositor when the
// player steps again before a trip finishes. No layout or style reads.
export function underway(samples: Sample[], progress: number): Point {
  const j = samples.findIndex(p => p.offset >= progress);
  const b = samples[j < 0 ? samples.length - 1 : j];
  if (j <= 0) return [b.x, b.y];
  const a = samples[j - 1], u = (progress - a.offset) / (b.offset - a.offset);
  return [a.x + u * (b.x - a.x), a.y + u * (b.y - a.y)];
}
