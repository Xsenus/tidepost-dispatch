/** Original two-note signal, synthesized locally; silence until explicit user gesture. */
export class Signal {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  enabled = false;
  async toggle() {
    if (this.enabled) {
      this.silence();
      this.enabled = false;
      return false;
    }
    try {
      this.ctx ??= new AudioContext();
      await this.ctx.resume();
      this.enabled = this.ctx.state === "running";
      if (this.enabled) this.play(false);
    } catch {
      this.enabled = false;
    }
    return this.enabled;
  }
  silence() {
    try {
      this.gain?.disconnect();
    } catch {
      /* Node may already be detached. */
    }
    this.gain = null;
  }
  play(won: boolean) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== "running") return;
    this.silence();
    const gain = ctx.createGain();
    this.gain = gain;
    const osc = ctx.createOscillator(),
      start = ctx.currentTime;
    osc.type = "sine";
    osc.frequency.setValueAtTime(won ? 440 : 285, start);
    osc.frequency.setValueAtTime(won ? 660 : 365, start + 0.07);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.065, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.2);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      if (this.gain === gain) this.gain = null;
    };
  }
}
