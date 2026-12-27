// Four more horizons in the same 500 × 54 space as the original chart.
// Each coast animates just one group, behind the navigable part of the map.
const lagoon = {
  far: `<path d="M0 54V18l19 1 6 15 17-2 6 8 19-8 5-19 14-4 15 9 5 25 13 1 6-10 22-4 5 14 12 3 2 7ZM257 54l14-8 6-8 9 1 10 10 7-21 13-8 16 3 5 17 7 2 5-13 9-3 6 8 8 20ZM397 54l15-13 5-18 15-8 9 17 12 8 10-19 22-13 15 4v42Z"/>
    <path fill="#bee5bd" d="M65 38l7-25 14-4-7 9-4 15ZM297 47l6-19 13-8-8 13-1 8ZM417 23l15-8-10 11-1 12Z"/>`,
  cliff: `<path d="M0 54V32l27 3 13 10 22-3 21 6 24 2 18 4ZM120 54q14-15 38-5l15-7 15 1 22 11ZM327 54l21-5 39 1 4-24 17-7 10 12 7 13 27-4 25-19 23 3v30Z"/>
    <g data-climate="terns" fill="none" stroke="#14616d" stroke-width="1.9" stroke-linecap="round">
      <path d="M190 18q8-4 13 4 2-9 12-10M175 27q6-2 9 3 1-6 7-7M217 24q5-1 7 3 3-7 10-6"/>
    </g>`,
  trees: `<path d="M0 32l18 9 10-2 9 4 20 4 19 6 15 1-7 3H0ZM500 37l-20 5-11-3-13 8-29 6-23 4 57 1 18 3h21Z"/>
    <defs><g id="mangrove"><path d="M-2 0Q2-13 0-22Q6-14 2 0ZM1-20q-9 0-12 10-3-8 6-13-9 2-12 6 3-11 15-7-4-9-12-9 12-3 16 8 9-10 18-4-10 0-13 6 11-2 13 11-8-9-16-9 5 5 4 11Z"/></g></defs>
    <use href="#mangrove" x="445" y="52"/><use href="#mangrove" transform="translate(464 48) scale(-.66 .66)"/>
    <use href="#mangrove" transform="translate(56 51) scale(-.82 .82)"/>
    <path d="M0 55h66l22-1 16 3H0ZM500 57h-64l-34-2 22 4 76 1Z" fill="#ffdf9d"/>`,
};

const aurora = {
  far: `<defs>
    <linearGradient id="polar-light" x2="0" y2="1">
      <stop stop-color="#685acb" stop-opacity="0"/><stop offset=".52" stop-color="#01ecdc" stop-opacity=".68"/>
      <stop offset="1" stop-color="#adff9c"/>
    </linearGradient>
    <pattern id="silk" width="5" height="40" patternUnits="userSpaceOnUse" patternTransform="skewX(-21)">
      <path d="M1 0V40" stroke="#b9fff4" opacity=".27"/>
    </pattern>
    <path id="ribbon" d="M-7 29Q32 1 114 18T249 10Q295-4 327 6T408 22Q470 23 512 0V18Q463 52 403 35T318 28Q293 19 251 34T103 37Q42 11-7 47Z"/>
    </defs>
    <g data-climate="silk">
      <use href="#ribbon" fill="url(#polar-light)"/><use href="#ribbon" fill="url(#silk)"/>
      <path d="M-5 17Q51-3 113 12T241 8Q300-10 362 6T512-8V3Q430 23 365 13T245 16Q157 43 105 20T-5 30Z" fill="#b78eff" opacity=".36"/>
    </g>
    <path d="M0 54V18l39 21 19-18 28 16 21-17 37 26 19-13 25 10 22-11 26 15 25 1 14 6ZM290 54l33-18 21 7 26-16 9 6 29-18 14 13 14-5 24 16 27-21 13 5v31Z"/>
    <path fill="#acffef" d="M31 40l27-19 21 14-20-8-9 9-2-4ZM90 34l17-14 33 23-32-15-9 9ZM379 33l29-18 14 13 14-5 24 16-27-11-12 9-13-13Z"/>`,
  cliff: `<path d="M0 35l31 11 15-4 12 6 31-14 17 9 9-4 44 13 44 2H0ZM332 54l31-5 19-11 19 4 16-5 24 3 21-9 38-4v27Z"/>`,
  trees: `<path d="M0 54V28l12 13 22-1 12 9 18-2 15 8ZM500 58l-102-2 33-5 16-14 28 3 12-11 13 3Z"/>
    <path fill="#b8e8ee" d="M0 28l12 13 22-1 12 9 18-2 15 8-33-2-14-7-25-1ZM500 32l-13-3-12 11-28-3-16 14-31 5 39-3 10-9 29 1 11-10Z"/>`,
};

const volcano = {
  far: `<path d="M0 54V26l44 11 11-6 26 8 55-7 40 14 14-6 21 7 46 7ZM292 54l28-12 15 3 16-10 26 4 19-14 32 7 15-5 57 6v21Z"/>`,
  cliff: `<path d="M27 54l29-9 25-13 30-20h24l17 12 15 12 36 11 49 7ZM281 54l40-7 19 3 22-8 13 2 19-18 27 16 51-7 28 4v15Z"/>
    <path fill="#562941" d="M114 15L82 36 55 47l25-2 30-9ZM140 22l25 18 21 5-35-3Z"/>
    <path fill="#ff793c" d="M111 12h24l13 10-15-5 19 17-25-13-8 15 1-16-25 10Z"/>
    <path fill="#ffdc77" d="M111 12h24l6 5-16-3-5 10 1-10-17 7Z"/>
    <g data-climate="embers">
      <path fill="#5e3149" opacity=".63" d="M116 12q-15-8-3-11-20-3-34-1l12-10 50 3 13 10q-4 7-26 4l-2 5Z"/>
      <path d="M107 9l-4-4m33 6 4-5m-22-2 2 4m26 4 2-1m-26-4v2m-28 4h2" stroke="#ffdc70" stroke-width="2" stroke-linecap="round"/>
    </g>`,
  trees: `<path d="M0 55V26l19 9v7l24 2 3-5 7 13 32-8 28 8 45 3ZM500 54V30l-35 8-15 10-26-3-12 8-55 2Z"/>
    <path fill="#ff995b" d="M2 31l18 10-8-1ZM54 52l32-8-25 11ZM456 47l12-6 31-8-19 9Z"/>`,
};

const reef = {
  far: `<path d="M0 54V22l27 6 16-4 19 14 13-3 26 9 31-5 30 9 17-1 26 7ZM277 54l32-10 36 2 7-7 24 1 22-12 27 4 21-10 35 6 19-4v30Z"/>
    <path stroke="#b7ffff" fill="none" stroke-width="1.1" d="M170 11l31 8 16-6 21 8 24-12M340 20l30-9 20 6" opacity=".55"/>
    <path d="M170 11h.1M201 19h.1M217 13h.1M238 21h.1M262 9h.1M340 20h.1M370 11h.1M390 17h.1" stroke="#ecffff" stroke-width="3.5" stroke-linecap="round"/>`,
  cliff: `<path fill-rule="evenodd" d="M0 55V42l27-4 24 8 22 1 10-5 8-21 13-8 21 2 11 7 9 24 25 6 44 3ZM100 55Q100 19 119 29Q129 36 129 55ZM318 54l36-3 18-10 12 7 8-14 12-7 5 13 28 1 7-14 25-12 16 25 15 6v8Z"/>
    <path fill="#8181c3" d="M76 48l10-11 5-16 13-8 21 2 10 6-30-3-9 7-6 18ZM435 46l9-19 25-12-17 15-1 8Z"/>`,
  trees: `<path d="M0 56V16l12 18 19-6 9 14 9-1 13 9 17 5ZM500 55V24l-14 18-28 5-9 5-45 3Z"/>
    <g data-climate="plankton" fill="none" stroke="#68ffeb" stroke-width="2.2" stroke-linecap="round">
      <path d="M-5 58h88m19 0h22m20 2h30m186-3h24m16 3h35m11-2h66M37 65h12m373 0h19"/>
      <path d="M77 67h4m49-3h12m-11-13h5m243 13h2m68-1h9m-52-10h5" stroke="#b4fff0"/>
    </g>`,
};

export const coasts = [lagoon, aurora, volcano, reef];
