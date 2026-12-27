import { canSail } from "./planning.ts";
import { chapter } from "./levels.ts";
import { ocean, scenery } from "./chart-art.ts";
import { layout, poses, type BoatPose, type Layout, type Point } from "./chart-layout.ts";
import type { Level, Frame, Problem } from "./core.ts";

function lanes(level: Level, map: Layout, tick: number, problem?: Problem) {
  const gates: string[] = [];
  const paths = level.lanes.map((lane, i) => {
    const { path, buoy } = map.tracks[i];
    const gated = lane.phases.length !== level.period;
    const open = canSail(lane, level.period, tick);
    const error = problem?.lane === i;
    if (gated || error) {
      const mark = error
        ? '<path d="M0-4V1M0 4v.1" stroke="#fff8da" stroke-width="2.6"/>'
        : open
          ? '<circle r="3.4" fill="#ffcf63"/>'
          : '<path d="M-3-3L3 3M-3 3L3-3" stroke="#fff0cc" stroke-width="2.2"/>';
      gates.push(`<g transform="translate(${buoy})" stroke-linecap="round">
        <circle r="${open && !error ? 6 : 8}" fill="${error ? "#b13419" : "#0b4254"}" stroke="${open && !error ? "#ffcf63" : "#fff0cc"}" stroke-width="1.5"/>${mark}
      </g>`);
    }
    const color = error ? "#ff8954" : !gated ? "#fff9df" : open ? "#ffda75" : "#efd4a1";
    const dash = !gated ? "" : open ? 'stroke-dasharray="6 6"' : 'stroke-dasharray="1 6"';
    return `<path d="${path}" stroke="${error ? "#9a351f" : "#07394c"}" stroke-width="${error ? 8 : 6}" opacity=".62"/>
      <path data-lane="${i}" data-tide="${!gated ? "always" : open ? "open" : "closed"}" d="${path}" stroke="${color}" stroke-width="3" ${dash}/>`;
  });
  return paths.join("") + gates.join("");
}

const paint: Record<string, [string, string]> = {
  A: ["#e04a2e", "#962d21"], B: ["#ec9b28", "#914720"], C: ["#5588cc", "#254b86"],
};

function boats(fleet: BoatPose[], size: number, active?: string, problem?: Problem) {
  return fleet.map(({ hull, x, y, reverse }) => {
    const [color, shadow] = paint[hull.id] ?? paint.A;
    const scale = Math.max(1, size);
    const selected = hull.id === active;
    const highlight = problem?.boats.includes(hull.id) ? "#ff774d" : "#ffdc74";
    const flag = hull.id === "A" ? "M-1-31h-11l3 3-3 3h11" :
      hull.id === "B" ? "M-1-31h-10v6h10" : "M-1-31l-12 3 12 3";
    return `<g data-boat="${hull.id}"><g transform="translate(${x} ${y})">
      <g transform="scale(${scale})">
        <ellipse cy="6" rx="16" ry="3.4" fill="#0a4855" opacity=".61"/>
        ${selected || problem?.boats.includes(hull.id) ? `<ellipse cy="5" rx="17" ry="5.4" fill="none" stroke="${highlight}" stroke-width="1.7"/>` : ""}
        <g transform="scale(${reverse ? -1 : 1} 1)" stroke-linejoin="round">
          <path d="M-1 0v-32" stroke="#482c2c" stroke-width="1.7"/>
          <path d="${flag}" fill="${color}" stroke="#fff0c4" stroke-width=".8"/>
          <path d="M-3-24Q-14-15-14-3L-3-5Z" fill="#ffe9b6" stroke="#654637" stroke-width=".7"/>
          <path d="M0-25Q12-16 14-4L0-2Z" fill="#fff9e3" stroke="#654637" stroke-width=".8"/>
          <path d="M5-18Q13-8 13-4L9-4Z" fill="${color}"/>
          <path d="M-15-2Q0 0 16-3L10 6H-10Z" fill="${shadow}" stroke="#153543" stroke-width="1.3"/>
          <path d="M-14-2Q0 0 15-3L11 3-10 4Z" fill="${color}"/>
          <path d="M-14-1Q0 2 15-2" fill="none" stroke="#fff4ca" stroke-width="1.9"/>
          <path d="M-16 6l6 1 4-1 7 1 6-1 6 1 4-2" fill="none" stroke="#cbfff3" stroke-width="1.3"/>
        </g>
        <circle cy="-11" r="8.3" fill="#123442" stroke="${selected ? highlight : "#fff4cd"}" stroke-width="1.3"/>
        <text y="-6.8" text-anchor="middle" font-size="12" font-weight="800" fill="white">${hull.id}</text>
        ${hull.arrived === null ? "" : `<g data-delivered="" transform="translate(10,-24)">
          <circle r="7" fill="#116d54" stroke="#fff4ce" stroke-width="1.4"/>
          <path d="M-3 0l2 2 4-5" fill="none" stroke="white" stroke-width="2"/>
        </g>`}
      </g>
    </g></g>`;
  }).join("");
}

const label = (f: Frame) => "Схема островов и лодок на такте " + f.tick;

// Trusted authored catalog only. Player-entered text never becomes SVG markup.
function sheet(level: Level, map: Layout, frame: Frame, fleet: BoatPose[], problem?: Problem, active?: string) {
  const series = chapter(level.id).number;
  const sparse = level.ports.length <= 3 && level.ports.every(p => map.point(p.id)[1] < 137);
  const { shoals, ports } = scenery(level, map, Number(series));
  return `<svg viewBox="0 0 500 265" role="img" aria-label="${label(frame)}" font-family="system-ui,sans-serif">
    <style>
      [data-port]:not([data-open]) [data-tip] { display: none }
      [data-port][data-open] { cursor: pointer }
      [data-port][data-open] rect { fill: #fce9ad; stroke: #73451d; stroke-width: 1.4 }
      [data-port][data-open] text { fill: #123442 }
      [data-port][data-open]:hover rect { fill: #ffc863; stroke: #fff4cd; stroke-width: 2 }
    </style>
    ${ocean(Number(series), sparse)}
    ${shoals}
    ${map.title === undefined ? "" : `<text x="${map.title}" y="29" fill="#dbf4e7" font-size="10" letter-spacing="2">ПОРТОВАЯ СЛУЖБА</text>`}
    ${map.stamp === undefined || sparse ? "" : `<text x="${map.stamp}" y="242" text-anchor="end" fill="#dbf4e7" font-size="10">АРХ. ${series}</text>`}
    <g data-routes="" fill="none" stroke-linecap="round">${lanes(level, map, frame.tick, problem)}</g>
    ${ports}
    <g data-fleet="" pointer-events="none">${boats(fleet, map.size, active, problem)}</g>
  </svg>`;
}

export function chart(level: Level, frame: Frame, problem?: Problem): string {
  const map = layout(level);
  return sheet(level, map, frame, poses(level, map, frame), problem);
}

interface Scene {
  level: Level;
  map: Layout;
  tick: number;
  fleet: BoatPose[];
  svg: SVGSVGElement;
}

const scenes = new WeakMap<HTMLElement, Scene>();

// Each boat already rests at the final model position. Animate only the
// displacement relative to that position, with no timers or state callbacks.
function sail(scene: Scene, before: BoatPose[], duration: number) {
  const { map, level, fleet, svg } = scene;
  for (const { hull, x, y } of fleet) {
    const start = before.find(b => b.hull.id === hull.id)!;
    if (start.x === x && start.y === y) continue;
    const from = start.hull;
    const lane = from.lane >= 0 ? from.lane : hull.lane >= 0 ? hull.lane :
      level.lanes.findIndex(({ a, b }) =>
        (from.port === a && hull.port === b) || (from.port === b && hull.port === a),
      );
    const key = ([u, v]: Point, roll = 0) => ({
      transform: `translate(${u - x}px, ${v - y}px) rotate(${roll}deg)`,
      transformOrigin: `${x}px ${y}px`,
    });
    const frames = [key([start.x, start.y])];
    if (lane !== -1) {
      const { a, length } = level.lanes[lane];
      const end = hull.port || hull.dest;
      const t = hull.port ? 1 : 1 - (hull.eta - scene.tick) / length;
      for (let j = 1; j < 4; j++) {
        const fraction = t - (4 - j) / (4 * length);
        frames.push(key(map.tracks[lane].at(a === end ? 1 - fraction : fraction), j === 2 ? 3 : -4));
      }
    }
    frames.push(key([x, y]));
    const boat = svg.querySelector(`[data-boat="${hull.id}"]`)!;
    boat.animate(frames, { duration, easing: "cubic-bezier(.37,0,.26,1)" });
    if (hull.arrived === scene.tick) {
      boat.querySelector("[data-delivered]")!.animate(
        [{ opacity: 0 }, { opacity: 0, offset: .8 }, { opacity: 1 }], duration,
      );
    }
  }
}

/** Keep the expensive stationary art and geometry mounted across ticks. */
export function drawChart(container: HTMLElement, level: Level, frame: Frame, problem?: Problem,
  active?: string, duration = 320, destinations: readonly string[] = []) {
  let scene = scenes.get(container);
  const motion = duration > 0 && !document.hidden && !!container.animate &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!scene || scene.level !== level || scene.svg.parentElement !== container) {
    const map = layout(level);
    const fleet = poses(level, map, frame);
    container.innerHTML = sheet(level, map, frame, fleet, problem, active);
    const svg = container.querySelector("svg")!;
    scene = { level, map, fleet, tick: frame.tick, svg };
    scenes.set(container, scene);
    if (motion) svg.animate([{ opacity: 0.65 }, { opacity: 1 }], { duration: 125 });
  } else {
    const { map, svg, fleet, tick } = scene;
    scene.tick = frame.tick;
    scene.fleet = poses(level, map, frame);
    svg.setAttribute("aria-label", label(frame));
    svg.querySelector("[data-routes]")!.innerHTML = lanes(level, map, frame.tick, problem);
    svg.querySelector("[data-fleet]")!.innerHTML = boats(scene.fleet, map.size, active, problem);
    if (motion && frame.tick === tick + 1) sail(scene, fleet, duration);
  }
  for (const port of scene.svg.querySelectorAll("[data-port]"))
    port.toggleAttribute("data-open", destinations.includes(port.getAttribute("data-port")!));
}
