import { canSail } from "./planning.ts";
import { arrows, type Leg } from "./chart-route.ts";
import type { BoatPose, Layout } from "./chart-layout.ts";
import type { Frame, Level, Problem } from "./core.ts";

// Keep the sign anchored to the same channel when a hull obscures the
// regular mooring. Route arrows, pennants and previews use this copy too.
function site(map: Layout, fleet: BoatPose[], i: number) {
  const { size, barrier, pool, tracks } = map;
  const { at, buoy } = tracks[i];
  const s = Math.max(1, size);
  const blocked = (x: number, y: number) => fleet.some(p =>
    Math.abs(p.x - x) < 16 * s + 9 && Math.abs(p.y - y - 10 * s) < 19 * s + 9 ||
    p.mail && Math.abs(p.x + p.mail[0] * s - x) < 9 * s + 9 && Math.abs(p.y + p.mail[1] * s - y) < 9 * s + 9);
  const ashore = (x: number, y: number) => map.labels.some(l =>
    Math.abs(x - l.x) < l.width / 2 + 11 && Math.abs(y - l.y) < l.font * .76 + 11 ||
    Math.hypot(x - l.x, y - l.center[1]) < 28 * size + 7);
  if (!blocked(...buoy) && !ashore(...buoy)) return "";
  for (const side of [0, 14, -14, 24, -24, 34, -34, 44, -44, 54, -54]) {
    for (let k = 0; k <= 16; k++) {
      const t = .5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) / 24;
      const [u, v] = at(t), [a, b] = at(t + .001);
      const angle = Math.atan2(b - v, a - u);
      const x = u - side * Math.sin(angle), y = v + side * Math.cos(angle);
      if (x < 19 || x > 481 || y < 47 || y > 238 || blocked(x, y)) continue;
      if (barrier && Math.abs(x - barrier.x) < barrier.width + 10 && Math.abs(y - barrier.y) < 24 ||
          pool && Math.abs(x - pool.x) < pool.scale * 32 + 9 && Math.abs(y - pool.y) < pool.scale * 22 + 9) continue;
      if (ashore(x, y) || tracks.some((q, j) => i !== j && Math.hypot(x - q.buoy[0], y - q.buoy[1]) < 22)) continue;
      tracks[i] = { ...tracks[i], buoy: [x, y] };
      return side ? `<path d="M${u},${v}L${x},${y}" stroke="#123c50" stroke-width="3"/>` : "";
    }
  }
  return "";
}

export function lanes(level: Level, layout: Layout, tick: number, fleet: BoatPose[], legs: Leg[], problem?: Problem) {
  const map = { ...layout, tracks: layout.tracks.slice() };
  const gates: string[] = [];
  const highlighted: string[] = [];
  const paths = level.lanes.map((lane, i) => {
    const { path } = map.tracks[i];
    const gated = lane.phases.length !== level.period;
    const open = canSail(lane, level.period, tick);
    const error = problem?.lane === i;
    const busy = fleet.find(p => p.hull.lane === i)?.hull.id;
    if (gated || error) {
      const last = open && !canSail(lane, level.period, tick + 1);
      const state = error ? "error" : !open ? "closed" : last ? "last" : "open";
      const mark = error
        ? '<path d="M0-4V1M0 4v.1" stroke="#fff8da" stroke-width="2.6"/>'
        : !open
          ? '<path d="M-3-3L3 3M-3 3L3-3" stroke="#fff0cc" stroke-width="2.4"/>'
          : last
            ? '<path d="M-4-5H4Q4-2 1 0Q4 2 4 5H-4Q-4 2-1 0Q-4-2-4-5Z" fill="#362122"/><path d="M-2 4L0 2 2 4" fill="#fff2b4"/>'
            : '<circle r="4" fill="#ffca51"/><circle cx="-1" cy="-1.5" r="1.6" fill="#fffde1"/>';
      const turning = !error && tick > 0 && open !== canSail(lane, level.period, tick - 1);
      const tether = site(map, fleet, i);
      gates.push(`${tether}<g data-gate="${i}" data-state="${state}" transform="translate(${map.tracks[i].buoy})">
        <circle r="12" fill="transparent"/>
        ${turning ? `<circle data-tide-turn="${open ? "open" : "closed"}" r="11" stroke="${open ? "#ffdf76" : "#defcf3"}" stroke-width="1.6" opacity="0" pointer-events="none"/>` : ""}
        <circle r="7.4" fill="${error ? "#ae301a" : last ? "#ffb643" : "#0b394d"}" stroke="${open && !error ? "#ffdf83" : "#fff0cc"}" stroke-width="1.6"/>${mark}
      </g>`);
    }
    const color = error ? "#ff8954" : !gated ? "#fff9df" : open ? "#ffda75" : "#efd4a1";
    const dash = !gated ? "" : open ? 'stroke-dasharray="6 6"' : 'stroke-dasharray="1 6"';
    const selected = !error && legs.some(leg => leg.lane === i);
    const rim = busy ? `<path d="${path}" stroke="#083d59" stroke-width="14"/><path d="${path}" stroke="#80faff" stroke-width="12"/>` : "";
    const ink = `<path data-lane="${i}" data-tide="${!gated ? "always" : open ? "open" : "closed"}"${busy ? ` data-occupied="${busy}"` : ""} d="${path}" stroke="${color}" stroke-width="3" ${dash}/>`;
    if (selected) {
      highlighted.push(`${rim}<path d="${path}" stroke="#502f32" stroke-width="10"/>
        <path d="${path}" stroke="#e05634" stroke-width="8"/>${ink}`);
      return "";
    }
    return `${rim}<path d="${path}" stroke="${error ? "#9a351f" : "#07394c"}" stroke-width="${error || busy ? 8 : 6}" opacity="${busy ? 1 : .62}"/>${ink}`;
  });
  const routeInk = paths.join("") + highlighted.join("") + '<g data-guide="" pointer-events="none"></g>' +
    arrows(level, map, fleet, legs) + gates.join("");
  return { routeInk, signs: map };
}

export function traffic(level: Level, frame: Frame) {
  const port = (id: string) => level.ports.find(p => p.id === id)!.name;
  return frame.hulls.map(h => {
    if (h.lane < 0) return "";
    const { a, b } = level.lanes[h.lane];
    return `. Пролив «${port(a)}» — «${port(b)}» занят лодкой ${h.id} до такта ${h.eta}`;
  }).join("");
}
