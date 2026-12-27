import type { Layout } from "./chart-layout.ts";

const rounded = (n: number) => Math.round(n * 1000) / 1000;
const pose = (opacity: number, x = 0, y = 0) => ({
  opacity: rounded(opacity), x: rounded(x), y: rounded(y),
});

// Light belongs to the model tick. Scrubbing, rewinding and loading a saved
// plan therefore produce exactly the same view as arriving by sea.
export function lighting(map: Layout, series: number, horizon: number, tick: number, homeward: boolean) {
  const region = (series - 1) % 8;
  const night = !homeward && (region === 3 || region === 5 || region === 7);
  const north = Math.min(...map.labels.map(l => l.center[1]));
  const height = Math.round(Math.max(30, Math.min(54, north - 30 * Math.max(1, map.size))));
  const t = Math.min(1, Math.max(0, tick / horizon));
  const sun = Math.sin(Math.PI * t);
  const morning = Math.max(0, 1 - t * 2.8);
  const sunset = Math.max(0, 1 - Math.abs(t - .78) * 3.7);
  const evening = Math.max(0, (t - .56) / .44);
  const late = Math.max(0, (t - .77) / .23);
  const x0 = map.title === 21 ? 207 : map.title === 179 ? 349 : 152;
  const x1 = map.title === 179 ? 433 : map.title === 333 ? 292 : 343;
  const x = x0 + (x1 - x0) * t;
  const y = height * (homeward ? .5 + .17 * t : .61 - .28 * sun + .06 * t);
  const amber = homeward ? .9 + .08 * sun : morning * .56 + sunset * .86;
  const lamps = homeward ? .68 + .32 * t : Math.max(night ? .47 : .06, morning * .45, Math.min(1, evening * 1.45));
  const period = homeward ? t < .85 ? "закат" : "сумерки" :
    t < .25 ? "рассвет" : t < .6 ? "день" : t < .86 ? "закат" : "сумерки";
  const layers = {
    amber: pose(amber),
    twilight: pose(homeward ? .02 + .44 * t : (night ? .35 : .75) * late),
    stars: pose(night ? .79 + .2 * late : homeward ? .3 + .66 * t : late * .94),
    sun: pose(.98 - late * (homeward || night ? .08 : .34), x, y),
    reflection: pose(.85 + .15 * sun, x, height),
    clouds: pose(homeward ? .42 : .64, 32 * t - 16, 0),
    shadow: pose(.17 + .2 * (1 - sun), 10 - 20 * t, 2),
    lamps: pose(lamps),
    far: pose(.92, 4 * t, -6 * t),
    near: pose(1, -9 * t, -18 * t),
  };
  return { period, height, homeward, night, layers };
}

export type Lighting = ReturnType<typeof lighting>;
type Layer = keyof Lighting["layers"];
type Pose = Lighting["layers"][Layer];
const translate = (p: Pose) => `translate(${p.x},${p.y})`;

export function lit(day: Lighting, layer: Layer) {
  const p = day.layers[layer];
  return `data-light="${layer}" opacity="${p.opacity}" transform="${translate(p)}"`;
}

function key(p: Pose): Keyframe {
  return { opacity: p.opacity, transform: `translate(${p.x}px,${p.y}px)` };
}

// Only move a few shared layers. The destinations are committed before the
// transition starts. Cancelling all animation handles always reveals the right
// sky and lit windows, even half way through the last tick.
export function lightCycle(svg: SVGSVGElement, initial: Lighting) {
  let previous = initial;
  const sky = svg.querySelector("[data-daylight]")!;
  const layers = Array.from(svg.querySelectorAll("[data-light]"), target => ({
    target, name: target.getAttribute("data-light") as Layer,
  }));
  return (next: Lighting, duration: number, active: Animation[]) => {
    if (next.period !== previous.period) sky.setAttribute("data-daylight", next.period);
    for (const { target, name } of layers) {
      const a = previous.layers[name], b = next.layers[name];
      const moved = a.x !== b.x || a.y !== b.y;
      if (!moved && a.opacity === b.opacity) continue;
      if (moved) target.setAttribute("transform", translate(b));
      if (a.opacity !== b.opacity) target.setAttribute("opacity", String(b.opacity));
      if (duration >= 300 || (duration > 0 && (name === "sun" || name === "reflection" ||
          name === "near" || name === "amber" || name === "twilight"))) {
        active.push(target.animate([key(a), key(b)], { duration, easing: "ease-in-out" }));
      }
    }
    previous = next;
  };
}

// These translucent sky and water washes sit behind every fairway, vessel,
// label and tide gate. The underlying region colours still come through.
export function sunlight(day: Lighting) {
  const edge = day.height / 265;
  return `<defs>
    <linearGradient id="apricot" x2="0" y2="1">
      <stop stop-color="${day.homeward ? "#8d2842" : "#bc4864"}"/>
      <stop offset="${edge * .52}" stop-color="#ff8049"/>
      <stop offset="${edge}" stop-color="#ffdd80"/>
      <stop offset="${edge + .006}" stop-color="${day.homeward ? "#ffac42" : "#ffc36d"}" stop-opacity="${day.homeward ? .96 : .79}"/>
      ${day.homeward ? '<stop offset=".32" stop-color="#f37842" stop-opacity=".79"/>' : ""}
      <stop offset=".55" stop-color="${day.homeward ? "#ab3b54" : "#dd7171"}" stop-opacity="${day.homeward ? .57 : .26}"/>
      <stop offset="1" stop-color="#441e50" stop-opacity="${day.homeward ? .69 : .33}"/>
    </linearGradient>
    <linearGradient id="indigo" x2="0" y2="1">
      <stop stop-color="#130e39"/><stop offset="${edge * .52}" stop-color="#4c366f"/>
      <stop offset="${edge}" stop-color="${day.homeward ? "#f59d5b" : "#bd6579"}"/>
      <stop offset="${edge + .005}" stop-color="#573b71" stop-opacity=".76"/>
      <stop offset=".46" stop-color="#152c61" stop-opacity=".86"/>
      <stop offset="1" stop-color="#091633"/>
    </linearGradient>
    <radialGradient id="oil-light">
      <stop stop-color="#ffffbb" stop-opacity=".94"/><stop offset=".25" stop-color="#ffc03d" stop-opacity=".79"/>
      <stop offset=".6" stop-color="#ff762b" stop-opacity=".34"/><stop offset="1" stop-color="#fa5839" stop-opacity="0"/>
    </radialGradient>
    <g id="quay-lamp">
      <ellipse cy="6" rx="9" ry="3" fill="url(#oil-light)"/>
      <path d="M0 0V6" stroke="#402634" stroke-width="1.4"/>
      <circle r="8" fill="url(#oil-light)"/>
      <path d="M-1.8-2H1.8L1.4 1H-1.4Z" stroke="#c46627" fill="#fff799" stroke-width=".7"/>
      <path d="M-2-2L0-4 2-2Z" fill="#794132"/>
      <path d="M-3 6h5m-2 1h3" stroke="#ffe986" stroke-width="1.15" stroke-linecap="round"/>
    </g>
  </defs>
  <g ${lit(day, "amber")}><rect width="500" height="265" fill="url(#apricot)"/></g>
  <g ${lit(day, "twilight")}><rect width="500" height="265" fill="url(#indigo)"/></g>`;
}
