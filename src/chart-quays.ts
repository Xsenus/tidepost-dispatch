// A few cuts in the same shoreline are enough to change its silhouette.
// Wet basalt, a longer timber pier or sand bars at the water's edge.
export function quaySymbols(region: number) {
  const cold = region % 4 === 1;
  const dark = region === 6;
  const stone = cold ? "#5b8298" : dark ? "#512f40" : "#916142";
  const earth = cold ? "#addced" : dark ? "#a75043" : "#c58549";
  const light = cold ? "#edfcff" : dark ? "#ffb168" : "#ffe09d";
  return `<defs>
    <g id="granite">
      <path d="M-34 5L-30-3-21-6-18 2-23 10-29 10Z" fill="${stone}"/>
      <path d="M-33 5L-30-3-25-3-28 4-29 9ZM-24-4L-19 1-23 7Z" fill="${earth}"/>
      <path d="M-32 0L-29-6-22-7-20-4-23-2-28-3Z" fill="${light}"/>
      <path d="M-33 6L-37 5-34 2-27 3-29 8-32 9Z" fill="#364e52"/>
      <path d="M-37 5L-34 2-27 3-33 5Z" fill="${cold ? "#f1ffff" : "#d7c59b"}"/>
      <path d="M-37 7l6 3 6 1m3 2 9 2M-34-5l-3 3" stroke="#e3fff2" fill="none" stroke-width="1.3" stroke-linecap="round"/>
    </g>
    <g id="pier">
      <path d="M-34 5L-27 13-12 6-15 0Z" fill="#263e3d" opacity=".56"/>
      <path d="M-33 5L-17 0-14 5-30 11Z" fill="#ad582c" stroke="#67402e" stroke-width="1.15"/>
      <path d="M-32 5L-17 0-15 3-30 9Z" fill="#ffc67c"/>
      <path d="M-29 4l2 5m2-6 2 4m2-5 2 4M-32 5V1M-30 12V7M-20 7V3" stroke="#703b2b" stroke-width="1.4"/>
      <path d="M-33 1h2m0 6h2m8-4h2" stroke="#ffdfaa" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M-32 3Q-28 6-22 0" stroke="#804838" stroke-width=".8" fill="none"/>
      <path d="M-36 9l3 2m1 2 5-1m2-1 6-2" stroke="#d8fbeb" stroke-linecap="round"/>
    </g>
    <g id="strand">
      <path d="M-27-5Q-39-1-31 6L-13 10-22 4-19 1Z" fill="${light}"/>
      <path d="M-30-2L-26-6 -17-5-17 1-21 3-28 1Z" fill="${cold ? "#ebfaff" : "#98ad53"}"/>
      <path d="M-34 3Q-33 10-14 12M-38 3l-1-3m6-7 4-2" fill="none" stroke="#fffde4" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M-35-2l4-4 2 1m12 15 3-1m-12-4 4 2" fill="none" stroke="${earth}" stroke-width="1.2"/>
    </g>
    <g id="headland">
      <path d="M17-4L24-8 30-3 33 4 30 6 21 4Z" fill="${stone}"/>
      <path d="M17-4L24-8 30-3 26-4 24 3Z" fill="${earth}"/>
      <path d="M16-3L23-10 30-6 26-4 23-6 19-2Z" fill="${light}"/>
      <path d="M29 6l5-1 3-4m-7-7 2 1" fill="none" stroke="#d4ffea"/>
    </g>
    <g id="harbour-wall">
      <path d="M-14 12l10 2 11-2 1-2 2 3-5 3-10 1-9-2Z" fill="${stone}"/>
      <path d="M-14 12l5-2 7 1 10-2 1 3-12 3-10-2Z" fill="${earth}"/>
      <path d="M-13 11l11 2 10-2M-7 13v2M3 12v2" fill="none" stroke="${light}" stroke-width="1.2"/>
    </g>
    <g id="shore-roller" fill="none" stroke-linecap="round">
      <path d="M-38-4Q-44 2-36 8M-32 11q4 4 12 4m4 2 4 1M13 16l4-1M21 14q13-2 16-10M38 0l-2-5" stroke="#e5fff2" stroke-width="1.7"/>
      <path d="M-42 3l1 3m7 6 4 3m58-1 6-3m6-5 2-4" stroke="#8ef6e6" stroke-width="1.35"/>
    </g>
    <g id="hearth">
      <path d="M0 0Q-4-4 0-7T-5-13Q6-11 2-7Q-1-4 0 0Z" fill="#fffbdc"/>
      <path d="M-5-11Q-10-14-7-17Q-8-14-2-13Z" fill="#fff8df"/>
    </g>
  </defs>`;
}

export function coast(variant: number) {
  return `<g data-coast="${variant}">
    <use href="#${["granite", "pier", "strand"][variant]}"/>
    ${variant === 2 ? '<use href="#headland"/>' : variant === 0 ? '<use href="#harbour-wall"/>' : ""}
  </g>`;
}
