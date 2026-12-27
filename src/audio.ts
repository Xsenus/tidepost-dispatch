import { scenes, synthesize, type Cue, type Sample } from "./foley.ts";
export type { Cue } from "./foley.ts";

function stop(sources: Set<AudioBufferSourceNode>) {
  for (const source of sources) {
    source.onended = null;
    source.disconnect();
    source.stop();
  }
  sources.clear();
}

/** Horizontal coordinates use the same 0–100 scale as the port map. */
export interface SoundPosition { x: number; fromX?: number; boat?: string }

function pan(x: number) {
  // Keep both ears in the mix even for a port at the edge of the screen.
  return .68 * Math.max(-1, Math.min(1, (x - 50) / 50));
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
  private pending?: { cue: Cue; at: number; position?: SoundPosition };
  private samples = new Map<Sample, AudioBuffer>();
  private weatherCache = new Set<Sample>();
  private effects = new Set<AudioBufferSourceNode>();
  private panners: { node: StereoPannerNode; busy: boolean }[] = [];
  private waves = new Set<AudioBufferSourceNode>();
  private last = new Map<Cue, { at: number; variant: number }>();
  private seaTime = 0;
  private seaStart = 0;
  private setting = 0;
  private coast?: { swell: GainNode; weather: GainNode[] };
  private foreground?: { scene: number; slot: number; source: AudioBufferSourceNode };
  private fading = false;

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
        if (!this.coast) {
          this.coast = { swell: ctx.createGain(), weather: [ctx.createGain(), ctx.createGain()] };
          for (const bus of [this.coast.swell, ...this.coast.weather]) bus.connect(this.buses.sea);
        }
        this.start(ctx, "swell", true, this.coast.swell);
        this.changeWeather();
      }
      const pending = this.pending;
      this.pending = undefined;
      if (pending && performance.now() - pending.at < 250) this.play(pending.cue, pending.position);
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
    for (const slot of this.panners) slot.busy = false;
  }

  /** Rendering may call this repeatedly. A silent game allocates nothing. */
  scene(index: number) {
    if (!scenes[index] || index === this.setting) return;
    this.setting = index;
    this.changeWeather();
  }

  private changeWeather() {
    const ctx = this.ctx, coast = this.coast, old = this.foreground;
    if (!ctx || !coast || !this.ambient || !this.ready || this.hidden ||
        this.fading || old?.scene === this.setting) return;
    const scene = scenes[this.setting];
    const slot = old?.slot === 0 ? 1 : 0;
    const bus = coast.weather[slot];
    try {
      // Mute the spare slot before connecting it, even if synthesis takes
      // longer than one audio block on a slow device.
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setValueAtTime(old ? 0 : 1, ctx.currentTime);
      const source = this.start(ctx, scene.sample, true, bus);
      const now = ctx.currentTime, end = now + .65;
      this.foreground = { scene: this.setting, slot, source };
      coast.swell.gain.cancelScheduledValues(now);
      if (old) coast.swell.gain.setTargetAtTime(scene.swell, now, .19);
      else coast.swell.gain.setValueAtTime(scene.swell, now);
      if (!old) return;
      bus.gain.setValueAtTime(0, now);
      // Linear, complementary ramps bound the sum. If the player skips
      // chapters faster than the fade, follow only the last requested one.
      this.fading = true;
      bus.gain.linearRampToValueAtTime(1, end);
      const outgoing = coast.weather[old.slot].gain;
      outgoing.setValueAtTime(1, now);
      outgoing.linearRampToValueAtTime(0, end);
      old.source.onended = () => {
        this.waves.delete(old.source);
        old.source.disconnect();
        this.fading = false;
        this.changeWeather();
      };
      old.source.stop(end);
    } catch {
      this.ambient = false;
      this.stopSea();
      if (!this.enabled) this.sleep();
    }
  }

  private stopSea() {
    if (this.ctx && this.waves.size) this.seaTime += this.ctx.currentTime - this.seaStart;
    this.foreground = undefined;
    this.fading = false;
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

  // At most one panner per live voice. Never move a previous sound when
  // scheduling a new one, including a second boat in mid-crossing.
  private spatial(ctx: AudioContext, point: SoundPosition, duration: number) {
    if (!Number.isFinite(point.x) || !ctx.createStereoPanner) return;
    try {
      let slot = this.panners.find(p => !p.busy);
      if (!slot) {
        slot = { node: ctx.createStereoPanner(), busy: false };
        slot.node.connect(this.buses!.effects);
        this.panners.push(slot);
      }
      const now = ctx.currentTime, param = slot.node.pan;
      const from = Number.isFinite(point.fromX) ? point.fromX! : point.x;
      param.cancelScheduledValues(now);
      param.setValueAtTime(pan(from), now);
      if (from !== point.x) param.linearRampToValueAtTime(pan(point.x), now + Math.min(.24, duration * .68));
      slot.busy = true;
      return slot;
    } catch {
      // Older WebViews can support AudioBufferSource but lack stereo panning.
      return;
    }
  }

  private start(ctx: AudioContext, name: Sample, loop: boolean, bus: GainNode, rate = 1, point?: SoundPosition) {
    // Retain the last three stereo environments in order of use. The
    // outgoing coast remains cached through the fade, even on a fast skip.
    // Effects and the common swell are small and stay resident.
    if (loop && name !== "swell") {
      this.weatherCache.delete(name);
      this.weatherCache.add(name);
      if (this.weatherCache.size > 3) {
        const [oldest] = this.weatherCache;
        this.weatherCache.delete(oldest);
        this.samples.delete(oldest);
      }
    }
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
    const slot = point && this.spatial(ctx, point, buffer.duration / rate);
    source.connect(slot?.node ?? bus);
    source.onended = () => {
      if (slot) slot.busy = false;
      sources.delete(source);
      source.disconnect();
    };
    const position = this.seaTime + (ctx.currentTime - this.seaStart);
    source.start(0, loop ? position % buffer.duration : 0);
    sources.add(source);
    return source;
  }

  play(cue: Cue, position?: SoundPosition) {
    if (!this.enabled || this.hidden) return;
    if (!this.ready || this.ctx?.state !== "running") {
      // One short grace period for the first gesture, never a backlog after pause.
      if (this.starting) this.pending = { cue, at: performance.now(), position };
      return;
    }
    const at = this.ctx.currentTime;
    const last = this.last.get(cue);
    if (last && at - last.at < .045) return;
    if (this.effects.size >= 4) {
      if (!["win", "chapter", "seal", "souvenir", "radio", "rescue", "error", "collision", "tide"].includes(cue)) return;
      this.stopEffects();
    }
    try {
      const variant = last ? (last.variant + 1) % 4 : 0;
      this.last.set(cue, { at, variant });
      // A lower, heavier hull for B and a lighter one for C. Reuse PCM.
      const hull = position?.boat === "B" ? .885 : position?.boat === "C" ? 1.125 : 1;
      const rate = hull * [1, .949, 1.044, .978][variant];
      this.start(this.ctx, cue, false, this.buses!.effects, rate, position);
    } catch {
      // A broken audio device must never interrupt stamping or saving.
      this.unavailable();
    }
  }
}
