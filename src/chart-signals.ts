import type { BoatPose, Layout } from "./chart-layout.ts";
import type { Frame } from "./core.ts";

// Twin lights form a pair. With three boats, a compass rose crowns the arc.
// The translucent fan sits behind the fairways, labels and vessels.
const symbols = `<defs>
  <linearGradient id="shaft">
    <stop stop-color="#fff193" stop-opacity="0"/><stop offset=".5" stop-color="#fffed3"/>
    <stop offset="1" stop-color="#ffb343" stop-opacity="0"/>
  </linearGradient>
  <radialGradient id="spark">
    <stop stop-color="#fffed6"/><stop offset=".4" stop-color="#ffbe4e" stop-opacity=".85"/>
    <stop offset="1" stop-color="#fc7a46" stop-opacity="0"/>
  </radialGradient>
  <g id="salute-star">
    <circle r="17" fill="url(#spark)"/>
    <path d="M0-10 3-3 10 0 3 3 0 10-3 3-10 0-3-3Z" fill="#ffd15c" stroke="#532c36" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M0-8 2-2 8 0 2 2 0 8-2 2-8 0-2-2Z" fill="#fff9ce"/>
    <path d="M0-5 3 0 0 5-3 0Z"/>
  </g>
</defs>`;

export function salute(frame: Frame, map: Layout, fleet: BoatPose[]) {
  const arrived = frame.hulls.filter(h => h.arrived === frame.tick);
  const count = arrived.length;
  if (count < 2) return "";
  arrived.sort((a, b) => map.point(a.port)[0] - map.point(b.port)[0]);
  // Keep the whole constellation in the sky. Look for the clearest gap
  // above the receiving ports, including clearance for cargo on tall masts.
  const half = count === 3 ? 38 : 26;
  const target = arrived.reduce((sum, h) => sum + map.point(h.port)[0], 0) / count;
  let center = 250, cost = Infinity;
  for (let x = 50; x <= 450; x += 5) {
    if (map.title !== undefined && x >= map.title - half - 10 && x <= map.title + half + 145) continue;
    const gap = (u: number, v: number, w: number) =>
      Math.max(0, Math.min(half + w - Math.abs(x - u), 36 - v));
    let score = Math.abs(target - x) + Math.abs(x - 250) * .3;
    for (const l of map.labels) score += 80 * gap(l.x, l.center[1] - 39 * map.size, 17 * map.size);
    for (const p of fleet) score += 150 * gap(p.x, p.y - 38 * Math.max(1, map.size), 22);
    if (score < cost) { center = x; cost = score; }
  }
  const offset = (i: number) => center + (i - (count - 1) / 2) * 23;
  const rays = Array.from(new Set(arrived.map(h => h.port)), port => {
    const [x, y] = map.point(port);
    const xs = arrived.map((h, i) => h.port === port ? offset(i) : 0).filter(Boolean);
    const dx = (xs[0] + xs[xs.length - 1]) / 2 - x;
    const top = y - 23 * map.size, dy = top - 23;
    const length = Math.hypot(dx, dy);
    const w = Math.min(20, length * .28);
    return `<g transform="translate(${x},${top}) rotate(${Math.atan2(dx, dy) * 180 / Math.PI})">
      <g data-ray="${port}" opacity=".37">
        <path fill="url(#shaft)" d="M0 0L${-w} ${-length}H${w}Z"/>
        <path d="M0 0L-1 ${-length}H2Z" fill="#fffabc" opacity=".6"/>
      </g>
    </g>`;
  }).join("");
  const stars = arrived.map(({ id }, i) => {
    const crown = count === 3 && i === 1;
    return `<g transform="translate(${offset(i)},${crown ? 19 : 24})">
      <g data-star="${id}" fill="${id === "A" ? "#d83c24" : id === "B" ? "#ee9119" : "#2767c2"}">
        ${crown ? '<path d="M-9-9L0-4 9-9 4 0 9 9 0 4-9 9-4 0Z" fill="#fff1a1" stroke="#673034"/>' : ""}
        <use href="#salute-star"/>
      </g>
    </g>`;
  }).join("");
  return `<g data-salute="${count}" pointer-events="none">${symbols}${rays}${stars}</g>`;
}

export function lightSignals(layer: Element, duration: number, active: Animation[]) {
  for (const target of layer.querySelectorAll("[data-ray], [data-star]")) {
    const star = target.hasAttribute("data-star");
    const start = star ? "scale(.32) rotate(-28deg)" : "scaleY(.04)";
    active.push(target.animate([
      { opacity: 0, transform: start },
      { opacity: 0, transform: start, offset: star ? .62 : .44 },
      { opacity: 1, transform: star ? "scale(1.14)" : "none", offset: star ? .82 : .7 },
      { opacity: star ? 1 : .37, transform: "none" },
    ], duration * 1.45));
  }
}
