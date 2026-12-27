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

export function mailDescription(level: Level, frame: Frame) {
  return ". " + frame.hulls.map(h => h.id + " — " + descriptions[cargo(level, frame, h)]).join(". ");
}

export const mailSymbols = `<defs>
  <g id="dispatch-mail" stroke-linejoin="round">
    <path d="M-8-5H8V6H-8Z" fill="#f5ce82" stroke="#492d26" stroke-width="1.5"/>
    <path d="M-8 5l7-6h2l7 6Z" fill="#fff2c9" stroke="#c18252" stroke-width=".8"/>
    <path d="M-8-5L0 1 8-5Z" fill="#fffdf0" stroke="#79422d" stroke-width="1.1"/>
    <circle cy="1" r="2" fill="#d84228" stroke="#872d20" stroke-width=".6"/>
    <path d="M-1 1l1-1" stroke="#ffae70"/>
  </g>
  <g id="postmark" stroke-linejoin="round">
    <path d="M0-9 3-8 6-8 8-5 8-2 9 1 8 4 6 7 3 7 0 9-3 7-6 7-8 4-9 1-8-2-8-5-6-8-3-8Z" fill="#145244" stroke="#ffedbc" stroke-width="1.25"/>
    <circle r="6.6" fill="#117053" stroke="#a9d6a0" stroke-width=".85"/>
    <path d="M-3.5 0l2.5 2.4 4.6-5" fill="none" stroke="#fffadc" stroke-linecap="round" stroke-width="2.1"/>
  </g>
</defs>`;

// At a narrow crossing the mast may touch a neighbouring nameplate.
// Keep the seal beside the hull there, leaving the sail letter visible.
export function mailOffset(pose: BoatPose, map: Layout): Point {
  const s = Math.max(1, map.size);
  const side = pose.reverse ? -1 : 1;
  const candidates: Point[] = [[9 * side, -26], [5 * side, -26], [-5 * side, -26],
    [14 * side, -21], [-14 * side, -21], [14 * side, -19], [-14 * side, -19],
    [14 * side, -2], [-14 * side, -2]];
  return candidates.find(([dx, dy]) => {
    const x = pose.x + dx * s, y = pose.y + dy * s;
    return x >= 9 * s && x <= 500 - 9 * s && y >= 9 * s &&
      map.labels.every(label => Math.abs(x - label.x) >= label.width / 2 + 9 * s ||
        Math.abs(y - label.y) >= label.font * .76 + 9 * s);
  }) ?? candidates[0];
}

export function marker(pose: BoatPose, state: Cargo, map: Layout) {
  const seal = state === "delivered";
  // Keep transforms on a parent, independent of the animated local graphic.
  return `<g data-cargo="${state}" transform="translate(${mailOffset(pose, map)})">
    ${state === "ready" ? '<path d="M-7-5H7V5H-7ZM-7-5L0 1 7-5" stroke="#ffe99a" fill="#0c495a" stroke-width="1.5" stroke-linejoin="round"/>' : ""}
    ${seal || state === "aboard" ? `<g data-letter="" opacity="${seal ? 0 : 1}"><use href="#dispatch-mail"/></g>` : ""}
    ${seal ? '<g data-delivered=""><use href="#postmark"/></g>' : ""}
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
    const lift = Math.max(-13, 10 - start.y / scale - ty);
    keys.push(
      { offset: 0, transform: `translate(${dx}px, ${dy}px) scale(.65)`, opacity: 0 },
      { offset: .075, transform: `translate(${dx * .84}px, ${dy * .84 + lift * .65}px) rotate(-10deg)`, opacity: 1 },
      { offset: .18, transform: `translate(${dx * .48}px, ${dy * .48 + lift}px) rotate(6deg) scale(1.4)`, opacity: 1 },
      { offset: .34, transform: "none", opacity: 1 },
    );
  } else keys.push({ offset: 0, opacity: 1 });
  if (target.hull.arrived !== null) {
    keys.push({ offset: .74, transform: "none", opacity: 1 },
      { offset: .84, transform: "scale(.68)", opacity: 0 });
  }
  keys.push({ offset: 1, opacity: target.hull.arrived === null ? 1 : 0 });
  return keys;
}

export const stamping: Keyframe[] = [
  { opacity: 0, transform: "rotate(-24deg) scale(1.6)" },
  { opacity: 0, offset: .65, transform: "rotate(-24deg) scale(1.6)" },
  { opacity: 1, offset: .83, transform: "rotate(4deg) scale(.92)" },
  { opacity: 1, transform: "none" },
];
