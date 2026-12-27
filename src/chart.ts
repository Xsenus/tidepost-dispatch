import { wildlife, nearby, dive } from "./chart-fauna.ts";
import { lightCycle, lighting, type Lighting } from "./chart-light.ts";
import { chartLayout, barrierInk, type StormChart } from "./chart-storm.ts";
import { rigging, shipSymbols, vessel, wakeFrames } from "./chart-boats.ts";
import { coursePreview, flagInk, pennant, previewInk } from "./chart-preview.ts";
import { shoreEffects } from "./chart-weather.ts";
import { crossing, underway, type Sample } from "./chart-motion.ts";
import { cargo, sender, marker, mailOffset, mailDescription, mailSymbols, letterFlight, stamping } from "./chart-mail.ts";
import { canSail } from "./planning.ts";
import { chapter } from "./levels.ts";
import { ocean, scenery } from "./chart-art.ts";
import { poses, type BoatPose, type Layout } from "./chart-layout.ts";
import { arrows, chartLabel, itinerary, type Leg } from "./chart-route.ts";
import type { Level, Frame, Plan, Problem, Run } from "./core.ts";

export type { StormChart } from "./chart-storm.ts";

function lanes(level: Level, map: Layout, tick: number, fleet: BoatPose[], legs: Leg[], problem?: Problem) {
  const gates: string[] = [];
  const highlighted: string[] = [];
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
      const turning = !error && tick > 0 && open !== canSail(lane, level.period, tick - 1);
      gates.push(`<g transform="translate(${buoy})" stroke-linecap="round">
        ${turning ? `<circle data-tide-turn="${open ? "open" : "closed"}" r="11" stroke="${open ? "#ffdf76" : "#defcf3"}" stroke-width="1.3" opacity="0"/>` : ""}
        <circle r="${open && !error ? 6 : 8}" fill="${error ? "#b13419" : "#0b4254"}" stroke="${open && !error ? "#ffcf63" : "#fff0cc"}" stroke-width="1.5"/>${mark}
      </g>`);
    }
    const color = error ? "#ff8954" : !gated ? "#fff9df" : open ? "#ffda75" : "#efd4a1";
    const dash = !gated ? "" : open ? 'stroke-dasharray="6 6"' : 'stroke-dasharray="1 6"';
    const selected = !error && legs.some(leg => leg.lane === i);
    const ink = `<path data-lane="${i}" data-tide="${!gated ? "always" : open ? "open" : "closed"}" d="${path}" stroke="${color}" stroke-width="3" ${dash}/>`;
    if (selected) {
      highlighted.push(`<path d="${path}" stroke="#502f32" stroke-width="10"/>
        <path d="${path}" stroke="#e05634" stroke-width="8"/>${ink}`);
      return "";
    }
    return `<path d="${path}" stroke="${error ? "#9a351f" : "#07394c"}" stroke-width="${error ? 8 : 6}" opacity=".62"/>${ink}`;
  });
  return paths.join("") + highlighted.join("") + '<g data-guide="" pointer-events="none"></g>' +
    arrows(level, map, fleet, legs) + gates.join("");
}

function boats(level: Level, frame: Frame, fleet: BoatPose[], map: Layout, active?: string, problem?: Problem) {
  return fleet.map(pose => {
    const { hull, x, y } = pose;
    const scale = Math.max(1, map.size);
    const selected = hull.id === active;
    const highlight = problem?.boats.includes(hull.id) ? "#ff774d" : "#ffdc74";
    return `<g data-boat="${hull.id}"><g transform="translate(${x} ${y})">
      <g transform="scale(${scale})">
        ${vessel(pose, map, fleet, selected || problem?.boats.includes(hull.id) ? highlight : undefined)}
        <circle cy="-11" r="8.3" fill="#123442" stroke="${selected ? highlight : "#fff4cd"}" stroke-width="1.3"/>
        <text y="-6.8" text-anchor="middle" font-size="12" font-weight="800" fill="white">${hull.id}</text>
        ${marker(pose, cargo(level, frame, hull), map)}
      </g>
    </g></g>`;
  }).join("");
}

// Trusted authored catalog only. Player-entered text never becomes SVG markup.
function sheet(level: Level, map: Layout, frame: Frame, fleet: BoatPose[], legs: Leg[],
  problem?: Problem, active?: string, day?: Lighting) {
  const homeward = day?.homeward;
  const series = chapter(level.id).number;
  const sparse = level.ports.length <= 3 && level.ports.every(p => map.point(p.id)[1] < 137);
  const { shoals, ports } = scenery(level, map, Number(series), day);
  const closed = map.barrier ? ". " + map.barrier.label : "";
  // Seed the first redraw with the exact strings used for the initial SVG.
  const routeInk = lanes(level, map, frame.tick, fleet, legs, problem);
  const vesselInk = boats(level, frame, fleet, map, active, problem);
  const markup = `<svg${map.barrier ? ` data-storm="${map.barrier.lane}"` : homeward ? ' data-homeward=""' : ""} viewBox="0 0 500 265" role="img" aria-label="${chartLabel(level, frame.tick, legs, active) + mailDescription(level, frame) + closed}" font-family="system-ui,sans-serif">
    <style>
      [data-port]:not([data-open]) [data-tip] { display: none }
      [data-port][data-goal] rect { fill: #852f29; stroke: #ffde95; stroke-width: 1.4 }
      [data-port][data-open] { cursor: pointer }
      [data-port][data-open] rect { fill: #ffefba; stroke: #885028; stroke-width: 1.5 }
      [data-port][data-open] text { fill: #123442 }
      [data-port][data-open][data-goal] rect { fill: #ffdf99; stroke: #9a3626; stroke-width: 2 }
      [data-port][data-pointed][data-open] rect { fill: #ffcd5e; stroke: #fff6ca; stroke-width: 2 }
      [data-port][data-pointed] [data-corona] { stroke: #fff5af; stroke-width: 2.6 }
      [data-port][data-pointed] [data-marker] { fill: #ffcd5e }
    </style>
    ${mailSymbols}
    ${shipSymbols(level.boats.map(b => b.id))}
    ${ocean(Number(series), sparse, map, day)}
    ${map.pool ? wildlife((Number(series) - 1) % 8, map.pool, fleet.some(p => nearby(map.pool!, Math.max(1, map.size), p))) : ""}
    ${shoals}
    ${map.title === undefined ? "" : `<g>
      <path transform="translate(${map.title},15)" d="M-7 4l4-4h133l4 4v11l-4 4H-3l-4-4Z" fill="#113746" stroke="#f9dfa2" opacity=".92"/>
      <text x="${map.title}" y="29" fill="#fff6cf" font-size="10" letter-spacing="2">${map.barrier ? "ШТОРМОВАЯ ВАХТА" : homeward ? "ОБРАТНАЯ ПОЧТА" : "ПОРТОВАЯ СЛУЖБА"}</text>
    </g>`}
    ${map.stamp === undefined || sparse || map.barrier ? "" : `<text x="${map.stamp}" y="242" text-anchor="end" fill="#dbf4e7" font-size="10">АРХ. ${series}</text>`}
    ${map.barrier ? barrierInk(map.barrier) : ""}
    <g data-approach="" pointer-events="none" stroke-linecap="round"></g>
    <g data-routes="" fill="none" stroke-linecap="round">${routeInk}</g>
    ${ports}
    <g data-fleet="" pointer-events="none">${vesselInk}</g>
    <g data-time="" pointer-events="none"></g>
  </svg>`;
  return { markup, routeInk, vesselInk };
}

export function chart(level: Level, frame: Frame, problem?: Problem, active?: string, draft?: Plan,
  storm?: StormChart, homeward = false): string {
  const map = chartLayout(level, storm);
  const day = storm ? undefined : lighting(map, Number(chapter(level.id).number), level.horizon, frame.tick, homeward);
  return sheet(level, map, frame, poses(level, map, frame), itinerary(level, draft, active), problem, active, day).markup;
}

interface Scene {
  level: Level;
  storm?: StormChart;
  homeward: boolean;
  light?: ReturnType<typeof lightCycle>;
  map: Layout;
  tick: number;
  fleet: BoatPose[];
  svg: SVGSVGElement;
  routes: Element;
  vessels: Element;
  fauna: Element | null;
  ports: NodeListOf<Element>;
  active?: string;
  flag?: ReturnType<typeof pennant>;
  caption: string;
  animateGuide: boolean;
  pointing?: {
    port: Element;
    hidden?: Element | null;
    layers: Element[];
    animations: Animation[];
  };
  routeInk?: string;
  vesselInk?: string;
  breeze?: ReturnType<typeof shoreEffects>;
  animations: Animation[];
  motion: Map<string, { samples: Sample[]; animation: Animation; duration: number }>;
}

const scenes = new WeakMap<HTMLElement, Scene>();

function clearPoint(scene: Scene) {
  const pointing = scene.pointing;
  if (!pointing) return;
  for (const animation of pointing.animations) animation.cancel();
  for (const layer of pointing.layers) layer.replaceChildren();
  pointing.hidden?.removeAttribute("visibility");
  pointing.port.removeAttribute("data-pointed");
  scene.svg.setAttribute("aria-label", scene.caption);
  scene.pointing = undefined;
}

/** Preview just the proposed leg. No plan writes, simulation or delivery events. */
export function pointCourse(container: HTMLElement, destination?: string): void {
  const scene = scenes.get(container);
  if (!scene) return;
  if (destination && scene.pointing?.port.getAttribute("data-port") === destination) return;
  clearPoint(scene);
  const { level, map, fleet, tick, svg, active } = scene;
  if (!destination || !active || svg.parentElement !== container || container.closest("[inert]")) return;
  const port = Array.from(scene.ports).find(p => p.getAttribute("data-port") === destination);
  if (!port?.hasAttribute("data-open")) return;
  const preview = coursePreview(level, map, fleet, tick, active, destination, scene.flag);
  if (!preview) return;
  const { channel, arrow, label } = previewInk(preview);
  const sleeve = svg.querySelector("[data-approach]")!;
  const guide = scene.routes.querySelector("[data-guide]")!;
  const clock = svg.querySelector("[data-time]")!;
  sleeve.innerHTML = channel;
  guide.innerHTML = arrow;
  clock.innerHTML = label;
  const hidden = arrow ? scene.routes.querySelector(`[data-course="${preview.lane}"]`) : null;
  hidden?.setAttribute("visibility", "hidden");
  port.setAttribute("data-pointed", "");
  svg.setAttribute("aria-label", scene.caption +
    ". Если выйти сейчас, лодка " + active + " прибудет в порт «" + preview.name + "» на такте " + preview.eta);
  const animations: Animation[] = [];
  scene.pointing = { port, hidden, layers: [sleeve, guide, clock], animations };
  if (!scene.animateGuide || document.hidden || !container.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const runner = guide.firstElementChild;
  if (runner) animations.push(runner.animate(preview.path.map(({ x, y, angle }) => ({
    transform: `translate(${x}px,${y}px) rotate(${angle}deg)`,
  })), { duration: 360, easing: "ease-out" }));
  if (!runner && sleeve.lastElementChild)
    animations.push(sleeve.lastElementChild.animate([
      { strokeDashoffset: preview.reversed ? -1 : 1 }, { strokeDashoffset: 0 },
    ], { duration: 300, easing: "ease-out" }));
  animations.push(
    clock.animate([{ opacity: .4 }, { opacity: 1 }], 160),
    sleeve.animate([{ opacity: .35 }, { opacity: 1 }], 125),
  );
}

function chartEvents(svg: SVGSVGElement, container: HTMLElement) {
  const port = (el: EventTarget | null) => el instanceof Element && svg.contains(el)
    ? el.closest("[data-port][data-open]")?.getAttribute("data-port") ?? undefined : undefined;
  svg.addEventListener("pointerover", e => {
    if (e.pointerType !== "touch" && port(e.target)) pointCourse(container, port(e.target));
  });
  svg.addEventListener("pointerout", e => {
    if (e.pointerType !== "touch" && port(e.target)) pointCourse(container, port(e.relatedTarget));
  });
  svg.addEventListener("pointercancel", () => pointCourse(container));
  svg.addEventListener("focusin", e => pointCourse(container, port(e.target)));
  svg.addEventListener("focusout", e => pointCourse(container, port(e.relatedTarget)));
}

// A brief gust on entry or a new tick. Finite compositor animations only,
// with identical resting poses and no timers, loops or animation callbacks.
function animate(scene: Scene, target: Element | null, frames: Keyframe[],
  timing: number | KeyframeAnimationOptions) {
  if (target) scene.animations.push(target.animate(frames, timing));
}

function breeze(scene: Scene, duration: number) {
  scene.breeze ??= shoreEffects(scene.svg);
  scene.breeze(duration, scene.animations);
}

// Each boat already rests at the final model position. Animate only the
// displacement relative to that position, with no timers or state callbacks.
function sail(scene: Scene, before: BoatPose[], duration: number) {
  const { map, level, fleet, svg } = scene;
  const previous = before.map(pose => pose.hull);
  const waiting = fleet.filter(p => p.hull.port &&
    before.some(old => old.hull.id === p.hull.id && old.hull.port === p.hull.port));
  // Rings follow actual changes to navigability, including long crossings.
  // Keep the final tide symbol legible throughout.
  if (duration >= 300) for (const ring of svg.querySelectorAll("[data-tide-turn]")) {
    const opening = ring.getAttribute("data-tide-turn") === "open";
    animate(scene, ring, [
      { transform: "scale(.82)", opacity: 0 }, { transform: "scale(1)", opacity: .8 },
      { transform: "scale(1.36)", opacity: 0 },
    ], { duration, direction: opening ? "normal" : "reverse" });
  }
  const docking = new Set<string>();
  for (const pose of fleet) {
    const { hull, x, y } = pose;
    const start = before.find(b => b.hull.id === hull.id)!;
    const transfer = sender(level, previous, hull, scene.tick);
    const source = transfer ? before.find(p => p.hull.id === transfer) : undefined;
    const delivery = hull.arrived === scene.tick;
    if (!delivery && !source && start.x === x && start.y === y) continue;
    const { samples, lane } = crossing(level, map, start, pose, scene.tick, waiting, !!source);
    const frames: Keyframe[] = samples.map(p => ({
      offset: p.offset, transform: `translate(${p.x - x}px, ${p.y - y}px) rotate(${p.roll}deg)`,
      transformOrigin: `${x}px ${y}px`,
    }));
    const boat = svg.querySelector(`[data-boat="${hull.id}"]`)!;
    const animation = boat.animate(frames, duration);
    scene.animations.push(animation);
    scene.motion.set(hull.id, { samples, animation, duration });
    const turning = start.reverse !== pose.reverse;
    const turnTime = duration * (source ? .34 : .38);
    if (turning) {
      const direction = pose.reverse ? -1 : 1;
      // Show the bow end-on while the side changes. Mast lettering stays upright.
      animate(scene, boat.querySelector("[data-bearing]"), [
        { transform: `scaleX(${-direction})` }, { transform: `scaleX(${direction})` },
      ], { duration: turnTime, easing: "ease-in-out" });
      animate(scene, boat.querySelector("[data-prow]"), [
        { opacity: 0 }, { opacity: 1, offset: .38 }, { opacity: 1, offset: .62 }, { opacity: 0 },
      ], turnTime);
    }
    if (!source) {
      const [u, v] = mailOffset(start, map), [p, q] = mailOffset(pose, map);
      if (u !== p || v !== q) animate(scene, boat.querySelector("[data-cargo]"), [
        { transform: `translate(${u}px,${v}px)` }, { transform: `translate(${p}px,${q}px)` },
      ], { duration: turnTime, easing: "ease-in-out" });
    }
    if (lane !== -1) {
      if (hull.port && !docking.has(hull.port)) {
        docking.add(hull.port);
        animate(scene, svg.querySelector(`[data-port="${hull.port}"] [data-landing]`), [
          { opacity: 0 }, { offset: .68, transform: "scale(.85)", opacity: 0 },
          { offset: .84, transform: "scale(1)", opacity: .87 }, { transform: "scale(1.16)", opacity: 0 },
        ], duration * 1.16);
      }
      animate(scene, boat.querySelector("[data-wake]"), wakeFrames(samples, Math.max(1, map.size)), duration);
      if (hull.port) animate(scene, boat.querySelector("[data-moor]"), [
        { opacity: 0 }, { opacity: 0, offset: .83 }, { opacity: 1 },
      ], duration * 1.12);
      if (duration >= 300) {
        const cloth = rigging(start, pose, !!source);
        animate(scene, boat.querySelector("[data-sails]"), cloth.sails, duration);
        animate(scene, boat.querySelector("[data-burgee]"), cloth.flag, duration);
        animate(scene, boat.querySelector("[data-spray]"), cloth.spray, duration);
      }
    }
    if (source || delivery) {
      const letter = boat.querySelector("[data-letter]")!;
      if (transfer) letter.setAttribute("data-transfer", transfer);
      animate(scene, letter, letterFlight(source, start, pose, map), duration);
    }
    if (delivery)
      animate(scene, boat.querySelector("[data-delivered]"), stamping, duration * 1.2);
  }
}

/** Snap to the model immediately when paused or hidden. No delayed callbacks. */
export function settleChart(container: HTMLElement) {
  const scene = scenes.get(container);
  if (!scene) return;
  clearPoint(scene);
  // Keep only one tick of handles. Querying getAnimations on the whole SVG
  // after changing a control can force synchronous style and layout work.
  for (const animation of scene.animations) animation.cancel();
  scene.animations.length = 0;
  scene.motion.clear();
}

/** Keep the expensive stationary art and geometry mounted across ticks. */
export function drawChart(container: HTMLElement, level: Level, frame: Frame, problem?: Problem,
  active?: string, duration = 320, destinations: readonly string[] = [], draft?: Plan, full?: Run,
  storm?: StormChart, homeward = false) {
  const legs = itinerary(level, draft, active, full);
  let scene = scenes.get(container);
  if (scene?.pointing) clearPoint(scene);
  const motion = duration > 0 && !document.hidden && !container.closest("[inert]") && !!container.animate &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!scene || scene.level !== level || scene.svg.parentElement !== container || scene.homeward !== homeward ||
      scene.storm?.original !== storm?.original || scene.storm?.lane !== storm?.lane) {
    settleChart(container);
    const map = chartLayout(level, storm);
    const fleet = poses(level, map, frame);
    const day = storm ? undefined : lighting(map, Number(chapter(level.id).number), level.horizon, frame.tick, homeward);
    const { markup, routeInk, vesselInk } = sheet(level, map, frame, fleet, legs, problem, active, day);
    container.innerHTML = markup;
    const svg = container.querySelector("svg")!;
    scene = {
      level, storm, homeward, map, fleet, tick: frame.tick, svg, routeInk, vesselInk, animations: [], motion: new Map(),
      light: day && lightCycle(svg, day),
      fauna: svg.querySelector("[data-fauna]"),
      routes: svg.querySelector("[data-routes]")!, vessels: svg.querySelector("[data-fleet]")!,
      ports: svg.querySelectorAll("[data-port]"), caption: "", animateGuide: false,
    };
    scenes.set(container, scene);
    chartEvents(svg, container);
    if (motion) {
      animate(scene, svg, [{ opacity: 0.65 }, { opacity: 1 }], { duration: 125 });
      breeze(scene, 1250);
    }
  } else {
    const { map, svg, fleet, tick } = scene;
    // Scrubbing a draft, even by one tick, never acts out a handoff.
    const advancing = !draft && frame.tick === tick + 1;
    const current = scene.motion;
    const starts = advancing && motion && current.size ? fleet.map(p => {
      const last = current.get(p.hull.id);
      if (!last) return p;
      const t = Number(last.animation.currentTime) / last.duration;
      if (!(t > 0 && t < 1)) return p;
      const [x, y] = underway(last.samples, t);
      return { ...p, x, y };
    }) : fleet;
    if (!motion || frame.tick !== tick) settleChart(container);
    if (frame.tick !== tick) scene.light?.(
      lighting(map, Number(chapter(level.id).number), level.horizon, frame.tick, homeward),
      motion && advancing ? duration : 0, scene.animations,
    );
    scene.tick = frame.tick;
    scene.fleet = poses(level, map, frame, advancing || (!draft && frame.tick === tick) ? fleet : []);
    if (advancing || frame.tick === tick) {
      for (const pose of scene.fleet) {
        const start = fleet.find(b => b.hull.id === pose.hull.id)!;
        if (advancing && (start.hull.port !== pose.hull.port || !pose.hull.port)) {
          pose.reverse = Math.abs(start.x - pose.x) > 3 ? start.x > pose.x : start.reverse;
        } else if (start.x === pose.x && start.y === pose.y) {
          pose.reverse = start.reverse;
        }
      }
    }
    const routeInk = lanes(level, map, frame.tick, scene.fleet, legs, problem);
    const vesselInk = boats(level, frame, scene.fleet, map, active, problem);
    if (routeInk !== scene.routeInk) scene.routes.innerHTML = routeInk;
    if (vesselInk !== scene.vesselInk) scene.vessels.innerHTML = vesselInk;
    scene.routeInk = routeInk;
    // Transfers add transient attributes to their envelope. Never carry
    // those attributes into another tick, even when the artwork is identical.
    scene.vesselInk = motion && advancing ? undefined : vesselInk;
    const s = Math.max(1, map.size);
    const hidden = map.pool && scene.fleet.some(p => nearby(map.pool!, s, p));
    scene.fauna?.setAttribute("opacity", hidden ? "0" : "1");
    if (motion && advancing) {
      sail(scene, starts, duration);
      if (map.pool && !scene.fleet.some(p => !scene!.motion.has(p.hull.id) && nearby(map.pool!, s, p))) {
        const fade = dive(map.pool, s, scene.motion.values());
        if (fade) animate(scene, scene.fauna, fade, duration);
      }
      breeze(scene, Math.round(duration * 1.25));
    }
  }
  const goal = level.boats.find(b => b.id === active)?.goal;
  scene.active = active;
  scene.animateGuide = duration > 0;
  const flag = goal ? pennant(level, scene.map, scene.fleet, goal) : undefined;
  const moved = flag?.x !== scene.flag?.x || flag?.y !== scene.flag?.y;
  scene.flag = flag;
  scene.caption = chartLabel(level, frame.tick, legs, active) + mailDescription(level, frame) +
    (scene.map.barrier ? ". " + scene.map.barrier.label : "") +
    (goal ? ". Цель лодки " + active + " — «" + level.ports.find(p => p.id === goal)!.name + "»" : "");
  scene.svg.setAttribute("aria-label", scene.caption);
  for (const port of scene.ports) {
    const id = port.getAttribute("data-port")!;
    if (moved && (id === goal || port.hasAttribute("data-goal"))) {
      const [x, y] = scene.map.point(id);
      port.querySelector("[data-pennant]")!.innerHTML = id === goal && flag
        ? flagInk({ ...flag, x: flag.x - x, y: flag.y - y }) : "";
    }
    port.toggleAttribute("data-goal", id === goal);
    port.toggleAttribute("data-open", destinations.includes(id));
  }
}
