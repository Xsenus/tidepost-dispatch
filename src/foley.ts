// Original Foley synthesized on demand. No downloads, timers or render-loop work.
const durationMs = {
  select: 105, paper: 185, start: 385, step: 235, exchange: 360,
  delivery: 490, win: 735, error: 205, rewind: 180,
  wait: 148, plot: 164, hint: 298, pause: 132, speed: 168, contract: 310,
  collision: 312, tide: 400, chapter: 988,
  expedition: 469, seal: 856, radio: 620, rescue: 940, erase: 157,
  album: 527, leaf: 213, souvenir: 1038,
  navigator: 427, window: 278, unison: 876, wake: 207, hold: 127,
  bridge: 319, review: 254, scrub: 78, redo: 136,
  strokeB: 221, wakeB: 194, strokeC: 187, wakeC: 158,
  watch: 647, patrol: 291, beacon: 809, allClear: 1234,
  doorstep: 582, postbag: 272, welcome: 823, homecoming: 1263, chartbook: 302,
  sounding: 347, bearing: 141, shoal: 173, passage: 288,
  fairway: 201, mooring: 179,
  swell: 11300, bay: 11900, fjord: 8300, rain: 7900, moon: 9100,
  lagoon: 8700, aurora: 10700, basalt: 8900, reef: 9700, storm: 15700, harbour: 13700,
};
export const scenes = [
  { sample: "bay", label: "Бухта и чайки", swell: 1 },
  { sample: "fjord", label: "Ветер во фьордах", swell: .68 },
  { sample: "rain", label: "Дождь у причала", swell: .79 },
  { sample: "moon", label: "Ночной прибой", swell: .52 },
  { sample: "lagoon", label: "Коралловая лагуна", swell: .65 },
  { sample: "aurora", label: "Северное сияние", swell: .45 },
  { sample: "basalt", label: "Вулканический берег", swell: .73 },
  { sample: "reef", label: "Светящийся риф", swell: .46 },
  { sample: "storm", label: "Штормовая вахта", swell: .82 },
  { sample: "harbour", label: "Вечерняя гавань", swell: .53 },
] as const;
export type Sample = keyof typeof durationMs;
export type Cue = Exclude<Sample, "swell" | (typeof scenes)[number]["sample"]>;

// Both the pier impact and its answering whistles use the same clock.
export const impactMs: Partial<Record<Sample, number>> = {
  exchange: 42, souvenir: 159, rescue: 189, welcome: 97, homecoming: 97,
};
export const saluteMs = (i: number) => 220 + i * 160;

// Preserve the bright upper band of paper, pencil and ratchet transients.
// The remaining one-shots use damped resonances well below 9 kHz.
const bright = new Set<Sample>(["paper", "plot", "erase", "rewind", "leaf", "contract",
  "hint", "review", "redo", "speed", "chartbook"]);

export function synthesize(ctx: AudioContext, name: Sample, arrivals = 0) {
  const stereo = scenes.some(s => s.sample === name);
  // The three dry taps have no noise layer and no resonance above
  // 865 Hz. Store them at the lower rate used by the two long loops.
  const rate = name === "storm" || name === "harbour" ||
    name === "select" || name === "wait" || name === "error" ? 8000
    : name === "swell" || stereo || name === "fairway" || name === "mooring" ? 12000
    : bright.has(name) ? 24000 : 18000;
  const ms = rate / 1000;
  const buffer = ctx.createBuffer(stereo ? 2 : 1, durationMs[name] * ms, rate);
  let pcm = buffer.getChannelData(0);

  // Damped resonance with an optional sweep, e.g. a drop of water.
  function ring(at: number, length: number, hz: number, gain: number, endHz = hz) {
    const count = length * ms, attack = 4 * ms;
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const d = 1 - t;
      const level = gain * Math.min(1, i / attack) * d * d * d;
      pcm[at * ms + i] += level * Math.sin(phase);
      phase += (2 * Math.PI / rate) * (hz + (endHz - hz) * t);
    }
  }

  // Band-limited noise. The gap between two smoothing rates sets its colour.
  function wash(at: number, length: number, low: number, high: number,
                gain: number, shape: number[], variation = 0) {
    let seed = length + at + 1 + variation, body = 0, bass = 0;
    const start = at * ms, count = length * ms, segments = shape.length - 1;
    // The envelope has only a few knots per second. Advance a segment at
    // a time, keeping lookups and rounding out of the long sample loop.
    for (let k = 0, i = 0; k < segments; k++) {
      const end = k + 1 === segments ? count : Math.ceil((k + 1) * (count - 1) / segments);
      const a = shape[k], diff = shape[k + 1] - a;
      for (; i < end; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        body += high * ((seed >>> 0) / 2147483648 - 1 - body);
        bass += low * (body - bass);
        const x = i * segments / (count - 1) - k;
        pcm[start + i] += gain * (a + x * x * (3 - 2 * x) * diff) * (body - bass);
      }
    }
  }

  function bell(at: number, length: number, hz: number) {
    // Short inharmonic overtones leave room for the next tick.
    ring(at, length, hz, 0.084);
    ring(at, Math.round(length * 0.58), hz * 2.71, 0.026);
    ring(at, Math.round(length * 0.31), hz * 4.14, 0.012);
  }

  // A distant gull cry bends sharply up, then falls away with a rough,
  // wavering edge. Only a short portion of each harbour loop carries calls.
  function gull(at: number, length: number, hz: number, gain: number) {
    let phase = 0;
    const count = length * ms;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const curve = 1 - .32 * (1 - t) ** 10 - .39 * t ** 2;
      phase += (2 * Math.PI / rate) * (hz * curve + 15 * Math.sin(47 * t));
      pcm[at * ms + i] += gain * Math.sin(Math.PI * t) ** 2 *
        (Math.sin(phase) + .43 * Math.sin(2 * phase + Math.sin(118 * t)));
    }
  }

  // A distant breath and a call, with a rounded attack and a slight
  // irregularity in the air stream. Vary the throat noise independently
  // from the pitch contour to distinguish open air and submerged calls.
  function call(at: number, length: number, start: number, rise: number, fall: number,
                gain: number, rasp: number) {
    const count = length * ms;
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const curve = Math.sin(Math.PI * t);
      const pitch = start + rise * curve - fall * t + rasp * Math.sin(29 * t);
      phase += (2 * Math.PI / rate) * pitch;
      const throat = Math.sin(phase) + .23 * Math.sin(phase * 2 + .21 * Math.sin(23 * t));
      const flutter = 1 + .016 * rasp * Math.sin(53 * t + Math.sin(11 * t));
      pcm[at * ms + i] += gain * curve * curve * flutter * throat;
    }
    wash(at, length, .079, .41, gain * rasp * .17, [0, .62, 1, .83, .25, 0]);
  }

  // A far breaker rises, curls over and drains back down the beach.
  function breaker(at: number, gain: number) {
    wash(at, 1749, .024, .23, gain, [0, .18, .32, .69, 1, .54, .63, .38, .17, 0]);
    wash(at + 492, 982, .21, .69, gain * .39, [0, .23, 1, .78, .46, .51, .19, 0]);
  }

  // Seed per side, so a coast sounds the same when rebuilt from scratch.
  function scatter(seed: number) {
    return (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor(seed / 4294967296 * limit);
    };
  }

  // The high-frequency part of a crack travels faster through sheet ice.
  // One short impulse disperses into a descending, hollow sweep.
  function ice(at: number, gain: number) {
    let phase = 0;
    for (let i = 0; i < 667 * ms; i++) {
      const d = 1 - i / (667 * ms), decay = d * d * d;
      phase += (2 * Math.PI / rate) * (95 + 1220 * decay * decay * decay);
      pcm[at * ms + i] += gain * Math.min(1, i / (9 * ms)) * decay *
        (Math.sin(phase) + .34 * Math.sin(phase * 1.91));
    }
  }

  // Bake the hull into its water sound so a departing fleet still leaves
  // one free voice for the mail clasp or the final stamp.
  function rowlock(gain: number) {
    // Chaika: the pin rocks in its wooden socket, then springs back.
    ring(19, 123, 361, gain, 234);
    ring(24, 76, 816, gain * .52, 682);
    wash(30, 109, .092, .49, gain, [0, .66, .39, 1, .27, 0]);
    ring(116, 82, 478, gain * .74, 352);
  }

  function motor(gain: number) {
    // Krachka: a low, uneven auxiliary engine. A shorter exhaust pulse
    // and the stern's hollow knock follow each compression.
    for (const at of [9, 72, 129]) {
      const force = gain * (at === 72 ? .72 : 1);
      ring(at, 64, 142, force, 87);
      ring(at + 3, 47, 292, force * .45, 205);
      wash(at + 7, 52, .019, .21, force * 1.44, [0, 1, .48, .61, .27, 0]);
    }
  }

  function bowSpray(gain: number) {
    // Strizh: narrow bow, taut sheet and three drops shearing away.
    wash(13, 47, .24, .73, gain, [0, 1, .27, .62, 0]);
    ring(24, 93, 867, gain * .57, 631);
    for (const at of [68, 94, 115]) {
      wash(at, 32, .22, .62, gain * .72, [0, .47, 1, .29, 0]);
      ring(at + 3, 38, 741 + at * 3, gain * .39, 1563);
    }
  }

  switch (name) {
    case "select":
      ring(0, 100, 395, 0.12, 305);
      ring(0, 48, 865, 0.065);
      break;
    case "paper":
      wash(0, 180, 0.29, 0.86, 0.14, [0, 1, 0.3, 0.62, 0.15, 0]);
      break;
    case "wait":
      ring(0, 75, 580, 0.115, 402);
      ring(84, 62, 390, 0.129, 285);
      break;
    case "plot":
      // Short pencil stroke, then the wooden tip lifting off.
      wash(0, 111, 0.42, 0.92, 0.115, [0, 1, .47, .83, .62, .75, 0]);
      ring(96, 66, 610, .119, 487);
      break;
    case "bridge":
      // A lever unlocks the wheel, followed by the deck creaking underfoot.
      ring(0, 97, 361, .107, 229);
      ring(19, 91, 1260, .035, 1081);
      wash(18, 288, .064, .38, .111, [0, .54, 1, .62, .69, .27, 0]);
      ring(105, 198, 189, .117, 108);
      ring(143, 132, 395, .045, 472);
      break;
    case "review":
      // Slide the logbook out and press the clip open.
      wash(0, 211, .24, .76, .131, [0, .84, .43, .68, 1, .21, 0]);
      ring(134, 118, 494, .097, 301);
      ring(164, 79, 1058, .05, 877);
      break;
    case "scrub":
      // A single, deliberately soft detent while browsing recorded ticks.
      ring(0, 75, 423, .069, 299);
      wash(9, 49, .28, .72, .069, [0, 1, .23, 0]);
      ring(22, 42, 717, .026, 588);
      break;
    case "redo":
      // The spring catches and the nib returns to the paper.
      ring(0, 87, 331, .113, 562);
      wash(24, 110, .35, .76, .117, [0, .53, .27, 1, .52, 0]);
      ring(68, 65, 741, .068, 533);
      break;
    case "sounding":
      // The depth line pays out. A lead weight splashes and the drum locks.
      for (const at of [0, 43, 78, 107]) {
        wash(at, 42, .17, .74, .082, [0, 1, .3, 0]);
        ring(at, 61, 366 + at, .056, 237);
      }
      ring(132, 135, 217, .106, 116);
      wash(135, 208, .047, .39, .109, [0, 1, .52, .79, .23, 0]);
      ring(158, 118, 377, .054, 875);
      ring(222, 122, 943, .046, 1215);
      break;
    case "bearing":
      // One clean rising ping. Keep it distinct in mono from a shoal.
      ring(0, 136, 641, .095, 1119);
      ring(7, 84, 1343, .033, 1582);
      wash(4, 98, .14, .63, .047, [0, 1, .29, 0]);
      break;
    case "shoal":
      // Two muffled contacts with sand. A warning, not a collision.
      ring(0, 99, 242, .091, 131);
      wash(0, 158, .068, .39, .078, [0, 1, .23, .77, .32, 0]);
      ring(82, 87, 203, .093, 115);
      break;
    case "passage":
      // A ruler slides over the chart and the course pin seats firmly.
      wash(0, 179, .23, .74, .105, [0, .6, .84, .41, 1, .19, 0]);
      ring(96, 131, 343, .115, 197);
      ring(123, 161, 838, .062);
      ring(124, 97, 1819, .029);
      break;
    case "chartbook":
      // The curled edges of a large vellum chart unfold in two waves.
      wash(0, 265, .27, .79, .099, [0, .39, .96, .31, .08, .29, .91, .43, 0]);
      ring(24, 113, 192, .067, 350);
      wash(157, 129, .1, .52, .062, [0, .54, .19, 1, .44, 0]);
      ring(207, 92, 286, .081, 147);
      break;
    case "doorstep":
      // Two knocks on the hollow door. The bolt slides and the handle rattles.
      for (const at of [0, 136]) {
        ring(at, 174, 212, at ? .135 : .121, 173);
        ring(at, 102, 511, .047, 462);
        wash(at, 61, .19, .71, .094, [0, 1, .26, .17, 0]);
      }
      wash(232, 261, .084, .48, .096, [0, .32, .91, .56, .97, .27, 0]);
      ring(294, 105, 387, .064, 593);
      ring(383, 160, 263, .117, 135);
      ring(403, 176, 1281, .054, 1262);
      ring(427, 83, 2028, .024);
      break;
    case "postbag":
      // Canvas pulled over the counter, then the brass buckle catching.
      wash(0, 244, .11, .54, .119, [0, .44, .87, .53, .95, .65, .28, .34, 0]);
      wash(24, 132, .35, .81, .053, [0, .87, .41, .99, 0]);
      ring(124, 144, 188, .093, 101);
      ring(170, 78, 625, .063, 488);
      ring(184, 86, 1479, .037);
      break;
    case "welcome":
    case "homecoming":
      // Mail slides under a sprung flap. Its wooden contact belongs at
      // the destination. A small brass bell above the door answers it.
      wash(0, 233, .29, .79, .118, [0, .66, .32, .97, .21, .54, .29, 0]);
      ring(97, 181, 277, .144, 131);
      ring(102, 98, 503, .067, 367);
      ring(192, 118, 204, .067, 148);
      wash(99, 168, .11, .49, .098, [0, 1, .26, .38, 0]);
      bell(223, 597, 893);
      ring(223, 536, 899, .047);
      if (name === "homecoming") {
        // A second, much larger bronze shell rings across the water.
        // Its delayed reflection comes back from the warehouse walls.
        wash(267, 986, .06, .29, .073, [0, .31, .85, 1, .49, .63, .27, .14, 0]);
        ring(328, 923, 383, .083);
        ring(333, 895, 387, .043);
        ring(330, 650, 986, .035);
        ring(332, 442, 1523, .023);
        ring(449, 811, 383, .024);
      }
      break;
    case "watch":
      // Run the storm flag up the mast: taut line, canvas and a loose
      // shackle knocking against the mast in a gust.
      ring(0, 143, 255, .123, 136);
      wash(8, 626, .077, .36, .103, [0, .36, .89, .51, 1, .47, .61, .26, 0]);
      for (const at of [46, 113, 166, 208]) {
        wash(at, 57, .17, .65, .094, [0, 1, .43, 0]);
        ring(at, 70, 357 + at, .068, 271);
      }
      ring(275, 143, 232, .124, 156);
      ring(304, 341, 1163, .071, 1122);
      ring(311, 237, 2419, .023);
      break;
    case "patrol":
      // Ratchet of the course wheel, followed by the pin dropping home.
      for (const at of [0, 51, 88]) {
        ring(at, 61, 525 - at, .087, 271);
        wash(at, 43, .22, .73, .103, [0, 1, .39, 0]);
      }
      ring(134, 152, 304, .126, 184);
      ring(149, 131, 976, .047, 871);
      wash(160, 118, .07, .45, .088, [0, .4, 1, .34, 0]);
      break;
    case "beacon":
      // Heavy contactor and a bright, glassy ring inside the lantern.
      ring(0, 176, 214, .151, 111);
      ring(24, 122, 408, .079, 233);
      wash(11, 202, .11, .56, .106, [0, 1, .37, .64, 0]);
      bell(123, 683, 1061);
      ring(123, 562, 1070, .041);
      ring(137, 375, 1983, .024);
      wash(158, 571, .15, .53, .064, [0, .28, 1, .64, .29, 0]);
      break;
    case "allClear":
      // The last shutter locks, then a distant foghorn with breath and
      // slightly detuned overtones swells over the receding surf.
      ring(0, 185, 198, .148, 104);
      wash(8, 289, .08, .44, .117, [0, 1, .26, .79, .38, 0]);
      bell(101, 537, 1061);
      ring(101, 475, 1070, .038);
      wash(191, 1036, .045, .32, .062, [0, .21, .97, .83, .66, .49, .24, 0]);
      {
        let phase = 0;
        for (let i = 0; i < 982 * ms; i++) {
          const t = i / (982 * ms);
          const envelope = Math.min(1, t * 4) * (1 - t * t) ** 2;
          phase += (2 * Math.PI / rate) * (164 + 6 * t - 22 * t * t);
          pcm[241 * ms + i] += .056 * envelope *
            (Math.sin(phase) + .61 * Math.sin(phase * 2.014) + .28 * Math.sin(phase * 3.04));
        }
      }
      break;
    case "navigator":
      // Slide open a chart drawer and release a spring-loaded compass.
      wash(0, 297, .11, .45, .128, [0, .73, .42, 1, .67, .28, 0]);
      ring(9, 123, 221, .106, 159);
      ring(156, 104, 413, .078, 552);
      ring(214, 103, 265, .104, 158);
      ring(242, 183, 1207, .066, 1181);
      ring(242, 98, 2588, .028);
      break;
    case "fairway":
      // One small buoy bell, two contacts of the same clapper.
      // Its return stroke is softer, over water passing the hull.
      for (const at of [0, 78]) {
        const gain = at ? .058 : .068;
        ring(at, at ? 120 : 111, 794, gain);
        ring(at + 2, 86, 2079, gain * .23);
        ring(at + 4, 74, 801, gain * .31);
      }
      wash(15, 181, .072, .4, .049, [0, .64, .27, .84, .39, 0]);
      break;
    case "mooring":
      // The line drags taut. A single hollow float nudges the boom
      // in the quiet gap between the two taps of an open window.
      wash(0, 166, .113, .47, .082, [0, .27, .53, 1, .47, .23, .28, .09, 0]);
      ring(0, 69, 389, .033, 667);
      ring(47, 130, 244, .087, 144);
      ring(53, 79, 475, .038, 271);
      break;
    case "window":
      // Index the tide dial, then let a small wash through the gate.
      ring(0, 73, 495, .115, 306);
      ring(44, 88, 706, .076, 461);
      wash(40, 235, .075, .41, .115, [0, .47, 1, .53, .34, 0]);
      ring(99, 166, 448, .067, 1020);
      break;
    case "hint":
      wash(0, 205, .34, .89, .12, [0, .6, .47, 1, .22, 0]);
      bell(92, 200, 935);
      break;
    case "pause":
      ring(0, 86, 285, .113, 191);
      wash(18, 70, .15, .77, .08, [0, 1, .43, 0]);
      ring(72, 57, 412, .06);
      break;
    case "speed":
      // Three teeth of the speed lever's ratchet.
      for (const at of [0, 59, 105]) {
        ring(at, 52, 755, .095, 460);
        wash(at, 35, .25, .85, .115, [0, 1, .28, 0]);
      }
      break;
    case "contract":
      wash(0, 275, .24, .74, .128, [0, .62, .09, 1, .51, .13, .28, 0]);
      ring(192, 115, 272, .11, 152);
      break;
    case "album":
      // Brass clasp releasing, stiff spine and a cover settling on the desk.
      ring(0, 128, 528, .107, 306);
      ring(12, 154, 1382, .054);
      wash(39, 405, .18, .58, .123, [0, .62, .92, .27, .96, .44, .17, 0]);
      for (const at of [81, 111, 149, 193]) ring(at, 61, 118 + at, .057, 151);
      ring(328, 194, 172, .132, 101);
      wash(328, 119, .18, .71, .088, [0, 1, .25, .37, 0]);
      break;
    case "leaf":
      // A thin glassine page bends, flips and brushes the next stamp.
      wash(0, 162, .39, .92, .144, [0, .53, .36, .71, 1, .31, .07, 0]);
      ring(71, 94, 280, .078, 494);
      wash(121, 90, .24, .71, .103, [0, 1, .21, .7, 0]);
      break;
    case "souvenir":
      // Tear along perforations, press in the stamp and catch a long
      // metallic reflection as the mechanism releases.
      for (const at of [0, 31, 57, 79, 98, 114]) {
        wash(at, 34, .27, .82, .096, [0, 1, .29, 0]);
        ring(at, 44, 514 + at, .049, 329);
      }
      ring(159, 212, 187, .167, 92);
      wash(169, 194, .15, .67, .112, [0, 1, .37, .68, 0]);
      ring(209, 128, 426, .092, 271);
      bell(336, 699, 967);
      ring(336, 661, 974, .049);
      ring(337, 522, 2298, .024);
      wash(374, 615, .19, .53, .044, [0, .69, 1, .35, .51, .24, 0]);
      break;
    case "expedition":
      // Unfold the chart and latch the compass lid.
      wash(0, 348, .26, .69, .118, [0, .76, .25, .49, .11, 1, .5, 0]);
      ring(278, 131, 404, .093, 277);
      ring(312, 154, 1258, .048);
      break;
    case "seal":
      // A heavier wax seal, spring rebound and a long brass reflection.
      ring(0, 215, 176, .157, 95);
      wash(14, 145, .14, .65, .096, [0, 1, .5, .37, 0]);
      ring(158, 144, 542, .097, 289);
      bell(212, 640, 863);
      ring(212, 605, 874, .032);
      wash(264, 526, .05, .39, .057, [0, .24, 1, .65, .39, 0]);
      break;
    case "radio":
      // Receiver squelch opening, three short keyed bursts and a relay click.
      wash(0, 615, .18, .72, .128, [0, 1, .2, .12, .21, .1, .19, .17, .11, .16, .7, 0]);
      ring(2, 68, 488, .102, 273);
      for (const at of [108, 238, 368]) {
        ring(at, 109, 886, .098, 870);
        ring(at, 66, 1772, .025, 1740);
        wash(at, 42, .29, .74, .068, [0, 1, .5, 0]);
      }
      ring(541, 77, 319, .086, 198);
      break;
    case "rescue":
      // Return transmission dies away into the strike of a ship's bell.
      wash(0, 215, .16, .69, .121, [0, .83, .32, .52, 1, 0]);
      ring(31, 168, 886, .077, 870);
      ring(189, 193, 218, .15, 107);
      wash(222, 391, .055, .45, .114, [0, 1, .29, .62, .27, 0]);
      bell(321, 616, 697);
      ring(321, 598, 705, .041);
      ring(327, 390, 1047, .029);
      break;
    case "erase":
      // Rub in both directions, with a soft rubber squeak on the return.
      wash(0, 85, .15, .65, .135, [0, .54, 1, .59, .91, .24, 0]);
      wash(66, 90, .2, .72, .119, [0, 1, .67, .82, .46, 0]);
      ring(82, 68, 532, .058, 311);
      break;
    case "start":
      // A taut rope slips off a bollard. Bell, wake, and a recoil knock.
      ring(0, 107, 304, .12, 154);
      ring(11, 77, 540, .055, 869);
      bell(52, 330, 458);
      wash(40, 338, .043, .35, .13, [0, 1, .54, .69, .36, .41, 0]);
      ring(156, 136, 220, .082, 134);
      break;
    case "hold":
      // With every hull moored, only the clock escapement moves.
      ring(0, 83, 312, .056, 221);
      wash(4, 62, .14, .54, .058, [0, 1, .22, 0]);
      ring(66, 58, 521, .035, 422);
      break;
    case "wake":
      // A moving hull without a fresh oar stroke. Both ends fade to
      // silence so long crossings can span several ticks.
      rowlock(.023);
      wash(0, 206, .037, .26, .087, [0, .38, .91, .72, 1, .65, .27, 0]);
      wash(21, 159, .21, .63, .041, [0, .47, .66, 1, .44, 0]);
      ring(105, 92, 392, .023, 908);
      break;
    case "step":
      // Oar bite, wash off the blade, then two droplets.
      rowlock(.052);
      ring(0, 126, 229, .086, 125);
      wash(0, 231, .047, .32, .109, [0, 1, .49, .66, .3, .52, 0]);
      wash(55, 141, .24, .72, .044, [0, .4, 1, .18, .38, 0]);
      ring(51, 112, 348, .048, 750);
      ring(133, 92, 499, .036, 1131);
      break;
    case "strokeB":
      motor(.051);
      ring(0, 166, 172, .085, 93);
      ring(25, 103, 401, .037, 299);
      wash(12, 207, .031, .203, .103, [0, .67, 1, .63, .41, .77, .37, 0]);
      ring(105, 112, 238, .046, 151);
      wash(95, 111, .17, .58, .038, [0, .64, 1, .22, 0]);
      break;
    case "wakeB":
      // Small surges in the hollow stern.
      motor(.032);
      wash(0, 193, .023, .177, .096, [0, .44, 1, .53, .3, .87, .54, 0]);
      ring(29, 142, 188, .034, 114);
      wash(84, 107, .061, .35, .049, [0, .51, 1, .53, 0]);
      break;
    case "strokeC":
      // Strizh: the sheet flicks twice and a fine spray clears the bow.
      bowSpray(.051);
      wash(0, 186, .13, .63, .083, [0, .73, .42, .91, .62, .77, .31, 0]);
      ring(2, 95, 472, .064, 239);
      wash(8, 51, .34, .83, .055, [0, 1, .23, 0]);
      ring(59, 89, 572, .049, 331);
      ring(113, 71, 660, .033, 1350);
      break;
    case "wakeC":
      bowSpray(.035);
      wash(0, 157, .18, .59, .069, [0, .31, .82, .42, .91, .56, .18, 0]);
      wash(26, 108, .24, .74, .036, [0, .76, .45, .94, .41, 0]);
      ring(46, 76, 718, .017, 1288);
      break;
    case "exchange":
      // Two short creases as the envelope slips into the pouch. The
      // brass spring catches at 42 ms and bounces once against the lid.
      wash(0, 39, .29, .82, .134, [0, .9, .27, 1, .18, 0]);
      wash(42, 29, .18, .68, .071, [0, 1, .37, 0]);
      ring(42, 114, 375, .084, 251);
      ring(67, 54, 1281, .044, 877);
      bell(42, 315, 663);
      wash(113, 187, .18, .64, .086, [0, .79, .45, 1, .27, 0]);
      ring(127, 136, 279, .069, 176);
      break;
    case "delivery":
      // A padded die hits the envelope, then lifts the paper by one
      // corner just before the bell rings.
      ring(0, 122, 300, .126, 186);
      wash(1, 39, .14, .64, .092, [0, 1, .61, .15, 0]);
      ring(28, 94, 193, .053, 106);
      wash(57, 58, .28, .79, .094, [0, .31, 1, .31, .68, 0]);
      wash(17, 263, .046, .36, .131, [0, 1, .28, .51, .21, 0]);
      ring(66, 103, 466, .083, 313);
      bell(99, 387, 845);
      ring(100, 346, 855, .04);
      break;
    case "chapter":
      // A larger press, a second mechanical click and a long resonating bell.
      ring(0, 165, 215, .145, 99);
      wash(8, 245, .14, .65, .08, [0, 1, .37, .29, .68, 0]);
      ring(128, 110, 377, .13, 236);
      bell(205, 780, 619);
      ring(205, 698, 626, .033);
      break;
    case "unison":
      // Two hulls berth together and excite one broad, beating brass shell.
      ring(0, 197, 168, .151, 95);
      ring(27, 183, 276, .091, 119);
      wash(7, 295, .095, .52, .104, [0, 1, .28, .81, .47, .17, 0]);
      bell(164, 710, 785);
      ring(167, 627, 793, .047);
      ring(165, 348, 1857, .027);
      wash(231, 543, .12, .44, .061, [0, .47, 1, .37, .56, 0]);
      // The pennant catches twice in the wind. Its shackle taps the mast.
      wash(392, 263, .14, .57, .058, [0, .43, .91, .25, .48, .11, 0]);
      wash(556, 173, .27, .75, .052, [0, 1, .34, .59, .17, 0]);
      ring(638, 128, 314, .047, 182);
      break;
    case "win":
      // The thud of the postmark, paper and a brass counter bell.
      ring(0, 165, 195, 0.18, 90);
      ring(4, 80, 521, 0.085, 355);
      wash(4, 195, 0.12, 0.73, 0.12, [0, 1, 0.35, 0.5, 0]);
      bell(110, 620, 754);
      break;
    case "collision":
      ring(0, 180, 226, .15, 115);
      ring(26, 116, 462, .072, 269);
      wash(39, 261, .08, .37, .134, [0, 1, .21, .47, 0]);
      break;
    case "tide":
      wash(0, 389, .13, .5, .109, [0, .4, 1, .8, .4, 0]);
      ring(35, 279, 461, .087, 207);
      // A buoy nudges the boom, then a drop falls from the chain.
      ring(174, 174, 193, .048, 113);
      wash(186, 134, .072, .39, .043, [0, 1, .32, .58, 0]);
      ring(271, 117, 389, .036, 968);
      break;
    case "error":
      ring(0, 125, 237, 0.135, 155);
      ring(85, 115, 171, 0.112, 116);
      break;
    case "rewind":
      wash(0, 175, 0.22, 0.74, 0.14, [0, 0.18, 0.45, 1, 0]);
      ring(112, 66, 520, 0.093, 345);
      break;
    case "swell":
      wash(0, durationMs.swell, 0.035, 0.22, 0.067,
        [0, 0.58, 1, 0.49, 0.39, 0.73, 0.35, 0.94, 0.71, 0.46, 0.79, 0.4, 0]);
      break;
    case "harbour":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Small wakes pass under a timber pier. A loose mooring block
        // shifts and drips as each side rises at a different time.
        wash(0, durationMs.harbour, .029, .23, .042,
          side ? [0, .31, .72, .51, .84, .56, .34, .71, .96, .32, .59, 0]
            : [0, .83, .62, .24, .56, .31, .91, .57, .28, .65, .82, 0], side);
        const pick = scatter(371 + side);
        for (const at of side ? [1229, 4546, 7083, 9701, 12169] : [436, 2947, 6718, 8634, 11490]) {
          wash(at, 1154, .086, .39, .037, [0, .27, .52, 1, .44, .61, .39, .17, 0]);
          ring(at + 403, 289, 128 + pick(30), .012, 94);
          for (let i = 0; i < 3; i++)
            ring(at + 573 + pick(470), 86 + pick(55), 409 + pick(317), .009, 1217);
        }
        // A slow launch passes left to right. Each soft exhaust pulse
        // changes pitch and distance, then dissolves into its own wake.
        for (let i = 0; i < 39; i++) {
          const t = i / 38;
          const at = 1968 + Math.round(143 * i + .27 * i * i);
          const gain = .019 * Math.sin(Math.PI * t) * (.3 + (side ? t : 1 - t));
          const hz = 107 - 11 * t;
          ring(at, 229, hz, gain, hz * .86);
          ring(at, 156, hz * 2.08, gain * .52);
          wash(at, 138, .018, .19, gain * 1.47, [0, 1, .48, .17, 0]);
        }
        wash(4998 + 1369 * side, 3784, .16, .53, .019, [0, .27, .8, .41, 1, .57, .31, 0]);
        // The lamplighter shuts a glass lantern, followed by the faint
        // reflection of the latch from the quay on the opposite bank.
        const at = 10024 + side * 53;
        ring(at, 117, 323, side ? .006 : .016, 171);
        ring(at + 46, 671, 1311, side ? .005 : .011);
        ring(at + 46, 433, 1303, side ? .003 : .006);
        wash(at + 58, 544, .19, .65, .014, [0, .41, 1, .34, .21, 0]);
        // A mooring chain pulls taut against a capstan. Its small
        // reflections arrive later and softer on the farther bank.
        for (const knock of [1494, 1656, 1710]) {
          const t = knock + (side ? 0 : 38);
          ring(t, 262, 303, side ? .012 : .006, 247);
          ring(t + 11, 189, 973 + knock % 73, side ? .009 : .004);
          wash(t, 112, .23, .68, .012, [0, 1, .36, 0]);
        }
      }
      break;
    case "storm":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Two air masses overlap. The high gust crosses the bow from
        // port to starboard, with a lower wind in the opposite direction.
        wash(0, durationMs.storm, .025, .193, .057,
          side ? [0, .43, .81, .86, .48, .22, .41, .77, .57, .93, .49, .21, 0]
            : [0, .81, .97, .45, .26, .48, .65, .52, .83, .38, .56, .71, 0], side);
        wash(468 + side * 831, 12562, .22, .64, .021,
          [0, .37, .96, .55, .25, .11, .38, .28, .67, .57, 1, .41, 0], 813 + side);

        // Water hitting the breakwater rolls up, breaks and recedes.
        // Each crest reaches the two sides at a different time.
        const crests = side ? [975, 3540, 7821, 11126, 13500] : [416, 3966, 8280, 10652, 13068];
        for (const at of crests) {
          wash(at, 1993, .035, .34, .047, [0, .19, .41, 1, .71, .53, .58, .22, 0]);
          wash(at + 495, 1078, .27, .82, .018, [0, .48, 1, .51, .64, .19, 0]);
        }

        // Distant thunder. A soft-edged low rumble with the same pressure
        // front in both ears, followed by two separate diffuse reflections.
        const at = 4678 + side * 17;
        wash(at, 3671, .023, .078, side ? .115 : .133,
          [0, .21, .92, 1, .57, .72, .32, .45, .18, .28, .1, 0], 17 * (1 - side));
        wash(at + 413 + side * 91, 3046, .011, .047, .103,
          [0, .66, .42, .91, .65, .38, .27, .1, 0]);
        wash(at + 1517 - side * 68, 2361, .035, .12, .052,
          [0, .34, .85, .42, .61, .25, 0]);
        // Rope under strain and a wet flag flapping after the squall.
        call(11921 + side * 24, 557, 258, 35, 75, side ? .004 : .008, 19);
        wash(12310 + side * 131, 589, .071, .45, .023, [0, .51, .2, 1, .32, .7, .21, 0]);
      }
      break;
    case "bay":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        wash(0, durationMs.bay, .24, .68, .024,
          side ? [0, .48, .75, .23, .65, .23, .57, .86, .37, .33, .97, .32, 0]
            : [0, .83, .3, .21, .61, .4, .36, 1, .49, .16, .69, .28, 0], side);
        for (const at of side ? [1386, 4523, 9810] : [912, 3021, 7394]) {
          wash(at, 393, .05, .4, .022, [0, 1, .48, .21, .29, 0]);
          ring(at + 74, 98, 380 + at % 113, .008, 880);
          ring(at + 172, 71, 635, .005, 940);
        }
        gull(3584, 567, 1002, side ? .006 : .009);
        gull(4419, 324, 926, side ? .004 : .006);
        // A moored buoy lists into the trough of an outgoing wash.
        breaker(7432 + side * 294, .029);
        const at = 8532 + (side ? 0 : 37);
        ring(at, 832, 539, side ? .011 : .005);
        ring(at, 462, 1369, side ? .004 : .002);
        ring(at + 306, 638, 537, side ? .004 : .002);
      }
      break;
    case "fjord":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Broad rushing wind, then two narrow gusts between the cliffs.
        wash(0, durationMs.fjord, .013, .16, .081,
          side ? [0, .36, .58, .94, .47, .28, .71, .46, 0]
            : [0, .76, .93, .48, .32, .41, .64, .87, 0], side);
        // Two distant, breathy seal barks and an echo from the cliff.
        const bark = 2964 + side * 31;
        call(bark, 327, 332, 81, 124, side ? .005 : .009, 18);
        call(bark + 443, 243, 318, 58, 139, side ? .004 : .007, 21);
        call(bark + 712, 334, 331, 80, 122, side ? .004 : .002, 6);
        for (const at of side ? [1618, 4945] : [970, 5223]) {
          wash(at, 2026, .22, .63, .016, [0, .38, 1, .53, .16, 0]);
          // A slowly drifting resonance excited by the wind itself.
          let last = 0, band = 0;
          for (let i = 0; i < 2026 * ms; i++) {
            const t = i / (2026 * ms);
            const k = .18 + .071 * (1 - (2 * t - 1) ** 2);
            last += k * band;
            const j = at * ms + i;
            band += k * (pcm[j] - last - .052 * band);
            pcm[j] += last * .31 * t * (1 - t);
          }
        }
      }
      break;
    case "rain":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        wash(0, durationMs.rain, .34, .87, .023,
          side ? [0, .44, .84, .54, .78, 1, .6, .39, 0]
            : [0, .75, .58, .93, 1, .62, .71, .52, 0], side);
        // Rainwater tips out of a sagging awning at the pier.
        const spill = 4705 + side * 232;
        wash(spill, 1028, .071, .42, .032, [0, .56, 1, .63, .31, .19, .24, 0]);
        for (const delay of [381, 453, 547, 710, 1042])
          ring(spill + delay, 83, 418 + delay % 203, .009, 1091);
        // Scattered impacts on the wooden pier, moving left to right.
        const pick = scatter(875 + side);
        for (let at = 165 + side * 114; at < durationMs.rain - 166; at += 18 + pick(98)) {
          wash(at, 18 + pick(29), .25, .9, .013 + pick(16) / 1000, [0, 1, .39, .18, 0]);
          if (!pick(4)) ring(at, 34 + pick(45), 550 + pick(640), .011, 1520);
        }
      }
      break;
    case "moon":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Isolated ripples, quiet drops and the hollow rocking of the hull.
        wash(0, durationMs.moon, .045, .24, .025,
          side ? [0, .28, .75, .53, .37, .69, .1, 0] : [0, .71, .53, .25, .81, .36, .54, 0], side);
        // A whale surfaces beyond the headland. Low, gently descending
        // call followed by the air rushing out of the blowhole.
        call(2120 + side * 17, 1716, 192, 38, 102, side ? .004 : .007, 1.5);
        wash(3812 + side * 134, 831, .06, .44, .019, [0, 1, .71, .49, .26, .19, 0]);
        for (const at of side ? [1837, 5824] : [934, 3670, 7512]) {
          wash(at, 957, .08, .38, .032, [0, .41, 1, .31, .45, .21, 0]);
          ring(at + 331, 249, 154, .012, 88);
          ring(at + 645, 127, 435 + at % 118, .012, 982);
        }
      }
      break;
    case "lagoon":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Small, fast wavelets breaking in the shallows. A shorebird
        // flutters across the bay, its calls receding to the right.
        wash(0, durationMs.lagoon, .13, .49, .026,
          side ? [0, .6, 1, .25, .67, .9, .4, .77, 0]
            : [0, .89, .45, .73, .95, .48, .67, .34, 0], side);
        const pick = scatter(173 + side);
        for (let at = 239 + side * 331; at < 7920; at += 562 + pick(593)) {
          wash(at, 388 + pick(336), .16, .73, .033, [0, .24, 1, .53, .64, .28, 0]);
          for (let j = 0; j < 4; j++)
            ring(at + 146 + pick(301), 46 + pick(64), 592 + pick(520), .009, 1747);
        }
        for (const at of [2692, 2947, 3573]) {
          const close = (at < 3100) !== !!side;
          gull(at, at === 3573 ? 207 : 139, 1970 - at % 235, close ? .008 : .004);
        }
        // A short pair of rising dolphin whistles behind the shallows.
        call(5911 + side * 13, 364, 1241, 373, -506, side ? .006 : .003, 4);
        call(6384 + side * 21, 216, 1572, 437, 152, side ? .003 : .005, 7);
      }
      break;
    case "aurora":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        wash(0, durationMs.aurora, .017, .146, .058,
          side ? [0, .27, .78, .62, .23, .41, .93, .55, 0]
            : [0, .61, .88, .34, .21, .75, .46, .22, 0], side);
        // Wind-blown snow and the distant reply from the opposite bank.
        wash(3092 + 750 * side, 4065, .31, .79, .014, [0, .34, .72, .46, 1, .35, 0]);
        // A diving seal draws air through a gap in the ice.
        const breath = 5016 + (side ? 0 : 72);
        wash(breath, 1087, .092, .58, .022, [0, .16, .77, .34, .08, 1, .67, .19, 0]);
        call(breath + 479, 499, 262, 46, 123, side ? .007 : .003, 13);
        for (const at of [1846, 7359]) {
          const near = (at < 3000) !== !!side;
          const t = at + (near ? 0 : 49);
          wash(t, 88, .14, .73, near ? .029 : .012, [0, 1, .25, .17, 0]);
          ice(t, near ? .019 : .009);
          ice(t + 217, near ? .004 : .007);
        }
      }
      break;
    case "basalt":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Low surf in rock cavities. Water turns to steam across the
        // warm shelf, exposing small impacts from cooling pebbles.
        wash(0, durationMs.basalt, .008, .085, .084,
          side ? [0, .29, .86, .41, .67, .97, .66, .53, 0]
            : [0, .84, .39, .93, .77, .44, .19, .65, 0], side);
        // Surf pressurises a narrow opening in the rock.
        breaker(4277 - side * 305, .033);
        const vent = 5139 - side * 28;
        ring(vent, 360, 134, .017, 72);
        wash(vent + 92, 603, .14, .58, .018, [0, .31, 1, .71, .37, .16, 0]);
        const pick = scatter(224 + side);
        for (const at of side ? [1356, 3651, 6772] : [412, 3239, 5690]) {
          wash(at, 1825, .23, .76, .032, [0, 1, .87, .56, .64, .33, .28, 0]);
          ring(at + 32, 343, 104 + pick(51), .017, 63);
          for (let j = 0; j < 19; j++)
            wash(at + 375 + pick(1265), 17 + pick(24), .28, .89, .018, [0, 1, .16, 0]);
        }
      }
      break;
    case "reef":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // The submerged perspective softens the surf. Rising pockets of
        // air break into smaller bubbles between scattered shrimp snaps.
        wash(0, durationMs.reef, .021, .134, .057,
          side ? [0, .39, .64, .87, .37, .79, .66, 0]
            : [0, .83, .69, .43, .98, .27, .57, 0], side);
        // A submerged call curves under the reef and fades to port.
        call(2637 + side * 14, 1417, 392, -109, 125, side ? .007 : .004, 3);
        call(3907 - side * 9, 664, 267, 119, 57, side ? .002 : .005, 1);
        const pick = scatter(560 + side);
        for (const at of side ? [1652, 4895, 7619] : [574, 3633, 6821]) {
          wash(at, 956, .077, .36, .022, [0, 1, .32, .45, .21, 0]);
          for (let j = 0; j < 9; j++) {
            const hz = 291 + pick(212 + j * 78);
            ring(at + j * 88 + pick(105), 122 + pick(107), hz, .016, hz * 2.48);
          }
        }
        for (let at = 172 + side * 147; at < 9400; at += 107 + pick(488)) {
          wash(at, 16, .26, .85, .021, [0, 1, .27, 0]);
          wash(at + 18, 27, .21, .68, .012, [0, .77, .15, 0]);
        }
      }
      break;
  }
  if (arrivals >= 2) {
    // Make room in the decaying bell, leaving the stamp itself intact.
    // The last response fits even the shortest reward (735 ms).
    const contact = impactMs[name] ?? 0;
    for (let i = (contact + 80) * ms; i < pcm.length; i++) {
      const u = Math.min(1, (i / ms - contact - 80) / 130);
      pcm[i] *= 1 - .56 * u * u * (3 - 2 * u);
    }
    for (let i = 0; i < arrivals; i++) {
      const at = contact + saluteMs(i);
      // A short, breathy launch whistle with a turning valve and the
      // patter of spray. Hulls answer one another across the harbour.
      ring(at, 61, 484, .059, 226);
      call(at + 3, 99, 366 - 8 * i, 74, 127, .069, 7);
      ring(at + 9, 114, 1435 + 13 * i, .048, 1223);
      wash(at + 34, 132, .105, .53, .073, [0, .71, .23, 1, .36, .45, .16, 0]);
      if (i === 2) {
        // A last bright valve chatter and the pennant snapping open.
        ring(at + 17, 102, 2083, .028, 1722);
        wash(at + 57, 111, .22, .74, .051, [0, .5, .35, 1, .1, 0]);
      }
    }
  }
  return buffer;
}
