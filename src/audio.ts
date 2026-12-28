import { impactMs, saluteMs, scenes, synthesize, type Cue, type Sample } from "./foley.ts";
import type { Crossing } from "./position.ts";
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
export interface SoundPosition { x: number; fromX?: number; boat?: string; motion?: Crossing }

interface Timing { at: number; hit?: number; salute?: number[]; travel?: number; progress?: number }
const awards = new Set<Cue>(["chapter", "seal", "souvenir", "rescue", "unison",
  "beacon", "allClear", "welcome", "homecoming"]);
const voyage = new Set<Cue>(["start", "step", "delivery", "exchange", "collision", "tide", "error",
  "win", ...awards]);
const priority = new Set<Cue>(["win", "radio", "error", "collision", "tide", ...awards]);
// Holding an arrow key in a picker should not fill all four voices before
// the next departure. Allow at most two overlapping turns of the same page.
const repeatDelay: Partial<Record<Cue, number>> = {
  scrub: .075, contract: .17, patrol: .16, postbag: .15, leaf: .12,
  sounding: .3, bearing: .19, passage: .16, fairway: .25,
};

function hullRate(id?: string) {
  return id === "B" ? .885 : id === "C" ? 1.125 : 1;
}

function waterSound(boat: string | undefined, stroke: boolean): Sample {
  if (boat === "B") return stroke ? "strokeB" : "wakeB";
  if (boat === "C") return stroke ? "strokeC" : "wakeC";
  return stroke ? "step" : "wake";
}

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
  private samples = new Map<Sample, { buffer: AudioBuffer; arrivals: number }>();
  private weatherCache = new Set<Sample>();
  private awardCache = new Set<Sample>();
  private effects = new Set<AudioBufferSourceNode>();
  private sailing = new Map<AudioBufferSourceNode, { timing: Timing; release: () => void }>();
  private panners: { node: StereoPannerNode; bus: GainNode; busy: boolean }[] = [];
  private fleet?: GainNode;
  private splice?: Float32Array<ArrayBuffer>;
  private reduced?: MediaQueryList;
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
    this.sailing.clear();
    for (const slot of this.panners) slot.busy = false;
  }

  // A new voyage cancels the whistles still to come. Ordinary bells
  // that have already struck can decay across the next automatic tick.
  private cancelCrossing(nextTick?: number) {
    for (const [source, { timing, release }] of this.sailing) {
      if (nextTick !== undefined && !timing.salute && timing.travel === undefined &&
          (timing.hit ?? timing.at) <= nextTick) continue;
      release();
      source.stop();
    }
  }

  /** Pause or rewind the voyage without silencing menu controls or the sea. */
  stopVoyage() {
    if (this.pending && voyage.has(this.pending.cue)) this.pending = undefined;
    this.cancelCrossing();
    for (const cue of voyage) this.last.delete(cue);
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
  private spatial(ctx: AudioContext, point: SoundPosition, bus: GainNode, duration: number, rate: number, timing?: Timing) {
    if (!Number.isFinite(point.x) || !ctx.createStereoPanner) return;
    try {
      let slot = this.panners.find(p => !p.busy && p.bus === bus) ?? this.panners.find(p => !p.busy);
      if (!slot) {
        slot = { node: ctx.createStereoPanner(), bus, busy: false };
        slot.node.connect(bus);
        this.panners.push(slot);
      } else if (slot.bus !== bus) {
        slot.node.disconnect();
        slot.node.connect(bus);
        slot.bus = bus;
      }
      const now = ctx.currentTime, param = slot.node.pan;
      const from = Number.isFinite(point.fromX) ? point.fromX! : point.x;
      param.cancelScheduledValues(now);
      if (timing?.travel) {
        const a = pan(from), b = pan(point.x);
        // Follow only the remaining part of the chart's easing curve.
        const u = timing.progress ?? 0;
        const value = (t: number) => a + (b - a) * t * t * (3 - 2 * t);
        param.setValueAtTime(value(u), timing.at);
        param.linearRampToValueAtTime(value(u + .25 * (1 - u)), timing.at + timing.travel * .25);
        param.linearRampToValueAtTime(value(u + .75 * (1 - u)), timing.at + timing.travel * .75);
        param.linearRampToValueAtTime(b, timing.at + timing.travel);
      } else if (timing?.salute && !this.reduced?.matches) {
        // The common strike stays centred between the piers. Each launch
        // then answers from its own berth, travelling only in the gaps.
        const hit = timing.hit ?? timing.at, seconds = 1 / (1000 * rate);
        param.setValueAtTime(pan(point.x), now);
        param.linearRampToValueAtTime(pan(point.x), hit + 135 * seconds);
        timing.salute.forEach((x, i) => {
          const at = hit + saluteMs(i) * seconds;
          param.linearRampToValueAtTime(pan(x), at);
          param.linearRampToValueAtTime(pan(x), at + 100 * seconds);
        });
        param.linearRampToValueAtTime(pan(point.x), hit + saluteMs(timing.salute.length) * seconds);
      } else {
        param.setValueAtTime(pan(from), now);
        if (from !== point.x) param.linearRampToValueAtTime(pan(point.x), now + Math.min(.24, duration * .68));
      }
      slot.busy = true;
      return slot;
    } catch {
      // Older WebViews can support AudioBufferSource but lack stereo panning.
      return;
    }
  }

  // Keep the seldom-needed long rewards separate from the stereo loops.
  // Eviction only drops our reference. Active sources finish normally.
  private retain(cache: Set<Sample>, name: Sample, limit: number) {
    cache.delete(name);
    cache.add(name);
    if (cache.size > limit) {
      const [oldest] = cache;
      cache.delete(oldest);
      this.samples.delete(oldest);
    }
  }

  // Find a quiet entry point within 2 ms of a delayed start. Reading just
  // this window avoids copying an entire playing buffer back to JS.
  private offset(buffer: AudioBuffer, fraction: number) {
    if (!buffer.copyFromChannel) return 0;
    const window = this.splice ??= new Float32Array(64);
    const start = Math.max(0, Math.round(fraction * buffer.length) - window.length / 2);
    buffer.copyFromChannel(window, 0, start);
    let quietest = 0;
    for (let i = 1; i < window.length; i++) {
      if (Math.abs(window[i]) < Math.abs(window[quietest])) quietest = i;
    }
    return (start + quietest) / buffer.sampleRate;
  }

  private start(ctx: AudioContext, name: Sample, loop: boolean, bus: GainNode, rate = 1,
                point?: SoundPosition, timing?: Timing) {
    if (loop && name !== "swell") this.retain(this.weatherCache, name, 3);
    // A joint finish replaces the solo version in the same cache slot.
    // A source already playing still owns its original immutable buffer.
    const arrivals = timing?.salute?.length ?? 0;
    let sample = this.samples.get(name);
    if (sample?.arrivals !== arrivals) {
      sample = { buffer: synthesize(ctx, name, arrivals), arrivals };
      this.samples.set(name, sample);
    }
    const { buffer } = sample;
    const sources = loop ? this.waves : this.effects;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    let offset = 0;
    if (timing?.travel) {
      // Integrate the original pitch ramp to skip the elapsed part of
      // the wake. Compressing the whole stroke into a late frame squeaks.
      const u = timing.progress ?? 0;
      if (u > 0) offset = this.offset(buffer, u * (rate + (1 - rate) * u));
      const first = rate + 2 * (1 - rate) * u, last = 2 - rate;
      const speed = 2 * (buffer.duration - offset) / (timing.travel * (first + last));
      source.playbackRate.setValueAtTime(speed * first, timing.at);
      source.playbackRate.linearRampToValueAtTime(speed * last, timing.at + timing.travel);
    } else {
      source.playbackRate.value = rate;
      if (timing?.hit !== undefined) {
        // Trim only the paper lead-in when a short tick or a slow frame
        // would move the clasp or stamp past its visible contact.
        const skip = (impactMs[name] ?? 0) / 1000 - (timing.hit - timing.at) * rate;
        if (skip > .001) offset = this.offset(buffer, skip / buffer.duration);
      }
    }
    const slot = point && this.spatial(ctx, point, bus, buffer.duration / rate, rate, timing);
    source.connect(slot?.node ?? bus);
    const release = () => {
      source.onended = null;
      if (slot) slot.busy = false;
      sources.delete(source);
      if (timing) this.sailing.delete(source);
      source.disconnect();
    };
    source.onended = release;
    if (loop) offset = (this.seaTime + (ctx.currentTime - this.seaStart)) % buffer.duration;
    source.start(timing?.at ?? 0, offset);
    if (timing) this.sailing.set(source, { timing, release });
    sources.add(source);
    return source;
  }

  // Concurrent hulls share an equal-power adjustment. All previous movement
  // voices are released before this bus changes level. Bells, UI and the
  // sea bypass it, so they retain their own volume and decay naturally.
  private fleetBus(ctx: AudioContext, count: number) {
    if (count <= 1) return this.buses!.effects;
    if (!this.fleet) {
      this.fleet = ctx.createGain();
      this.fleet.connect(this.buses!.effects);
    }
    this.fleet.gain.value = 1 / Math.sqrt(count);
    return this.fleet;
  }

  private crossing(ctx: AudioContext, cue: Cue, point: SoundPosition, motion: Crossing, rate: number) {
    const bus = this.buses!.effects, now = ctx.currentTime;
    if (motion.phase === "hold") {
      this.start(ctx, cue === "step" ? "hold" : cue, false, bus, rate, undefined, { at: now });
      return;
    }
    const strike = cue !== "step";
    const lead = { ...point, phase: motion.phase, pickup: motion.pickup, arriving: strike };
    const group = [lead, ...(motion.together ?? [])];
    const instant = (this.reduced ??= globalThis.matchMedia?.("(prefers-reduced-motion: reduce)"))?.matches;
    const span = instant ? 0 : Math.max(0, motion.ms / 1000);
    // Account for UI work (including saving the winning plan) since drawChart.
    const start = now - Math.max(0, performance.now() - motion.started) / 1000;
    const end = start + span;
    // A relay may finish on its first hop, or another hull can land
    // during the transfer. Only the boats making port share the stamp.
    const relay = cue === "exchange";
    const mail = cue === "delivery" || cue === "win" || awards.has(cue);
    const piers = cue === "unison" ? group : relay || mail ? group.filter(h =>
      h === lead ? motion.arriving ?? !relay : h.arriving) : undefined;
    const finish = !relay ? cue : piers?.length ? "delivery" : undefined;
    const pickup = start + .34 * span;
    const both = !!finish && !!span && pickup >= now - .02 &&
      (relay || motion.pickup && mail);
    // At double speed an old bell can still be decaying. Reclaim a tail
    // only if a current hull or contact would otherwise be silent.
    const needed = strike && end - now <= .06 ? 1 : group.length + Number(strike) + Number(both);
    if (this.effects.size + needed > 4) {
      for (const [source, { timing, release }] of this.sailing) {
        if (now - timing.at < .19) continue;
        release();
        source.stop();
        if (this.effects.size + needed <= 4) break;
      }
    }
    // The handoff or delivery keeps a voice, even during a triple departure.
    const available = (strike ? 3 : 4) - this.effects.size;
    const count = strike && end - now <= .06 ? 0 : Math.min(group.length, available);
    const water = this.fleetBus(ctx, count);
    for (let i = 0; i < count; i++) {
      const hull = group[i];
      const planned = start + (hull.pickup ? .34 * span : 0);
      const depart = Math.max(now, planned);
      const travel = end - depart;
      const sample = waterSound(hull.boat, hull.phase === "launch" && !hull.arriving);
      const speed = i ? hullRate(hull.boat) : rate;
      if (travel > .06) {
        // Preserve the attack when the main thread is less than one
        // frame late. The receiving boat has its own departure time.
        const delay = depart - planned;
        const progress = delay > .016 ? delay / (end - planned) : 0;
        this.start(ctx, sample, false, water, speed, hull, { at: depart, travel, progress });
      } else if (!strike && !span) {
        // A reduced-motion step keeps each boat audible at its endpoint.
        this.start(ctx, sample, false, water, speed, { x: hull.x }, { at: now, travel: 0 });
      }
    }
    if (!strike) return;
    const contact = (name: Cue, x: number, time: number, speed: number, salute?: number[]) => {
      const hit = Math.max(now, time);
      const at = Math.max(now, hit - (impactMs[name] ?? 0) / 1000 / speed);
      this.start(ctx, name, false, bus, speed, { x }, { at, hit, salute });
    };
    if (!finish || (both && this.effects.size < 3))
      contact("exchange", point.fromX ?? point.x, pickup, rate);
    if (finish) {
      const x = piers?.length ? piers.reduce((sum, p) => sum + p.x, 0) / piers.length : point.x;
      const speed = piers?.length === 1 && piers[0] !== lead
        ? rate * hullRate(piers[0].boat) / hullRate(point.boat) : rate;
      // Exact-time charts also ring for intermediate arrivals. Reserve
      // the salute for a finish. Chartbook deliveries have no reward.
      const salute = piers && piers.length > 1 && (cue === "unison" ||
        (motion.finished && (cue === "win" || awards.has(cue)))) ? piers.map(p => p.x) : undefined;
      contact(finish, x, start + span * .98, speed, salute);
    }
  }

  play(cue: Cue, position?: SoundPosition) {
    if (!this.enabled || this.hidden) return;
    if (!this.ready || this.ctx?.state !== "running") {
      // One short grace period for the first gesture, never a backlog after pause.
      if (this.starting) this.pending = { cue, at: performance.now(), position };
      return;
    }
    const at = this.ctx.currentTime;
    // Each tool limits both outcomes together, even when the user
    // alternates between open and closed slots. Applying is separate.
    const preview = cue === "bearing" || cue === "shoal";
    const slot = cue === "fairway" || cue === "mooring";
    const key = preview ? "bearing" : slot ? "fairway" : cue;
    const last = this.last.get(key);
    if (last && at - last.at < (repeatDelay[key] ?? .045)) return;
    if (voyage.has(cue)) this.cancelCrossing(at);
    if (this.effects.size >= 4) {
      if (!priority.has(cue)) return;
      this.stopEffects();
    }
    try {
      if (awards.has(cue)) this.retain(this.awardCache, cue, 4);
      const variant = last ? (last.variant + 1) % 4 : 0;
      this.last.set(key, { at, variant });
      // A lower, heavier hull for B and a lighter one for C. Reuse PCM.
      const rate = (preview ? 1 : hullRate(position?.boat)) * [1, .949, 1.044, .978][variant];
      if (position?.motion && voyage.has(cue)) {
        this.crossing(this.ctx, cue, position, position.motion, rate);
      } else {
        // Scrubbing a record locates the selected event, without replaying
        // movement, arrivals or rewards from the live voyage.
        const point = (cue === "scrub" || preview || slot) && position ? { x: position.x } : position;
        const sample = cue === "step" || cue === "wake" ? waterSound(point?.boat, cue === "step") : cue;
        this.start(this.ctx, sample, false, this.buses!.effects, rate, point, voyage.has(cue) ? { at } : undefined);
      }
    } catch {
      // A broken audio device must never interrupt stamping or saving.
      this.unavailable();
    }
  }
}
