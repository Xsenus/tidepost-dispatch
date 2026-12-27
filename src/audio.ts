// Original Foley synthesized once per sound. No downloads, timers or render-loop work.
const durationMs = {
  select: 105, paper: 185, start: 385, step: 235, exchange: 360,
  delivery: 490, win: 735, error: 205, rewind: 180,
  wait: 148, plot: 164, hint: 298, pause: 132, speed: 168, contract: 310,
  collision: 312, tide: 400, chapter: 988,
  swell: 11300, foam: 8700,
};
type Sample = keyof typeof durationMs;
export type Cue = Exclude<Sample, "swell" | "foam">;

function synthesize(ctx: AudioContext, name: Sample) {
  const rate = name === "swell" || name === "foam" ? 12000 : 24000;
  const ms = rate / 1000;
  const buffer = ctx.createBuffer(name === "foam" ? 2 : 1, durationMs[name] * ms, rate);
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
    case "foam":
      // A wide, light spray on top of a centred low swell. The two sides
      // have independent ripples and different peaks within each wave.
      for (let side = 0; side < 2; side++) {
        pcm = buffer.getChannelData(side);
        wash(0, durationMs.foam, .24, .68, .024,
          side ? [0, .48, .75, .23, .65, .23, .57, .86, .37, .33, .97, .32, 0]
            : [0, .83, .3, .21, .61, .4, .36, 1, .49, .16, .69, .28, 0], side);
        for (const at of side ? [1386, 4523, 7610] : [912, 3021, 6494]) {
          wash(at, 393, .05, .4, .022, [0, 1, .48, .21, .29, 0]);
          ring(at + 74, 98, 380 + at % 113, .008, 880);
          ring(at + 172, 71, 635, .005, 940);
        }
      }
      break;
  }
  return buffer;
}

function stop(sources: Set<AudioBufferSourceNode>) {
  for (const source of sources) {
    source.onended = null;
    source.disconnect();
    source.stop();
  }
  sources.clear();
}

export type Channel = "effects" | "sea";
export type Volumes = Record<Channel, number>;
export const defaults: Volumes = { effects: 88, sea: 75 };

export class Signal {
  enabled: boolean;
  ambient: boolean;
  readonly levels: Volumes;
  private ctx?: AudioContext;
  private buses?: Record<Channel, GainNode>;
  private gesture = false;
  private hidden = false;
  private ready = false;
  private generation = 0;
  private starting?: Promise<void>;
  private pending?: { cue: Cue; at: number };
  private samples = new Map<Sample, AudioBuffer>();
  private effects = new Set<AudioBufferSourceNode>();
  private waves = new Set<AudioBufferSourceNode>();
  private last = new Map<Cue, { at: number; variant: number }>();
  private seaTime = 0;
  private seaStart = 0;

  constructor(enabled = false, ambient = false, levels = defaults) {
    this.enabled = enabled;
    this.ambient = ambient;
    this.levels = { ...levels };
  }

  /** Call from a user gesture only, even when preferences were restored. */
  unlock() {
    this.gesture = true;
    return this.activate();
  }

  private mix(channel: Channel, fadeIn = false) {
    if (!this.ctx || !this.buses) return;
    const gain = this.buses[channel].gain;
    const time = this.ctx.currentTime;
    // Smooth an entire drag with a short time constant. Repeated targets
    // approach the latest value continuously, without restarting a source.
    gain.cancelScheduledValues(time);
    if (fadeIn) gain.setValueAtTime(0, time);
    gain.setTargetAtTime((this.levels[channel] / 100) ** 1.5, time, fadeIn ? .15 : .015);
  }

  private async activate() {
    if (this.hidden || !this.gesture || (!this.enabled && !this.ambient)) return;
    const generation = this.generation;
    try {
      const ctx = this.ctx ??= new AudioContext();
      if (!this.ready || ctx.state !== "running") {
        this.ready = false;
        await (this.starting ??= ctx.resume());
        // A hide, mute or newer resume may have overtaken the permission prompt.
        if (generation !== this.generation) return;
        this.starting = undefined;
        this.ready = ctx.state === "running";
      }
      if (!this.ready) return;
      if (!this.buses) {
        this.buses = { effects: ctx.createGain(), sea: ctx.createGain() };
        for (const channel of ["effects", "sea"] as const) {
          const bus = this.buses[channel];
          bus.gain.value = (this.levels[channel] / 100) ** 1.5;
          bus.connect(ctx.destination);
        }
      }
      if (this.ambient && !this.waves.size) {
        this.seaStart = ctx.currentTime;
        this.mix("sea", true);
        this.start(ctx, "swell", true);
        this.start(ctx, "foam", true);
      }
      const pending = this.pending;
      this.pending = undefined;
      if (pending && performance.now() - pending.at < 250) this.play(pending.cue);
    } catch {
      if (generation === this.generation) this.unavailable();
    }
  }

  /** Zero really mutes. Keep the last audible level for the independent switches. */
  async setVolume(channel: Channel, percent: number) {
    if (!Number.isFinite(percent)) return;
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    if (channel === "sea") this.ambient = value > 0;
    else this.enabled = value > 0;
    if (value) {
      this.levels[channel] = value;
      this.mix(channel);
    } else if (channel === "sea") this.stopSea();
    else this.stopEffects();
    if (this.enabled || this.ambient) await this.unlock();
    else this.sleep();
  }

  async toggle() {
    const generation = this.generation;
    await this.setVolume("effects", this.enabled ? 0 : this.levels.effects);
    if (generation === this.generation && this.enabled) this.play("select");
    return this.enabled;
  }

  async toggleAmbient() {
    await this.setVolume("sea", this.ambient ? 0 : this.levels.sea);
    return this.ambient;
  }

  private stopEffects() {
    this.pending = undefined;
    this.last.clear();
    stop(this.effects);
  }

  private stopSea() {
    if (this.ctx && this.waves.size) this.seaTime += this.ctx.currentTime - this.seaStart;
    stop(this.waves);
  }

  private unavailable() {
    this.enabled = this.ambient = false;
    this.sleep();
  }

  private sleep() {
    this.generation++;
    this.ready = false;
    this.starting = undefined;
    this.stopEffects();
    this.stopSea();
    // The sources are already disconnected even if the platform refuses suspend.
    void this.ctx?.suspend?.().catch(() => {});
  }

  silence() {
    if (this.hidden) return;
    this.hidden = true;
    this.sleep();
  }

  resume() {
    this.hidden = false;
    return this.activate();
  }

  private start(ctx: AudioContext, name: Sample, loop: boolean, rate = 1) {
    let buffer = this.samples.get(name);
    if (!buffer) {
      buffer = synthesize(ctx, name);
      this.samples.set(name, buffer);
    }
    const sources = loop ? this.waves : this.effects;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    source.connect(this.buses![loop ? "sea" : "effects"]);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
    };
    source.start(0, loop ? this.seaTime % buffer.duration : 0);
    sources.add(source);
  }

  play(cue: Cue) {
    if (!this.enabled || this.hidden) return;
    if (!this.ready || this.ctx?.state !== "running") {
      // One short grace period for the first gesture, never a backlog after pause.
      if (this.starting) this.pending = { cue, at: performance.now() };
      return;
    }
    const at = this.ctx.currentTime;
    const last = this.last.get(cue);
    if (last && at - last.at < .045) return;
    if (this.effects.size >= 4) {
      if (!["win", "chapter", "error", "collision", "tide"].includes(cue)) return;
      stop(this.effects);
    }
    try {
      const variant = last ? (last.variant + 1) % 4 : 0;
      this.last.set(cue, { at, variant });
      this.start(this.ctx, cue, false, [1, .949, 1.044, .978][variant]);
    } catch {
      // A broken audio device must never interrupt stamping or saving.
      this.unavailable();
    }
  }
}
