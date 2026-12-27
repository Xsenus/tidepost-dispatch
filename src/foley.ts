// Original Foley synthesized once per sound. No downloads, timers or render-loop work.
const durationMs = {
  select: 105, paper: 185, start: 385, step: 235, exchange: 360,
  delivery: 490, win: 735, error: 205, rewind: 180,
  wait: 148, plot: 164, hint: 298, pause: 132, speed: 168, contract: 310,
  collision: 312, tide: 400, chapter: 988,
  expedition: 469, seal: 856,
  swell: 11300, bay: 11900, fjord: 8300, rain: 7900, moon: 9100,
};
export const scenes = [
  { sample: "bay", label: "Бухта и чайки", swell: 1 },
  { sample: "fjord", label: "Ветер во фьордах", swell: .68 },
  { sample: "rain", label: "Дождь у причала", swell: .79 },
  { sample: "moon", label: "Ночной прибой", swell: .52 },
] as const;
export type Sample = keyof typeof durationMs;
export type Cue = Exclude<Sample, "swell" | (typeof scenes)[number]["sample"]>;

export function synthesize(ctx: AudioContext, name: Sample) {
  const stereo = scenes.some(s => s.sample === name);
  const rate = name === "swell" || stereo ? 12000 : 24000;
  const ms = rate / 1000;
  const buffer = ctx.createBuffer(stereo ? 2 : 1, durationMs[name] * ms, rate);
  let pcm = buffer.getChannelData(0);

  // Damped resonance with an optional sweep, e.g. a drop of water.
  function ring(at: number, length: number, hz: number, gain: number, endHz = hz) {
    const count = length * ms, attack = 4 * ms;
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const level = gain * Math.min(1, i / attack) * (1 - t) ** 3;
      pcm[at * ms + i] += level * Math.sin(phase);
      phase += (2 * Math.PI / rate) * (hz + (endHz - hz) * t);
    }
  }

  // Band-limited noise. The gap between two smoothing rates sets its colour.
  function wash(at: number, length: number, low: number, high: number,
                gain: number, shape: number[], variation = 0) {
    let seed = length + at + 1 + variation, body = 0, bass = 0;
    const count = length * ms;
    for (let i = 0; i < count; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      body += high * (seed / 2147483648 - 1 - body);
      bass += low * (body - bass);
      const pos = i * (shape.length - 1) / (count - 1);
      const k = Math.min(Math.floor(pos), shape.length - 2);
      const x = pos - k;
      const level = shape[k] + x * x * (3 - 2 * x) * (shape[k + 1] - shape[k]);
      pcm[at * ms + i] += gain * level * (body - bass);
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

  switch (name) {
    case "select":
      ring(0, 100, 395, 0.12, 305);
      ring(0, 48, 865, 0.065);
      break;
    case "paper":
      wash(0, 180, 0.29, 0.86, 0.14, [0, 1, 0.3, 0.62, 0.15, 0]);
      break;
    case "wait":
      ring(0, 75, 580, 0.084, 402);
      ring(84, 62, 390, 0.095, 285);
      break;
    case "plot":
      // Short pencil stroke, then the wooden tip lifting off.
      wash(0, 111, 0.42, 0.92, 0.115, [0, 1, .47, .83, .62, .75, 0]);
      ring(96, 66, 610, .119, 487);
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
    case "start":
      bell(0, 380, 458);
      wash(15, 290, 0.07, 0.35, 0.09, [0, 1, 0.7, 0.3, 0]);
      break;
    case "step":
      wash(0, 230, 0.05, 0.26, 0.10, [0, 1, 0.38, 0.45, 0]);
      ring(39, 90, 360, 0.043, 720);
      break;
    case "exchange":
      wash(0, 140, 0.31, 0.76, 0.14, [0, 0.6, 1, 0.3, 0]);
      bell(76, 280, 663);
      break;
    case "delivery":
      ring(0, 108, 300, 0.098, 205);
      bell(24, 460, 845);
      break;
    case "chapter":
      // A larger press, a second mechanical click and a long resonating bell.
      ring(0, 165, 215, .145, 99);
      wash(8, 245, .14, .65, .08, [0, 1, .37, .29, .68, 0]);
      ring(128, 110, 377, .13, 236);
      bell(205, 780, 619);
      ring(205, 698, 626, .033);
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
      }
      break;
    case "fjord":
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        // Broad rushing wind, then two narrow gusts between the cliffs.
        wash(0, durationMs.fjord, .013, .16, .081,
          side ? [0, .36, .58, .94, .47, .28, .71, .46, 0]
            : [0, .76, .93, .48, .32, .41, .64, .87, 0], side);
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
        // Scattered impacts on the wooden pier, moving left to right.
        let seed = 875 + side;
        const pick = (limit: number) => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return Math.floor(seed / 4294967296 * limit);
        };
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
        for (const at of side ? [1837, 5824] : [934, 3670, 7512]) {
          wash(at, 957, .08, .38, .032, [0, .41, 1, .31, .45, .21, 0]);
          ring(at + 331, 249, 154, .012, 88);
          ring(at + 645, 127, 435 + at % 118, .012, 982);
        }
      }
      break;
  }
  return buffer;
}
