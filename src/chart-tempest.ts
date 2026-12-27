import type { Layout } from "./chart-layout.ts";

// A narrow sunbreak above a steel-blue sea. The low cloud bank is built in
// layers, with backlit rims instead of filters or a full-screen lightning flash.
const sky = `<defs>
  <linearGradient id="gale-sky" x2="0" y2="1">
    <stop stop-color="#21284e"/><stop offset=".53" stop-color="#5e718b"/><stop offset="1" stop-color="#ffd391"/>
  </linearGradient>
  <radialGradient id="gale-sun">
    <stop stop-color="#fffce2"/><stop offset=".2" stop-color="#ffecb3"/><stop offset=".45" stop-color="#ffc479" stop-opacity=".82"/>
    <stop offset="1" stop-color="#ff8666" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="gale-rays" x2="0" y2="1">
    <stop stop-color="#fffddb"/><stop offset=".29" stop-color="#ffeaa8" stop-opacity=".62"/>
    <stop offset=".71" stop-color="#fff5bd" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="gale-mist" x2="0" y2="1">
    <stop stop-color="#ffe5bd" stop-opacity=".57"/><stop offset="1" stop-color="#80bfc9" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="gale-front" x2="0" y2="1">
    <stop stop-color="#0c1638"/><stop offset=".67" stop-color="#192844"/><stop offset="1" stop-color="#304363"/>
  </linearGradient>
  <pattern id="shower" width="91" height="67" patternUnits="userSpaceOnUse">
    <path d="M16 1l-7 10M51 11l-8 12M33 30l-6 9M79 31l-11 15M59 45l-4 6M30 51l-9 13M6 31l-3 4"
      stroke="#d9fff9" stroke-width="1" stroke-linecap="round"/>
    <path d="M88 8l-5 7M42 55l-6 9M64 6l-4 5M19 16l-6 8M48 37l-3 5M80 53l-7 10" stroke="#a8e6f3" stroke-width=".7"/>
  </pattern>
  <g id="whitecap">
    <path fill="#0b3756" d="M-26 3Q-16 3-5-6Q5-13 11-7Q7-4 13-1L27 4 8 3 3 5-6 3Z"/>
    <path fill="#1597a2" d="M-22 3Q-8-2-5-6Q5-13 11-7Q4-8 2-2L6 0-4 2-9 0Z"/>
    <path fill="#72dace" d="M-19 2Q-11-3-6-7Q1-12 8-10L12-6Q7-9 1-6L-2-3-2-5-7-2-10-2Z"/>
    <path fill="#edffec" d="M-12-3Q-3-13 6-11Q12-11 13-5L9-7 8-5 5-8 2-7 1-9-6-6Z"/>
    <path d="M11-12h1m3 3h1m-9-6h1M-14-5h2M8 2h5m3 1h5M-9 5h7" stroke="#ccfff0" stroke-linecap="round" stroke-width="1.4"/>
  </g>
  <pattern id="breakers" width="149" height="73" patternTransform="rotate(-4)" patternUnits="userSpaceOnUse">
    <use href="#whitecap" transform="translate(33,24) scale(.49)"/>
    <use href="#whitecap" transform="translate(109,54) scale(.39)"/>
    <path d="M3 47q5 2 11-2t10-1m48-30q8 4 14-2t16 0M52 52q6 3 12-1t8 0" stroke="#65c6c5" fill="none" stroke-width="1.4"/>
  </pattern>
</defs>`;

const front = `<path d="M-380 0V39Q-342 43-318 30Q-300 38-268 27Q-233 48-202 31Q-170 43-144 29Q-120 42-94 26Q-78 37-53 26Q-31 32-14 17L20 18Q31 36 53 29Q73 43 111 29Q137 40 168 27Q207 44 242 25Q266 42 297 33Q346 47 380 32V0Z" fill="#775f73"/>
  <path d="M-380 0V34Q-336 44-319 26Q-296 34-267 24Q-233 43-204 26Q-173 40-144 25Q-118 39-95 23Q-72 32-56 23Q-34 30-16 14L24 14Q33 33 58 25Q79 39 108 25Q141 37 168 23Q194 39 239 21Q267 39 293 28Q349 43 380 29V0Z" fill="#425877"/>
  <path d="M-380 0V27Q-353 35-333 23Q-301 29-288 20Q-263 26-250 22Q-225 35-209 22Q-187 29-163 20Q-130 33-114 21Q-100 28-80 18Q-45 23-38 15Q-12 20-7 9Q10 13 28 10Q35 18 50 17Q64 31 97 19Q128 30 148 19Q176 27 195 20Q223 32 264 15Q283 28 304 22Q331 32 380 13V0Z" fill="url(#gale-front)"/>
  <path d="M-380 0V18Q-327 25-309 14Q-268 22-254 11Q-232 28-215 13Q-171 23-156 12Q-118 23-100 11Q-75 21-53 9Q-29 13-8 3Q9 8 34 6Q54 16 73 8Q90 23 121 11Q150 21 177 10Q205 27 221 14Q254 20 278 9Q300 20 340 8L380 14V0Z" fill="#0c1c37"/>
  <path d="M-145 28Q-117 42-95 24Q-72 34-55 24Q-35 30-16 15Q-27 28-40 29L-53 29Q-65 35-93 28Q-121 41-145 28ZM24 15Q35 31 56 26Q77 40 110 26Q136 38 160 28Q129 42 111 30Q76 44 55 30Q34 34 24 15Z" fill="#ffd294"/>
  <path d="M-95 25Q-74 35-55 24Q-32 31-14 14Q-28 32-54 27Q-75 37-95 25ZM24 16Q34 33 58 26Q78 37 95 31Q78 41 56 29Q35 35 24 16Z" fill="#fff9c3"/>
  <path fill="#263452" d="M-380 0H-68Q-84 7-78 13Q-97 11-106 24Q-120 19-134 24Q-147 37-166 29Q-181 22-193 30Q-209 40-229 29Q-246 18-273 31Q-297 41-307 31Q-334 43-380 36ZM380 0H54Q58 15 82 18Q98 33 121 25Q134 33 150 25Q178 38 189 30Q212 42 238 26Q245 37 269 30Q313 43 332 32L380 38Z"/>
  <path fill="#192743" d="M-380 0H-77Q-103 4-116 18Q-144 11-158 24Q-174 10-202 25Q-222 29-237 14Q-265 31-296 15Q-344 36-380 27ZM380 0H71Q84 15 108 16Q135 25 146 13Q162 28 184 19Q213 32 238 17Q265 32 291 16Q333 26 380 21Z"/>
  <path fill="#728099" d="M-242 26Q-230 26-222 32Q-201 41-184 27Q-205 46-225 35Q-233 29-242 26ZM-172 27Q-152 35-135 24Q-149 39-172 27ZM144 26Q157 22 174 30Q183 35 196 30Q183 40 170 31Q157 25 144 26ZM232 30Q260 39 272 30Q254 45 232 30Z"/>
  <path d="M-152 20Q-136 29-108 17Q-127 32-152 20ZM120 14Q137 24 168 14Q147 28 120 14Z" fill="#455b78"/>`;

const cliffs = `<path d="M0 58V33L18 29 55 40 68 34 97 45 116 40 140 49 154 47 185 55 223 58ZM500 58V33L485 39 468 36 452 42 421 33 394 46 379 38 355 50 332 47 311 53 281 58Z" fill="#58627a" opacity=".87"/>
  <path fill="#1b374e" d="M0 59V38L17 37 29 47 42 41 55 52 75 45 92 54 115 52 131 58ZM500 59V32L487 40 481 39 475 49 454 44 431 54 399 52 376 58Z"/>
  <path d="M0 57H500" stroke="#f3daa9" stroke-width="1.1" opacity=".81"/>
  <path fill="#102841" d="M0 64V42L14 47 19 41 26 52 38 52 49 59 72 60 79 63 37 61ZM500 63V42L485 44 474 55 468 53 460 58 433 59 418 63 457 61Z"/>
  <path d="M0 65H23m20-1h18m-7 3h23m352-4h18m6-2h11m-19 5h12" stroke="#a1eeeb" opacity=".76"/>`;

export function tempest(map: Layout) {
  const north = Math.min(...map.labels.map(l => l.center[1]));
  const height = Math.max(37, Math.min(56, north - 22));
  const x = map.title === 179 ? 358 : map.title === 333 ? 194 : 264;
  const fork = map.title === 333 ? 91 : 417;
  return `<g data-atmosphere="storm" pointer-events="none">
    ${sky}
    <g transform="scale(1,${height / 57})">
      <rect width="500" height="58" fill="url(#gale-sky)"/>
      <ellipse cx="${x}" cy="39" rx="124" ry="49" fill="url(#gale-sun)"/>
      <path d="M0 34L128 41 65 58H0ZM500 25L410 34 345 58H500Z" opacity=".34" fill="#1e3d62"/>
      <g transform="translate(${x},0)">
        <g data-rays="" fill="url(#gale-rays)">
          <path d="M-11 16L-176 101-121 105-5 18ZM-2 13L-93 113-71 104 3 14ZM6 13L-45 140 22 147 14 13ZM17 12L53 105 96 112ZM27 17L116 94 154 97Z"/>
          <path opacity=".46" d="M-9 18L-112 108-102 111ZM4 13L-64 146-55 152ZM15 13L37 124 55 112ZM27 15L119 106 103 94Z"/>
        </g>
        <g data-clouds="">${front}</g>
      </g>
      <g transform="translate(${fork},0)">
        <path d="M4 20L-12 37-6 36-18 52-4 39 1 33-5 33Z" fill="#c6ebff"/>
        <path d="M-7 33L-17 36-23 44M-6 38L4 39 9 43" fill="none" stroke="#d2edff" stroke-width=".9"/>
      </g>
      <rect y="57" width="500" height="62" fill="url(#gale-mist)"/>
      ${cliffs}
      <g transform="translate(${x},57)">
        <path fill="url(#gale-rays)" d="M-31 0H32L61 92H-73Z" opacity=".48"/>
        <path data-glint="" fill="url(#gale-rays)" d="M-49 1H31l-18 3h-45ZM-14 6h57l-28 2H-2ZM-40 10h34l12-2 22 3-32 3ZM-27 18h51l13 1-12 2h-37ZM-52 27l31-2 17 2-18 2ZM3 30h26l23 3-34-1ZM-12 39h35l-4 4ZM-38 53l30-1 8 3ZM18 65h45l-38 4Z"/>
      </g>
    </g>
    <g data-breakers="">
      <path fill="url(#breakers)" d="M-10 53H510V269H-10Z" opacity=".53"/>
      <use href="#whitecap" transform="translate(21 167) scale(.83)"/>
      <use href="#whitecap" transform="translate(474 127) scale(.68)"/>
      <use href="#whitecap" transform="translate(363 228) scale(.64)"/>
      <use href="#whitecap" transform="translate(94 87) scale(.54)"/>
    </g>
    <g data-squall="" fill="url(#shower)">
      <rect x="-12" y="0" width="530" height="97" opacity=".41"/>
      <rect x="-12" y="97" width="530" height="186" opacity=".19"/>
    </g>
    <g data-surf="">
      <path d="M-10 270V246Q27 253 51 241T118 249Q155 259 203 268ZM512 232Q475 239 462 252Q428 266 390 262L364 270H512Z" fill="#0d6279"/>
      <path d="M-8 247Q14 251 37 246T84 241M484 243Q470 256 439 260" fill="none" stroke="#47c2ca" stroke-width="2.5"/>
      <use href="#whitecap" transform="translate(32,255) scale(1.65)"/>
      <use href="#whitecap" transform="translate(87,260) scale(.87)"/>
      <use href="#whitecap" transform="translate(466,255) scale(-1.7,1.7)"/>
      <use href="#whitecap" transform="translate(408,261) scale(-.76,.7)"/>
    </g>
  </g>`;
}
