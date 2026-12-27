import { coursePreview, flagInk, pennant, previewInk } from "./chart-preview.ts";
import { shoreEffects } from "./chart-weather.ts";
import { crossing, underway, type Sample } from "./chart-motion.ts";
import { cargo, sender, marker, mailOffset, mailDescription, mailSymbols, letterFlight, stamping } from "./chart-mail.ts";
import { canSail } from "./planning.ts";
import { chapter } from "./levels.ts";
import { ocean, scenery } from "./chart-art.ts";
import { layout, poses, type BoatPose, type Layout } from "./chart-layout.ts";
import { arrows, chartLabel, itinerary, type Leg } from "./chart-route.ts";
import type { Level, Frame, Plan, Problem, Run } from "./core.ts";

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

const paint: Record<string, [string, string]> = {
  A: ["#e04a2e", "#962d21"], B: ["#ec9b28", "#914720"], C: ["#5588cc", "#254b86"],
};

function boats(level: Level, frame: Frame, fleet: BoatPose[], map: Layout, active?: string, problem?: Problem) {
  return fleet.map(pose => {
    const { hull, x, y, reverse } = pose;
    const [color, shadow] = paint[hull.id] ?? paint.A;
    const scale = Math.max(1, map.size);
    const selected = hull.id === active;
    const highlight = problem?.boats.includes(hull.id) ? "#ff774d" : "#ffdc74";
    const flag = hull.id === "A" ? "M-1-31h-11l3 3-3 3h11" :
      hull.id === "B" ? "M-1-31h-10v6h10" : "M-1-31l-12 3 12 3";
    return `<g data-boat="${hull.id}"><g transform="translate(${x} ${y})">
      <g transform="scale(${scale})">
        <ellipse cy="6" rx="16" ry="3.4" fill="#0a4855" opacity=".61"/>
        ${selected || problem?.boats.includes(hull.id) ? `<ellipse cy="5" rx="17" ry="5.4" fill="none" stroke="${highlight}" stroke-width="1.7"/>` : ""}
        <g data-prow="" opacity="0" stroke-linejoin="round">
          <path fill="#fff2c0" stroke="#654637" d="M0-28Q-9-22-9-3H9Q8-21 0-28Z"/>
          <path d="M0-31V0" stroke="#814733" stroke-width="1.6"/>
          <path fill="${color}" stroke="#123442" stroke-width="1.2" d="M-10-2L0-5 10-2 6 5 0 8-6 5Z"/>
          <path fill="${shadow}" d="M0-4L9-2 5 5 0 7Z"/>
          <path fill="none" stroke="#fff6c5" stroke-width="1.5" d="M-10-1L0-4 10-1M0-3V7"/>
        </g>
        <g data-bearing="" transform="scale(${reverse ? -1 : 1} 1)" stroke-linejoin="round">
          <g data-wake="" opacity="0">
            <path fill="#97fff4" opacity=".56" d="M-8 6l-27-5 6 4-8 3 9 1-6 4 22-5Z"/>
            <path fill="none" stroke="#ebfff5" stroke-width="1.45" stroke-linecap="round"
              d="M-34 2q9 5 21 2m-18 6q12 2 20-4m-14 7h4m-16-4h1m3-3h2M-43 2h2m3 11h4M12 6l5-3m-3 5h4"/>
          </g>
          <path d="M-1 0v-32" stroke="#482c2c" stroke-width="1.7"/>
          <path d="${flag}" fill="${color}" stroke="#fff0c4" stroke-width=".8"/>
          <g data-sails="">
            <path d="M-3-24Q-16-15-15-3L-3-5Z" fill="#ffefbc" stroke="#654637" stroke-width=".85"/>
            <path d="M-4-22Q-15-15-14-4L-4-6Z" fill="#ebb071"/>
            <path d="M-3-24Q-11-15-11-5L-3-7Z" fill="#fff9d7"/>
            <path d="M0-25Q14-18 14-4L0-2Z" fill="#fffbee" stroke="#654637" stroke-width=".8"/>
            <path d="M3-21Q12-11 10-4L0-3Z" fill="#ffdf9c"/>
            <path d="M3-22Q13-15 13-5L10-4Q11-12 3-22Z" fill="${color}"/>
            <path d="M0-25l16 22" fill="none" stroke="#694435" stroke-width=".65"/>
          </g>
          <path d="M-15-3Q0 0 17-4L10 6H-10Z" fill="${shadow}" stroke="#153543" stroke-width="1.3"/>
          <path d="M-14-2Q0 0 15-3L11 3-10 4Z" fill="${color}"/>
          <path d="M-15-2Q0 1 16-3" fill="none" stroke="#fff4ca" stroke-width="1.8"/>
          <path d="M-10 1l2 4m18-5-2 5M14 0l3-4" stroke="#ffd57b" stroke-width="1.4"/>
          <path d="M-5 1.7h.1m4.9.2h.1m4.9-.5h.1" stroke="#32283b" stroke-width="2.1" stroke-linecap="round"/>
          <path d="M-16 6l6 1 4-1 7 1 6-1 6 1 4-2" fill="none" stroke="#cbfff3" stroke-width="1.3"/>
        </g>
        <circle cy="-11" r="8.3" fill="#123442" stroke="${selected ? highlight : "#fff4cd"}" stroke-width="1.3"/>
        <text y="-6.8" text-anchor="middle" font-size="12" font-weight="800" fill="white">${hull.id}</text>
        ${marker(pose, cargo(level, frame, hull), map)}
      </g>
    </g></g>`;
  }).join("");
}

// Trusted authored catalog only. Player-entered text never becomes SVG markup.
function sheet(level: Level, map: Layout, frame: Frame, fleet: BoatPose[], legs: Leg[], problem?: Problem, active?: string) {
  const series = chapter(level.id).number;
  const sparse = level.ports.length <= 3 && level.ports.every(p => map.point(p.id)[1] < 137);
  const { shoals, ports } = scenery(level, map, Number(series));
  return `<svg viewBox="0 0 500 265" role="img" aria-label="${chartLabel(level, frame.tick, legs, active) + mailDescription(level, frame)}" font-family="system-ui,sans-serif">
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
    ${ocean(Number(series), sparse, map)}
    ${shoals}
    ${map.title === undefined ? "" : `<g>
      <path transform="translate(${map.title},15)" d="M-7 4l4-4h133l4 4v11l-4 4H-3l-4-4Z" fill="#113746" stroke="#f9dfa2" opacity=".92"/>
      <text x="${map.title}" y="29" fill="#fff6cf" font-size="10" letter-spacing="2">ПОРТОВАЯ СЛУЖБА</text>
    </g>`}
    ${map.stamp === undefined || sparse ? "" : `<text x="${map.stamp}" y="242" text-anchor="end" fill="#dbf4e7" font-size="10">АРХ. ${series}</text>`}
    <g data-approach="" pointer-events="none" stroke-linecap="round"></g>
    <g data-routes="" fill="none" stroke-linecap="round">${lanes(level, map, frame.tick, fleet, legs, problem)}</g>
    ${ports}
    <g data-fleet="" pointer-events="none">${boats(level, frame, fleet, map, active, problem)}</g>
    <g data-time="" pointer-events="none"></g>
  </svg>`;
}

export function chart(level: Level, frame: Frame, problem?: Problem, active?: string, draft?: Plan): string {
  const map = layout(level);
  return sheet(level, map, frame, poses(level, map, frame), itinerary(level, draft, active), problem, active);
}

interface Scene {
  level: Level;
  map: Layout;
  tick: number;
  fleet: BoatPose[];
  svg: SVGSVGElement;
  routes: Element;
  vessels: Element;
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
      animate(scene, boat.querySelector("[data-wake]"), [
        { opacity: 0 }, { opacity: 0, transform: "scaleX(.48)", offset: source ? .34 : .05 },
        { opacity: .92, transform: "scaleX(1)" }, { opacity: 0, transform: "scaleX(1.06)" },
      ], duration);
      if (duration >= 300) animate(scene, boat.querySelector("[data-sails]"), [
        { transform: "scaleX(1)" }, { transform: "scaleX(1.09)" }, { transform: "scaleX(1)" },
      ], { duration, easing: "ease-in-out" });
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
  active?: string, duration = 320, destinations: readonly string[] = [], draft?: Plan, full?: Run) {
  const legs = itinerary(level, draft, active, full);
  let scene = scenes.get(container);
  if (scene?.pointing) clearPoint(scene);
  const motion = duration > 0 && !document.hidden && !container.closest("[inert]") && !!container.animate &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!scene || scene.level !== level || scene.svg.parentElement !== container) {
    settleChart(container);
    const map = layout(level);
    const fleet = poses(level, map, frame);
    container.innerHTML = sheet(level, map, frame, fleet, legs, problem, active);
    const svg = container.querySelector("svg")!;
    scene = {
      level, map, fleet, tick: frame.tick, svg, animations: [], motion: new Map(),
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
    if (motion && advancing) {
      sail(scene, starts, duration);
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
