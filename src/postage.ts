// Each sheet pairs a coastline with three small linocut subjects. No paint
// servers or shared IDs, so the same print can be shown in the book and HUD.
export const coasts = [
  "Солнечная бухта", "Снежный фьорд", "Дождливый закат", "Лунная ночь",
  "Коралловая лагуна", "Северное сияние", "Вулканический берег", "Светящийся риф",
];
const inks = [
  ["#094959","#8adcd6","#fff0ac","#e75028"],
  ["#1e3a61","#95c3e3","#fffdec","#f46d38"],
  ["#572a43","#ef8a61","#ffe994","#be3732"],
  ["#19224b","#566ba3","#ffebae","#d45457"],
  ["#06464a","#65dac5","#fff2b4","#ff674b"],
  ["#132f56","#379298","#b5ffcb","#ff9352"],
  ["#392942","#d25039","#ffbd4c","#af2537"],
  ["#15274e","#2e8093","#70faee","#fa7080"],
];

const prints = [
  // Morning light, the packet boat, a gull carrying a letter.
  '<path d="M61 36 10 24v27z" fill="L"/><path d="m30 90 16-11 21-4 24 15Z"/><path d="M50 82l5-39h14l6 39Z" fill="P"/><path d="M53 55h18l1 10H52ZM54 43V30l8-7 8 7v13Z" fill="R"/><path d="M50 43h24M52 30h20"/><path d="M58 33h8v8h-8Z" fill="L"/><path d="M62 70v10" stroke-width="6"/>',
  '<path d="M44 69V24l-28 41ZM50 29v38l32-8Z" fill="P"/><path d="M49 21v49M14 69l74-6-15 16H25Z" fill="R"/><path d="M49 21h19l-6 4 6 5H49Z" fill="R"/><path d="M25 72h42" stroke="L"/>',
  '<path d="M9 32q20-1 36 15 12-23 45-23L69 36l6 1-15 13 16 5-16 5q-19 14-34-1l-14 3 12-12 14 1Z" fill="P"/><path d="m25 55-13 5 13 3M42 62v8" fill="L"/><path d="M32 51h1" stroke-width="3"/><path d="M28 68h28v17H28Z" fill="R"/><path d="m28 68 14 10 14-10" stroke="P"/>',
  // The fjord.
  '<path d="M10 75 39 24l13 21 12-15 26 45Z" fill="P"/><path d="m39 24 4 25-8-7-13 18Zm25 6 3 23-6-6-19 26Z" fill="S" stroke="none"/><path d="m38 68 20-14 21 15v13H38Z" fill="R"/><path d="m33 68 24-16 25 16" stroke="P" stroke-width="5"/><path d="M45 70h8v7h-8z" fill="L"/>',
  '<path d="M14 55q10-13 26-3 26 11 31 7-1-13 13-15-5 10 5 18l-11 2Q59 93 17 75L9 65Z" fill="P"/><path d="M45 57q5 10 19 11-14 12-23 0M28 42q-3-14-12-16m15 16q2-16 12-14" fill="S"/><path d="m13 65 16 3M22 58h1" stroke-width="3"/>',
  '<path d="M15 82 32 31l17 51zm24 0L63 18l24 64z"/><path d="M21 60 32 31l11 28-12-8ZM47 54 63 18l15 35-15-12ZM42 71l13-20 8 6 8-6 12 20-20-8Z" fill="P"/><path d="M54 68h18v14H54Z" fill="R"/><path d="M58 75h9" stroke="L"/>',
  // Rain and the signal tower.
  '<path d="m15 49 17-19 17 19 16-9 21 10-4 33H18Z" fill="R"/><path d="M11 52 32 28l18 22 14-13 25 14" stroke-width="6"/><path d="M26 54h11v12H26Zm31 0h14v12H57Z" fill="L"/><path d="M28 83V71h8v12m24-12v12"/>',
  '<path d="M44 80v-9c-33-9-4-21-9-33-6-20 19-17 19-3-2 16 20 22 28 24-16 14-20 15-29 13v10" fill="P"/><path d="M37 31 12 44l24-5" fill="R"/><path d="M42 30h1" stroke-width="3"/><path d="m48 50 19 12-22-2Z" fill="S"/>',
  '<path d="M47 80V20m5 60V20M17 81h66L52 34m-5 0L17 81"/><path d="M46 24H14l9 10-9 9h32Z" fill="R"/><path d="M53 40h30l-6 10 6 10H53Z" fill="P"/><path d="m55 42 22 16m0-16L55 58" stroke="R" stroke-width="4"/>',
  // The moonlit sea.
  '<path d="M11 87h78L59 61 31 71Z"/><path d="M28 68V46a22 22 0 0 1 44 0v22Z" fill="P"/><path d="M25 49h50M45 26v22m9-22v22M50 55v12" stroke-width="4"/><path d="m52 34 24-15 4 7-23 15Z" fill="R"/>',
  '<path d="M17 73q32-4 33-32-3 19-33 32ZM33 80q24-6 20-21 20 12 18 21Z" fill="P"/><path d="M50 26v26M39 37h22m-11-6 6 13m0-13-12 13"/><path d="m15 76 69-4-11 11H27Z" fill="R"/>',
  '<path d="M36 77 32 47 18 23l12-1 20 16 20-16 12 1-14 24-4 30Z" fill="R"/><path d="M50 80q-30-12-19-35l18 9 20-9Q81 69 50 80Z" fill="P"/><circle cx="41" cy="57" r="5"/><circle cx="59" cy="57" r="5"/><path d="m45 63 5 8 5-8Z" fill="L"/>',
  // Coral lagoon.
  '<path d="M24 83q17-23 43-12l20 12Z" fill="L"/><path d="M48 76q11-26 2-38l6-1q11 16 1 39Z" fill="R"/><path d="M52 39Q16 17 13 45l29-6Q16 45 22 61l30-19q17-1 32 11 5-16-22-18l20-8q-24-12-30 12Z"/>',
  '<path d="M27 63Q6 35 15 32l21 7q20-18 32 0 22-6 17 5L74 61l10 19-24-10-12 10-13-11-21 9Z" fill="R"/><ellipse cx="50" cy="56" rx="23" ry="20" fill="L"/><path d="m49 43-10 9 4 12h13l6-12Zm0-1v-7m-6 29-6 7m19-7 6 7M39 52H27m35 0h12" fill="S"/>',
  '<path d="M50 81V27M50 57 27 47V31m23 34 25-9V34M28 47 16 51v-9m58 1-9-5V23M50 46l-9-9" stroke-width="10"/><path d="M50 81V27M50 57 27 47V31m23 34 25-9V34M28 47 16 51v-9m58 1-9-5V23M50 46l-9-9" stroke="R" stroke-width="6"/>',
  // Northern lights.
  '<path d="M13 83 29 44l13 12 14-17 10 9 14-14 8 49Z" fill="S"/><path d="M24 71 48 48l24 23v11H24Z" fill="R"/><path d="M17 73 48 46l30 27" stroke="P" stroke-width="5"/><path d="M40 67h15v15H40Z" fill="L"/>',
  '<path d="M24 71q18 13 48 2L80 59Q50 38 30 56L17 41q-9 12 4 22L10 78Z" fill="P"/><path d="M43 48q-5-9 9-13l9 15M49 61q-9 5-8 19 16-6 18-15" fill="R"/><circle cx="70" cy="61" r="2"/><path d="m79 63 11-4-9 9Z" fill="L"/>',
  '<circle cx="50" cy="53" r="30" fill="P"/><circle cx="50" cy="53" r="25" fill="S"/><path d="m59 29-4 28-17 20 5-29Z" fill="R"/><path d="m43 48 12 9-17 20Z" fill="L"/><circle cx="50" cy="53" r="3" fill="P"/>',
  // Basalt harbour.
  '<path d="m12 81 20-24 9-16h18l13 21 17 19Z"/><path d="M39 43h20l6 17-12-9-4 12-3-10-18 17Z" fill="L"/><path d="M48 34Q19 32 32 22q10-6 19 1 26-6 17 8Z" fill="P"/>',
  '<path d="M19 52v20h57V50H61V32H48v22ZM9 66h82L74 81H23Z" fill="R"/><path d="M24 49h24v16H24Zm27-5h8v18h-8Z" fill="P"/><path d="M27 55h16M73 40V25m0 0h13l-13 9Z"/>',
  '<path d="M50 24v16M29 81l4-40 17-8 17 8 4 40Z" fill="P"/><path d="M21 52h58M29 38 50 26l21 12Z" fill="R"/><path d="M44 79V64l6-5 6 5v14ZM41 44h18" stroke-width="4"/>',
  // Phosphorescent reef.
  '<path d="M22 56a28 28 0 1 1 56 0q-8 10-14 0-7 10-14 0-7 10-14 0-7 10-14 0Z" fill="L"/><path d="M31 64q-6 8 0 15m12-14q-6 9 1 17m11-17q6 7 0 15m12-16q5 6 1 13" stroke="L" stroke-width="3"/><path d="M36 41q4-7 11-7" stroke="P" stroke-width="5"/>',
  '<path d="M15 62q35-48 59-21l14-8-3 19-13 3q-40 33-57 7Z" fill="L"/><path d="m32 45 10-16 15 8M40 64l15 9-5-14" fill="R"/><path d="M27 56h1" stroke-width="5"/>',
  '<path d="M50 18 60 43l27 2-21 16 7 24-23-15-23 15 7-24-21-16 27-2Z" fill="R"/><path d="m50 32 5 18h17L58 59l6 13-14-9-14 9 6-13-14-9h17Z" fill="L"/>',
];

export function stampArt(index: number, issued = false) {
  const region = Math.floor(index / 3);
  const [ink, sky, glow, accent] = inks[region];
  const paper = "#fff5d3", number = String(index + 1).padStart(2, "0");
  const moon = [3,5,7].includes(region);
  const motif = prints[index].replace(/"([LSRP])"/g, (_, key: string) =>
    '"' + ({ L: glow, S: sky, R: accent, P: paper }[key]) + '"');
  return `<svg viewBox="0 0 100 118" aria-hidden="true" class="postage">
    <g fill="${paper}"><rect x="4" y="4" width="92" height="110"/>
      <path d="M4 4h92v110H4Z" stroke="${paper}" stroke-linecap="round" stroke-width="6.5" stroke-dasharray="1 7.08"/></g>
    <rect x="7" y="7" width="86" height="104" fill="${ink}"/>
    <rect x="10" y="10" width="80" height="79" fill="${sky}"/>
    <circle cx="${index%2 ? 26 : 72}" cy="29" r="13" fill="${glow}"/>
    ${moon ? `<circle cx="${index%2 ? 31 : 77}" cy="25" r="12" fill="${sky}"/>
     <path d="M22 21h.2M37 17h.2M57 22h.2M75 31h.2M80 16h.2" stroke="${paper}" stroke-linecap="round" stroke-width="2"/>` :
     `<path d="M12 32h15m-6-4h18m27 10h22M15 22h16" stroke="${paper}" opacity=".65" stroke-width="2"/>`}
    <path d="M10 44 18 49 25 46 43 60 68 54 84 43 90 46V89H10Z" fill="${ink}" opacity=".55"/>
    <path d="M10 64H90V89H10Z" fill="${ink}"/>
    <path d="M10 62H90M11 69h18m45 6h12M11 80h33m8 5h33" stroke="${glow}" opacity=".7" stroke-width="2"/>
    <g fill="${ink}" stroke="${ink}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${motif}</g>
    <path d="M10 89h80" stroke="${paper}"/>
    <g fill="${paper}" font-family="Georgia,serif" font-weight="bold">
      <text x="12" y="104" font-size="11" letter-spacing=".9">ПОЧТА</text>
      <text x="87" y="107" text-anchor="end" font-size="19">${number}</text>
    </g>
    ${issued ? `<g class="cancellation" transform="rotate(-16 70 70)" stroke="#401d19" stroke-width="1.8" fill="none" opacity=".85">
      <path d="M7 73q8-5 17 0t18 0t18 0M7 78q8-5 17 0t18 0t18 0M7 83q8-5 17 0t18 0t18 0"/>
      <circle cx="73" cy="77" r="19"/><circle cx="73" cy="77" r="15"/>
      <path d="m64 77 6 6 12-13" stroke-width="4" stroke-linecap="round"/></g>` : ""}
  </svg>`;
}
