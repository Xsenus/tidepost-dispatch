import type { Frame, Hull, Level } from "./core.ts";
import type { BoatPose, Layout, Point } from "./chart-layout.ts";

export type Cargo = "waiting" | "ready" | "aboard" | "delivered";

// The simulation starts eta at zero, assigns it on departure and retains
// the last ETA while docked. Even a return to the original port therefore
// keeps the letter aboard. This also works when seeking to an arbitrary tick.
export function cargo(level: Level, frame: Frame, hull: Hull): Cargo {
  if (hull.arrived !== null) return "delivered";
  const from = level.boats.find(b => b.id === hull.id)!.from;
  if (!from || hull.eta > 0) return "aboard";
  const arrived = frame.hulls.find(h => h.id === from)!.arrived;
  return arrived !== null && arrived < frame.tick ? "ready" : "waiting";
}

// Only the first accepted departure picks up mail. Never infer a handoff
// from occupancy alone or the scheduled command on a blocked tick.
export function sender(level: Level, previous: Hull[], hull: Hull, tick: number) {
  const boat = level.boats.find(b => b.id === hull.id)!;
  if (!boat.from || !hull.eta) return;
  const before = previous.find(h => h.id === hull.id)!;
  const source = previous.find(h => h.id === boat.from)!;
  if (before.eta || before.port !== boat.start || source.port !== boat.start ||
      source.arrived === null || source.arrived >= tick - 1) return;
  return source.id;
}

const descriptions: Record<Cargo, string> = {
  waiting: "ожидает письмо", ready: "может забрать письмо",
  aboard: "письмо на борту", delivered: "письмо доставлено",
};

function together(frame: Frame, hull: Hull) {
  return hull.arrived !== null && frame.hulls.some(h => h.id !== hull.id && h.arrived === hull.arrived);
}

export function mailDescription(level: Level, frame: Frame) {
  const group = frame.hulls.filter(h => together(frame, h));
  return ". " + frame.hulls.map(h => h.id + " — " + descriptions[cargo(level, frame, h)]).join(". ") +
    (group.length ? ". Одновременная доставка на такте " + group[0].arrived + " — " + group.map(h => h.id).join(", ") : "");
}

export const mailSymbols = `<defs>
  <g id="dispatch-mail" stroke-linejoin="round">
    <path d="M-8-5H8V6H-8Z" fill="#f5ce82" stroke="#492d26" stroke-width="1.5"/>
    <path d="M-8 5l7-6h2l7 6Z" fill="#fff2c9" stroke="#c18252" stroke-width=".8"/>
    <path d="M-8-5L0 1 8-5Z" fill="#fffdf0" stroke="#79422d" stroke-width="1.1"/>
    <path d="M-2 1l-1 4 2-1 1 1 1-1 2 1-1-4Z" fill="#ab2c1d"/>
    <circle cy="1" r="2.4" fill="#ec482b" stroke="#872d20" stroke-width=".8"/>
    <path d="M-1 1q.2-1.2 1.5-1.2" fill="none" stroke="#ffe1a7" stroke-linecap="round"/>
  </g>
  <g id="postmark" stroke-linejoin="round">
    <path d="M0-9 3-8 6-8 8-5 8-2 9 1 8 4 6 7 3 7 0 9-3 7-6 7-8 4-9 1-8-2-8-5-6-8-3-8Z" transform="scale(.93)" fill="#145244" stroke="#ffedbc" stroke-width="1.25"/>
    <circle r="6.6" fill="#117053" stroke="#a9d6a0" stroke-width=".85"/>
    <path d="M-3.5 0l2.5 2.4 4.6-5" fill="none" stroke="#fffadc" stroke-linecap="round" stroke-width="2.1"/>
  </g>
  <g id="paired-postmark" stroke-linejoin="round">
    <path d="M-5-8H5L8-5V5L5 8H-5L-8 5V-5Z" fill="#ffd354" stroke="#623417" stroke-width="1.6"/>
    <path d="M-7-4L-4-7H4L7-4" fill="none" stroke="#fff5af"/>
    <circle r="6.3" fill="#0b5947"/>
    <path d="M-4.5 0l2 2.5 3.2-5M-.5 1l1.4 1.5 3.6-5" fill="none" stroke="#fff7c6" stroke-linecap="round" stroke-width="1.9"/>
  </g>
</defs>`;

// At a narrow crossing the mast may touch a neighbouring nameplate.
// Keep the seal beside the hull there, leaving the sail letter visible.
export function mailOffset(pose: BoatPose, map: Layout, occupied?: Point[]): Point {
  if (!occupied && pose.mail) return pose.mail;
  const s = Math.max(1, map.size);
  const side = pose.reverse ? -1 : 1;
  const candidates: Point[] = [[6 * side, -28], [-8 * side, -26], [-8 * side, -25],
    [14 * side, -21], [-14 * side, -21], [14 * side, -19], [-14 * side, -19],
    [-14 * side, -2], [14 * side, -2]];
  return candidates.find(([dx, dy]) => {
    const x = pose.x + dx * s, y = pose.y + dy * s;
    return x >= 9 * s && x <= 500 - 9 * s && y >= 9 * s && y <= 265 - 9 * s &&
      !occupied?.some(([u, v]) => Math.abs(x - u) < 18 * s && Math.abs(y - v) < 18 * s) &&
      map.labels.every(label => Math.abs(x - label.x) >= label.width / 2 + 9 * s ||
        Math.abs(y - label.y) >= label.font * .76 + 9 * s);
  }) ?? candidates[0];
}

// poses() puts stationary boats first. Reserve each visible envelope's
// footprint after the turn, then reuse it for the icon and both flight ends.
export function placeMail(level: Level, frame: Frame, fleet: BoatPose[], map: Layout) {
  const occupied: Point[] = [];
  const scale = Math.max(1, map.size);
  for (const pose of fleet) {
    const [dx, dy] = pose.mail = mailOffset(pose, map, occupied);
    if (cargo(level, frame, pose.hull) !== "waiting")
      occupied.push([pose.x + scale * dx, pose.y + scale * dy]);
  }
}

export function marker(pose: BoatPose, state: Cargo, map: Layout, frame?: Frame) {
  const seal = state === "delivered";
  const paired = seal && frame && together(frame, pose.hull);
  // Keep transforms on a parent, independent of the animated local graphic.
  return `<g data-cargo="${state}" transform="translate(${mailOffset(pose, map)})">
    ${state === "ready" ? '<path d="M-7-2L0-7 7-2V5H-7ZM-7-2L0 2 7-2" stroke="#ffe99a" fill="#0c495a" stroke-width="1.5" stroke-linejoin="round"/>' : ""}
    ${seal || state === "aboard" ? `<g data-letter="" opacity="${seal ? 0 : 1}"><use href="#dispatch-mail"/></g>` : ""}
    ${seal ? `<g data-delivered=""><use href="#${paired ? "paired-" : ""}postmark"/></g>` : ""}
  </g>`;
}

// Animate in the receiver's mast coordinates. The boat stays at its berth
// for the first part of a transfer before following the channel.
export function letterFlight(source: BoatPose | undefined, start: BoatPose, target: BoatPose, map: Layout) {
  const keys: Keyframe[] = [];
  if (source) {
    const scale = Math.max(1, map.size);
    const [sx, sy] = mailOffset(source, map), [tx, ty] = mailOffset(target, map);
    const dx = (source.x - start.x) / scale + sx - tx;
    const dy = (source.y - start.y) / scale + sy - ty;
    // Keep the crest below the chart edge, including on a sloped pass.
    const lift = Math.max(0, Math.min(14, Math.abs(dx) * .35, start.y / scale + ty + Math.min(0, dy) - 11));
    const arc = (offset: number, p: number, angle: number, zoom: number) => ({
      offset, opacity: 1,
      transform: `translate(${dx * p}px, ${dy * p - 4 * lift * p * (1 - p)}px) rotate(${dx > 0 ? -angle : angle}deg) scale(${zoom})`,
    });
    keys.push(
      { offset: 0, transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(.65)`, opacity: 0 },
      arc(.065, .86, -12, 1), arc(.18, .5, 0, 1.26), arc(.28, .1, 10, 1.06),
      { offset: .34, transform: "none", opacity: 1 },
    );
  } else keys.push({ offset: 0, opacity: 1 });
  if (target.hull.arrived !== null) {
    // The stamp runs for 1.2 ticks. Keep the envelope under the press
    // until the ink covers it, including when pickup and delivery coincide.
    keys.push({ offset: .9, transform: "none", opacity: 1 },
      { offset: .996, transform: "scale(.72)", opacity: 0 });
  }
  keys.push({ offset: 1, opacity: target.hull.arrived === null ? 1 : 0 });
  return keys;
}

export const stamping: Keyframe[] = [
  { opacity: 0, transform: "rotate(-16deg) scale(1.34)" },
  { opacity: 0, offset: .65, transform: "rotate(-16deg) scale(1.34)" },
  { opacity: 1, offset: .83, transform: "rotate(2deg) scale(.9)" },
  { opacity: 1, offset: .91, transform: "scale(1.04)" },
  { opacity: 1, transform: "none" },
];
