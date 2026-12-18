import { chapter } from "./levels.ts";
import type { Level, Frame, Problem } from "./core.ts";
/** Trusted, authored catalog only: player-entered text never becomes SVG markup. */
export function chart(l: Level, f: Frame, problem?: Problem): string {
  const point = (id: string) => {
    const p = l.ports.find((p) => p.id === id)!;
    return [p.xy[0] * 5, p.xy[1] * 2.65];
  };
  const svgPaths = l.lanes
    .map((e, i) => {
      const [x, y] = point(e.a),
        [x2, y2] = point(e.b);
      const gated = e.phases.length !== l.period;
      return (
        '<path d="M' +
        x +
        " " +
        y +
        " L" +
        x2 +
        " " +
        y2 +
        '" stroke="' +
        (problem?.lane === i ? "#ffbd80" : gated ? "#f4d288" : "#9ed1c3") +
        '" stroke-width="4" ' +
        (gated ? 'stroke-dasharray="7 6"' : "") +
        "/>"
      );
    })
    .join("");
  const ports = l.ports
    .map((p) => {
      const [x, y] = point(p.id);
      return (
        '<g transform="translate(' +
        x +
        " " +
        y +
        ')"><path d="M-21 3 Q-32 -5 -16 -12 L-6 -15 4 -13 Q20 -15 23 -5 Q30 4 14 10 L-4 12 Q-22 10 -21 3Z" fill="#e4d298" stroke="#8ab29c" stroke-width="3"/><path d="M-9 4 L-9 -6 -3 -11 3 -6 3 4Z" fill="#b16043"/><path d="M6 3 L6 -7 10 -12 14 -6 14 4Z" fill="#f7edcd"/><text y="29" text-anchor="middle" fill="#fff6dd" style="font:600 12px system-ui;paint-order:stroke;stroke:#124553;stroke-width:3px">' +
        p.name +
        "</text></g>"
      );
    })
    .join("");
  const boats = f.hulls
    .map((h, index) => {
      let x = 0,
        y = 0;
      if (h.port) {
        [x, y] = point(h.port);
      } else {
        const e = l.lanes[h.lane];
        const [a, b] = point(h.dest === e.a ? e.b : e.a),
          [c, d] = point(h.dest);
        const t = 1 - (h.eta - f.tick) / e.length;
        x = a + (c - a) * t;
        y = b + (d - b) * t;
      }
      const offset =
        l.boats.length === 3 ? (index - 1) * 22 : h.id === "A" ? -12 : 12;
      const color =
        h.id === "A"
          ? ["#fff5df", "#e68059"]
          : h.id === "B"
            ? ["#ffbd82", "#c0e3d9"]
            : ["#c6db8c", "#b9dbea"];
      return (
        '<g transform="translate(' +
        (x + offset) +
        " " +
        (y - 16) +
        ')"><path d="M-10 1 L9 1 6 7 -6 7Z" fill="' +
        color[0] +
        '" stroke="#102f39"/><path d="M-2 0V-12L6 -5 -2 -5" fill="' +
        color[1] +
        '"/><text y="-14" text-anchor="middle" fill="white" style="font:bold 10px system-ui">' +
        h.id +
        "</text></g>"
      );
    })
    .join("");
  return (
    '<svg viewBox="0 0 500 265" role="img" aria-label="Схема островов и лодок на такте ' +
    f.tick +
    '"><defs><pattern id="sea" width="34" height="21" patternUnits="userSpaceOnUse"><path d="M3 13q3 -3 6 0t6 0" stroke="#659795" opacity=".32" fill="none"/></pattern></defs><rect width="500" height="265" fill="#104651"/><rect width="500" height="265" fill="url(#sea)"/><rect x="9" y="9" width="482" height="247" rx="3" stroke="#71938a" opacity=".56" fill="none"/><text x="21" y="29" fill="#bfd9c9" font-size="10" letter-spacing="3">ПОРТОВАЯ СЛУЖБА</text><g>' +
    svgPaths +
    ports +
    boats +
    '</g><text x="477" y="242" text-anchor="end" fill="#c2d8c8" font-size="10">АРХ. ' +
    chapter(l.id).number +
    "</text></svg>"
  );
}
