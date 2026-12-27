const key = "tidepost.music.v1";
type Preferences = Pick<Storage, "getItem" | "setItem">;

/** A single media element streams the long loop. It is created only in response
 * to a gesture, separately from the short synthesized Web Audio effects. */
export class Music {
  enabled = false;
  level = 24;
  message = "";
  onError?: () => void;
  private url: string;
  private storage?: Preferences;
  private player?: HTMLAudioElement;
  private hidden = false;
  private permission = false;
  private pending = false;
  private epoch = 0;

  constructor(url: string, storage?: Preferences) {
    this.url = url;
    this.storage = storage;
    try {
      const saved = JSON.parse(storage?.getItem(key) ?? "null");
      if (typeof saved?.enabled === "boolean" && Number.isInteger(saved.level) &&
          saved.level >= 1 && saved.level <= 100) {
        this.enabled = saved.enabled;
        this.level = saved.level;
      }
    } catch { /* No valid opt-in, remain silent. */ }
  }

  save() {
    try {
      this.storage?.setItem(key, JSON.stringify({ enabled: this.enabled, level: this.level }));
    } catch { /* The preference remains in this tab. */ }
  }

  /** Only invoked by the music switch or its range input. */
  setVolume(value: number) {
    if (!Number.isFinite(value) || this.hidden) return;
    const level = Math.max(0, Math.min(100, Math.round(value)));
    this.enabled = level > 0;
    this.message = "";
    if (!this.enabled) {
      this.pause();
      return;
    }
    this.level = level;
    if (this.player) this.player.volume = (level / 100) ** 1.5;
    this.unlock();
  }

  unlock() {
    if (!this.enabled || this.hidden) return;
    this.permission = true;
    this.play();
  }

  private fail() {
    this.pause();
    if (this.player) this.player.onerror = null;
    this.player = undefined;
    this.enabled = false;
    this.message = "Не удалось включить музыку. Нажмите «Музыка», чтобы повторить.";
    this.onError?.();
  }

  private play() {
    if (!this.permission || !this.enabled || this.hidden || this.pending || this.player?.paused === false)
      return;
    const epoch = ++this.epoch;
    try {
      if (!this.player) {
        const track = new Audio();
        this.player = track;
        track.preload = "none";
        track.loop = true;
        track.volume = (this.level / 100) ** 1.5;
        track.onerror = () => {
          if (this.player === track) this.fail();
        };
        track.src = this.url;
      }
      const player = this.player;
      this.pending = true;
      void player.play().then(() => {
        // A late completion must not start sound behind a portal pause or
        // cancel a newer restoration on this same element.
        if (this.epoch === epoch) this.pending = false;
        else if (this.hidden || !this.enabled || this.player !== player) player.pause();
      }, () => {
        if (this.epoch === epoch) this.fail();
      });
    } catch {
      this.fail();
    }
  }

  private pause() {
    this.epoch++;
    this.pending = false;
    this.player?.pause();
  }

  silence() {
    if (this.hidden) return;
    this.hidden = true;
    this.pause();
  }

  resume() {
    this.hidden = false;
    this.play();
  }
}
