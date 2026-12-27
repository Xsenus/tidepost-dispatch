// Original Foley synthesized once per sound. No downloads, timers or render-loop work.
const durationMs = {
  select: 105, paper: 185, start: 385, step: 235, exchange: 360,
  delivery: 490, win: 735, error: 205, rewind: 180,
  swell: 11300, foam: 8700,
};
type Sample = keyof typeof durationMs;
export type Cue = Exclude<Sample, "swell" | "foam">;

function synthesize(ctx: AudioContext, name: Sample) {
  const rate = name === "swell" || name === "foam" ? 12000 : 24000;
  const ms = rate / 1000;
  const buffer = ctx.createBuffer(1, durationMs[name] * ms, rate);
  const pcm = buffer.getChannelData(0);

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
                gain: number, shape: number[]) {
    let seed = length + at + 1, body = 0, bass = 0;
    const count = length * ms;
    for (let i = 0; i < count; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      body += high * (seed / 2147483648 - 1 - body);
      bass += low * (body - bass);
      const pos = i * (shape.length - 1) / (count - 1);
      const k = Math.min(Math.floor(pos), shape.length - 2);
      const level = shape[k] + (pos - k) * (shape[k + 1] - shape[k]);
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
    case "win":
      // The thud of the postmark, paper and a brass counter bell.
      ring(0, 165, 195, 0.18, 90);
      ring(4, 80, 521, 0.085, 355);
      wash(4, 195, 0.12, 0.73, 0.12, [0, 1, 0.35, 0.5, 0]);
      bell(110, 620, 754);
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
      wash(0, durationMs.foam, 0.24, 0.68, 0.026,
        [0, 0.83, 0.3, 0.21, 0.61, 0.4, 0.36, 1, 0.49, 0.16, 0.69, 0.28, 0]);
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

export class Signal {
  enabled: boolean;
  ambient: boolean;
  private ctx?: AudioContext;
  private gesture = false;
  private hidden = false;
  private ready = false;
  private generation = 0;
  private starting?: Promise<void>;
  private samples = new Map<Sample, AudioBuffer>();
  private effects = new Set<AudioBufferSourceNode>();
  private waves = new Set<AudioBufferSourceNode>();
  private variant = 0;

  constructor(enabled = false, ambient = false) {
    this.enabled = enabled;
    this.ambient = ambient;
  }

  /** Call from a user gesture only, even when preferences were restored. */
  unlock() {
    this.gesture = true;
    return this.activate();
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
      if (this.ready && this.ambient && !this.waves.size) {
        this.start(ctx, "swell", true);
        this.start(ctx, "foam", true);
      }
    } catch {
      if (generation === this.generation) this.unavailable();
    }
  }

  async toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      const generation = this.generation;
      await this.unlock();
      if (generation === this.generation) this.play("select");
    } else {
      stop(this.effects);
      if (!this.ambient) this.sleep();
    }
    return this.enabled;
  }

  async toggleAmbient() {
    this.ambient = !this.ambient;
    if (this.ambient) await this.unlock();
    else {
      stop(this.waves);
      if (!this.enabled) this.sleep();
    }
    return this.ambient;
  }

  private unavailable() {
    this.enabled = this.ambient = false;
    this.sleep();
  }

  private sleep() {
    this.generation++;
    this.ready = false;
    this.starting = undefined;
    stop(this.effects);
    stop(this.waves);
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

  private start(ctx: AudioContext, name: Sample, loop: boolean) {
    let buffer = this.samples.get(name);
    if (!buffer) {
      buffer = synthesize(ctx, name);
      this.samples.set(name, buffer);
    }
    const sources = loop ? this.waves : this.effects;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    if (name === "step" || name === "paper" || name === "select")
      source.playbackRate.value = [1, 0.96, 1.035, 0.985][this.variant++ % 4];
    source.connect(ctx.destination);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
    };
    source.start();
    sources.add(source);
  }

  play(cue: Cue) {
    if (!this.enabled || !this.ready || this.ctx?.state !== "running") return;
    if (this.effects.size >= 4) {
      if (cue !== "win" && cue !== "error") return;
      stop(this.effects);
    }
    try {
      this.start(this.ctx, cue, false);
    } catch {
      // A broken audio device must never interrupt stamping or saving.
      this.unavailable();
    }
  }
}
