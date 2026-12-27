import type { BoatPose, Layout } from "./chart-layout.ts";
import type { Sample } from "./chart-motion.ts";

// Original silhouettes drawn in the same local waterline coordinates.
// Keep the masthead clear on the right for the mail and the centre for A/B/C.
const boats = {
  A: {
    color: "#e04a2e", shadow: "#962d21",
    mast: `<path d="M-14-3L-1-25 16-3" fill="none" stroke="#573732" stroke-width=".65"/>
      <path d="M-1 0v-31" stroke="#51342d" stroke-width="1.8"/>
      <path d="M-.7-7v-22" stroke="#ffc570" stroke-width=".55"/>
      <circle cx="-1" cy="-31" r="1" fill="#ffcf71"/>`,
    flag: `<path d="M-2-31Q-8-29-15-31l3 3-3 4q7 2 13-1Z" fill="#e83a20" stroke="#fff1cb" stroke-width=".8"/>
      <path d="M-12-29Q-10-30-8-28Q-6-30-4-29L-8-26Z" fill="#fff9d5"/>`,
    sails: `<path d="M-2-24Q-16-17-15-4L-2-6Z" fill="#fff0c8" stroke="#6b4530" stroke-width=".9"/>
      <path d="M-3-22Q-12-15-12-5L-3-7Z" fill="#ffc67d"/>
      <path d="M-4-22Q-11-14-9-6L-3-7Z" fill="#fffae0"/>
      <path d="M-15-7Q-14-18-3-23Q-10-15-11-6ZM-9-18L-5-20-7-15Z" fill="#e04a2e"/>
      <path d="M0-25Q15-18 15-4L0-3Z" fill="#fffbe9" stroke="#653c32" stroke-width=".95"/>
      <path d="M1-22Q11-14 10-4L1-3Z" fill="#ffd99e"/>
      <path d="M2-22Q13-15 12-4L14-4Q15-16 2-22Z" fill="#ec4d31"/>
      <path d="M0-24Q12-15 12-5" fill="none" stroke="#fffcf4" stroke-width="1.1"/>
      <path d="M-13-14Q-7-12-2-14M1-15Q7-13 12-15M-15-9Q-7-8-2-10M1-10Q7-8 14-10" fill="none" stroke="#b94428" stroke-width=".65"/>
      <path d="M0-25L16-3M-14-4L13-3" fill="none" stroke="#63342b" stroke-width=".65"/>`,
    body: `<path d="M-15-4Q-6-1 4-3L17-5Q15 4 9 6H-6Q-13 6-15-4Z" fill="#962d21" stroke="#182f40" stroke-width="1.25"/>
      <path d="M-14-3Q-6 0 16-4Q13 4 0 4H-9Z" fill="#e04a2e"/>
      <path d="M-14-3Q2 0 16-4" stroke="#fff2d1" stroke-width="1.8" fill="none"/>
      <path d="M-9 3Q3 6 12 1M13 1l2-5" fill="none" stroke="#ffc062"/>
      <path d="M-7 .5h.1m4 .3h.1M1 .8h.1M6 .3h.1" stroke="#451e25" stroke-width="2" stroke-linecap="round"/>
      <circle cx="-11" cy="-2" r="2.3" fill="#8c2824" stroke="#fff1d1" stroke-width="1.1"/>
      <path d="M-11-5v2m0 2v2M-14-2h2m2 0h2M11-1l1 2" stroke="#d9382a" stroke-width="1.2"/>`,
    bow: `<path d="M0-27Q-10-21-10-4L0-2 10-4Q9-22 0-27Z" fill="#fff4d2" stroke="#64322d"/>
      <path d="M-8-6Q-8-18-2-23M8-6Q8-18 2-23" fill="none" stroke="#e04a2e" stroke-width="2"/>`,
  },
  B: {
    color: "#ec9b28", shadow: "#914720",
    mast: `<path d="M-1-1v-31M-14-21L11-19" stroke="#523025" stroke-width="1.6"/>
      <path d="M-15-3L-1-28 15-3" fill="none" stroke="#764633" stroke-width=".75"/>
      <path d="M-1-31v9" stroke="#ffc46d" stroke-width=".6"/>`,
    flag: `<path d="M-2-31Q-8-32-13-31V-23Q-7-24-2-23Z" fill="#ee9d23" stroke="#fff3c2" stroke-width=".85"/>
      <path d="M-12-30H-9V-24H-12Z" fill="#774025"/>
      <path d="M-6-30l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" fill="#fff4cb"/>`,
    sails: `<path d="M-13-21L10-19Q8-15 13-12L-14-13Q-11-16-13-21Z" fill="#ffecb1" stroke="#76422f" stroke-width=".95"/>
      <path d="M-12-20L9-18 10-15Q-3-13-12-17ZM-11-12Q1-7 10-11L11-8Q-1-5-12-9Z" fill="#ffaf29"/>
      <path d="M-13-13L11-12Q10-9 15-4L-16-5Z" fill="#fff6da" stroke="#7c4631" stroke-width=".85"/>
      <path d="M-13-12L-9-12-11-5H-15ZM8-11H11L14-5H10Z" fill="#f3a021"/>
      <path d="M-5-20l-1 14M4-19l4 13" stroke="#e89725" stroke-width="2.7"/>
      <path d="M-10-20L-8-13-12-5M7-19L6-12 11-4" stroke="#fffddf" fill="none" stroke-width="1.4"/>
      <path d="M-14-21L12-19M-15-13L13-12M-16-5L15-4" fill="none" stroke="#613926" stroke-width="1.1"/>
      <path d="M-11-13v2m19-1v2" stroke="#ffe686" stroke-width="1.7"/>`,
    body: `<path d="M-16-6H-9L-7-3L9-2 11-4H16L14 3 10 6H-12L-16 2Z" fill="#914720" stroke="#152d3d" stroke-width="1.3"/>
      <path d="M-15-4H-9L-8-2H10L12-3H15L13 3H-14Z" fill="#ec9b28"/>
      <path d="M-16-5H-10L-8-2H10L12-3H16M-11 4H11" fill="none" stroke="#fff2c6" stroke-width="1.4"/>
      <path d="M-11-3V3M-8-1V3M-4-1V3M0-1V3M4-1V3M8-1V3M12-2V3" stroke="#6d391d" stroke-width="1.6"/>
      <path d="M-9 0H9M-9 2H9" stroke="#703a20"/><path d="M-15-5v4M13-5v3M-7 1h2m2 0h2m2 0h2m2 0h2" stroke="#ffe086" stroke-width="1.7"/>`,
    bow: `<path d="M-11-22H11L9-15 12-5H-12L-9-15Z" fill="#fff5d7" stroke="#713e24"/>
      <path d="M-10-18H10M-11-9H11" stroke="#ee9d23" stroke-width="3"/>
      <path d="M-12-22H12M-10-14H10" stroke="#58351f"/>`,
  },
  C: {
    color: "#5588cc", shadow: "#254b86",
    mast: `<path d="M2 1L-3-31M-16-3L-3-25L16-3" fill="none" stroke="#132f49" stroke-width="1"/>
      <path d="M0-11L-3-31" stroke="#4b3740" stroke-width="1.65"/>`,
    flag: `<path d="M-3-31L-17-29-12-27-16-26-2-24Z" fill="#3478ca" stroke="#fff6da" stroke-width=".85"/>
      <path d="M-12-28L-5-29V-26Z" fill="#bdeaff"/>`,
    sails: `<path d="M-3-25L-16-4 1-5Z" fill="#99cff7" stroke="#233c63" stroke-width=".9"/>
      <path d="M-4-22L-15-5-10-6Z" fill="#316bb7"/>
      <path d="M-6-17L-10-6-6-7Z" fill="#fffbe0"/>
      <path d="M-2-25Q10-21 16-4L2-4Z" fill="#fffced" stroke="#1a345a" stroke-width=".95"/>
      <path d="M-1-23Q7-15 12-5H6Z" fill="#569ce1"/>
      <path d="M0-23Q10-17 15-5L11-8ZM5-14L8-7 4-8Z" fill="#1f528c"/>
      <path d="M-15-4L-2-25 17-3" fill="none" stroke="#162f4f" stroke-width=".75"/>
      <path d="M-13-6L-6-13M-10-12L-5-17M7-10l4 3M8-15l5 4" stroke="#e9ffff" stroke-width="1.2"/>`,
    body: `<path d="M-16-2H8L17-6 12 3-10 6Z" fill="#254b86" stroke="#172847" stroke-width="1.2"/>
      <path d="M-15 0L-9 2 17-3 14 2 9 6H-9Z" fill="#5588cc" stroke="#112541" stroke-width="1.3"/>
      <path d="M-14 0L-6 1 16-4 12 0 6 2-9 3Z" fill="#e9fcff"/>
      <path d="M-9 0L4-1 0 2ZM6 5L14 0 10 5Z" fill="#2b65bc"/>
      <path d="M-12 1l4 4M-7 1l3 4" stroke="#173d75" stroke-width="1.4"/>
      <path d="M1 4L8 2 5 4ZM-7 5L-2 3-4 5Z" fill="#99e5ed"/>`,
    bow: `<path d="M0-27L-11-4H11Z" fill="#e5f9ff" stroke="#204361"/>
      <path d="M0-25L-9-6H-4ZM0-25L9-6H4Z" fill="#427ed0"/>`,
  },
};

const waterline = (color: string) => `<path d="M-14 7h23l-6 2h-7l-4 1Z" fill="${color}" opacity=".54"/>
  <path d="M-17 5q4 3 8 1t7 0q4 1 8 0t7 0l4-2M-13 8h3m3 1h2m7 0h5m4-1h2" fill="none" stroke="#dcfff7" stroke-width="1.2"/>`;

const shipId = (id: string) => id === "B" || id === "C" ? id : "A";

/** Decorative inline SVG. No IDs or CSS dependencies, safe to repeat in the UI. */
export function boatMiniature(id: string) {
  const ship = boats[shipId(id)];
  return `<svg viewBox="-22 -33 44 44" width="44" height="44" aria-hidden="true" focusable="false"
    xmlns="http://www.w3.org/2000/svg" stroke-linejoin="round">
    <ellipse cy="7" rx="17" ry="2.5" fill="#0b475a" opacity=".3"/>
    ${ship.mast}${ship.flag}${ship.sails}${ship.body}${waterline(ship.color)}
  </svg>`;
}

// Mount the drawings once. Every tick updates only the references and poses.
export function shipSymbols(ids: string[]) {
  return `<defs>
    <g id="fleet-wash">
      <path fill="#0e5977" opacity=".48" d="M-3 0Q-12-7-41-10L-26 0-42 10Q-13 8-3 0Z"/>
      <path fill="#6fffe8" opacity=".73" d="M-4 0Q-17-9-40-8L-28-5-34-3-14 0-37 4-29 5-42 9Q-16 8-4 0Z"/>
      <path fill="#effffc" d="M-6 0Q-19-3-32-7L-24-4-39-6-22-2ZM-9 1Q-21 6-37 8L-31 5-40 6-21 2Z"/>
      <path d="M-6-2Q-15-7-27-8M-6 2Q-16 7-28 8M-16 0h-6m-3 0h-3m-5-9h-3M-44 4h2m8 6h-3"
        fill="none" stroke="#ddfffa" stroke-width="1.5" stroke-linecap="round"/>
    </g>
    <g id="fleet-splash">
      <path d="M8 6Q16 5 19-3L18 3 23 0Q22 5 16 6L24 5 17 8Z" fill="#e1fff5"/>
      <path d="M18-4l1-1m2 3 2-1m1 5h1M16 7l5-1" stroke="#e1fff5" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <g id="fleet-cleat">
      <path d="M22-2V6" stroke="#482d2b" stroke-width="4"/>
      <path d="M21-1V5" stroke="#dc8852" stroke-width="1.4"/>
      <ellipse cx="22" cy="-2" rx="2.3" ry="1.3" fill="#ffdc9d" stroke="#51352d"/>
      <path d="M13-2Q17 7 23 0" fill="none" stroke="#523634" stroke-width="2.8"/>
      <path d="M13-2Q17 7 23 0" fill="none" stroke="#ffdda4" stroke-width="1.4"/>
      <path d="M13-2Q17 7 23 0" fill="none" stroke="#ad6b37" stroke-dasharray=".65 1.1" stroke-width="1.4"/>
    </g>
    ${ids.map(id => {
      const ship = boats[shipId(id)];
      const front = id === "C" ? "M-11-4H11L9 6H4L3 1H-3L-4 6H-9Z"
        : id === "B" ? "M-12-4H12L10 5 4 7H-4L-10 5Z" : "M-10-2L0-5 10-2 6 5 0 8-6 5Z";
      return `<g id="fleet-${id}-mast">${ship.mast}</g>
        <g id="fleet-${id}-flag">${ship.flag}</g>
        <g id="fleet-${id}-sails">${ship.sails}</g>
        <g id="fleet-${id}-body">${ship.body}${waterline(ship.color)}</g>
        <g id="fleet-${id}-bow">
          <path d="M0-31V0" stroke="#503430" stroke-width="1.7"/>
          <circle cy="-30" r="1.3" fill="#ffdf80"/>
          ${ship.bow}
          <path fill="${ship.color}" stroke="#123442" stroke-width="1.2" d="${front}"/>
          <path fill="${ship.shadow}" d="${front}" transform="scale(.75 .78)"/>
          <path fill="none" stroke="#fff6c5" stroke-width="1.5" d="M-10-2L0-4 10-2M0-4V5"/>
          <path d="M-8-1l3 2m10 0 3-2" stroke="#ffc575" stroke-width="1.7"/>
          <path fill="#d0fff6" d="M-2 8Q-11 7-14-1L-14 4-17 2Q-15 9-2 8M2 8Q11 7 14-1L14 4 17 2Q15 9 2 8"/>
        </g>`;
    }).join("")}
  </defs>`;
}

const tension = (docked: boolean) => docked ? .91 : 1;

export function vessel(pose: BoatPose, map: Layout, fleet: BoatPose[], accent?: string) {
  const { hull, reverse, x } = pose;
  const center = hull.port && map.point(hull.port)[0];
  // Leave the middle berth free on crowded piers.
  const moor = center && !fleet.some(p => p.hull.port === hull.port && p.x === center);
  const ref = "#fleet-" + hull.id;
  return `<g stroke-linejoin="round">
    <g data-wake="" opacity="0"><use href="#fleet-wash"/></g>
    <ellipse cy="6" rx="16" ry="3.4" fill="#0a4855" opacity=".61"/>
    ${accent ? `<ellipse cy="5" rx="17" ry="5.4" fill="none" stroke="${accent}" stroke-width="1.7"/>` : ""}
    <g data-prow="" opacity="0"><use href="${ref}-bow"/></g>
    <g data-bearing="" transform="scale(${reverse ? -1 : 1} 1)">
      <use href="${ref}-mast"/>
      <g data-burgee=""><use href="${ref}-flag"/></g>
      <g data-sails="" transform="scale(${tension(!!hull.port)} 1)"><use href="${ref}-sails"/></g>
      <use href="${ref}-body"/>
      <g data-spray="" opacity="0"><use href="#fleet-splash"/></g>
    </g>
    ${moor ? `<g transform="scale(${center > x ? 1 : -1} 1)"><g data-moor=""><use href="#fleet-cleat"/></g></g>` : ""}
  </g>`;
}

// Tangents in the boat's local space, independent of which way the art faces.
// Unwrap angles across ±180° to avoid spinning the foam on westbound curves.
export function wakeFrames(samples: Sample[], scale: number): Keyframe[] {
  let angle: number | undefined;
  const hold = samples[1].x === samples[0].x && samples[1].y === samples[0].y ? samples[1].offset : 0;
  return samples.map(({ offset, roll }, i) => {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const heading = Math.atan2(dy, dx) * 180 / Math.PI - roll;
    angle = heading + 360 * Math.round(((angle ?? heading) - heading) / 360);
    // A long passage can hit full speed almost immediately. The foam still
    // needs distance to grow and fans out as the hull slows at the other end.
    const t = Math.max(0, (offset - hold) / (1 - hold));
    const strength = t > 0 ? Math.min(1, 4 * t, 4 * (1 - t),
      Math.hypot(dx, dy) / ((b.offset - a.offset) * scale * 185)) : 0;
    return { offset, opacity: strength * .94,
      transform: `translateY(6px) rotate(${angle.toFixed(2)}deg) scale(${.32 + strength * .68},${.5 + strength * .32 + .37 * t}) skewX(${(roll * 3).toFixed(2)}deg)` };
  });
}

// Rigging stands still during handoff. Inflate each sail around its masthead,
// let the pennant snap in the gust and take in slack again at the landing.
export function rigging(start: BoatPose, end: BoatPose, pickup: boolean) {
  const hold = pickup ? .34 : 0;
  const at = (t: number) => hold + t * (1 - hold);
  const fullness = end.hull.id === "B" ? 1.08 : end.hull.id === "C" ? 1.13 : 1.16;
  const cloth = (width: number, skew: number, offset: number) => ({
    offset, transform: `scaleX(${width}) skewX(${skew}deg)`, transformOrigin: "-1px -23px",
  });
  const flag = (angle: number, offset: number) => ({
    offset, transform: `skewY(${angle}deg)`, transformOrigin: "-2px -28px",
  });
  return {
    sails: [
      cloth(tension(!!start.hull.port), 0, 0),
      ...(pickup ? [cloth(tension(!!start.hull.port), 0, hold)] : []),
      cloth(fullness, 3, at(.34)), cloth(1.06, -2, at(.63)), cloth(1, 1, at(.82)), cloth(tension(!!end.hull.port), 0, 1),
    ],
    flag: [flag(0, 0), ...(pickup ? [flag(0, hold)] : []), flag(11, at(.32)), flag(-8, at(.52)),
      flag(5, at(.73)), flag(0, 1)],
    spray: [
      { opacity: 0, transform: "scale(.45)", offset: at(.19), transformOrigin: "12px 6px" },
      { opacity: .95, transform: "scale(1)", offset: at(.51), transformOrigin: "12px 6px" },
      { opacity: 0, transform: "scale(1.19)", offset: at(.88), transformOrigin: "12px 6px" },
    ],
  };
}

// Cross-fade the two silhouettes before the side changes sign. Only the
// artwork turns, keeping the call sign and mail readable in both directions.
export function tack(reverse: boolean) {
  const d = reverse ? -1 : 1;
  const view = (offset: number, width: number, opacity: number) => ({
    offset, opacity, transform: `scaleX(${width})`,
  });
  return {
    side: [view(0, -d, 1), view(.32, -.77 * d, 1), view(.405, -.6 * d, 0),
      view(.595, .6 * d, 0), view(.68, .77 * d, 1), view(1, d, 1)],
    bow: [view(0, .6, 0), view(.28, .8, 0), view(.36, .97, 1), view(.5, 1.06, 1),
      view(.64, .97, 1), view(.72, .8, 0), view(1, .6, 0)],
  };
}
