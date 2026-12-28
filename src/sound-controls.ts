import "./mix.css";
import trackUrl from "./music/harbor.mp3?url";
import { scenes } from "./foley.ts";
import { Music } from "./music.ts";
import { defaults, Signal, type Channel } from "./audio.ts";

const key = "tidepost.mix.v1", volumeKey = "tidepost.volume.v1";

function loadLevels(storage?: Storage) {
  try {
    const saved = storage?.getItem(volumeKey);
    if (saved) {
      const levels = JSON.parse(saved);
      const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 100;
      if (valid(levels?.effects) && valid(levels?.sea))
        return { effects: levels.effects, sea: levels.sea };
    }
  } catch { /* Storage and playback are independent. */ }
  return defaults;
}

// Keep the same lifecycle for visibility, bfcache and host portal pauses.
class Mixer extends Signal {
  readonly music: Music;

  constructor(prefs: string, storage?: Storage) {
    super(prefs === "10" || prefs === "11", prefs === "01" || prefs === "11", loadLevels(storage));
    this.music = new Music(trackUrl, storage);
  }

  override scene(index: number) {
    if (!scenes[index]) return;
    super.scene(index);
    const label = document.querySelector('label[for="sea-level"]');
    const title = scenes[index].label;
    if (label && label.textContent !== title) label.textContent = title;
  }

  override silence() {
    this.music.silence();
    super.silence();
  }

  override resume() {
    this.music.resume();
    return super.resume();
  }
}

export function mountSound(effects: HTMLElement, ambient: HTMLElement, storage?: Storage) {
  let prefs = "";
  try { prefs = storage?.getItem(key) ?? ""; } catch { /* Session only. */ }
  const sound = new Mixer(prefs, storage);
  const { music } = sound;
  const group = ambient.parentElement!;
  const button = document.createElement("button");
  button.id = "mix-toggle";
  button.type = "button";
  button.title = "Громкость";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "mixer");
  button.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v9m0 6v3M12 3v3m0 6v9M19 3v10m0 6v2"/><circle cx="5" cy="15" r="2.6"/><circle cx="12" cy="9" r="2.6"/><circle cx="19" cy="16" r="2.6"/></svg>';
  const mixer = document.createElement("div");
  mixer.id = "mixer";
  mixer.hidden = true;
  mixer.setAttribute("role", "group");
  mixer.setAttribute("aria-label", "Громкость");
  mixer.innerHTML = `
    <label for="effects-level">Звуки действий</label><output for="effects-level"></output>
    <input type="range" id="effects-level" min="0" max="100"/>
    <label for="sea-level">Шум моря</label><output for="sea-level"></output>
    <input type="range" id="sea-level" min="0" max="100"/>
    <button id="music" type="button" aria-label="Музыка" aria-pressed="false">
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17V6l11-3v12M9 10l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/></svg>
      Музыка <small aria-hidden="true"></small>
    </button>
    <output for="music-level"></output>
    <input type="range" aria-label="Громкость музыки" id="music-level" min="0" max="100"/>
    <p id="music-message" role="status" hidden></p>`;
  group.append(button, mixer);
  const sliders = {
    effects: mixer.querySelector<HTMLInputElement>("#effects-level")!,
    sea: mixer.querySelector<HTMLInputElement>("#sea-level")!,
  };
  function show(open: boolean) {
    mixer.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) sliders.effects.focus({ preventScroll: true });
  }
  button.onclick = () => show(mixer.hidden);
  group.addEventListener("keydown", event => {
    if (event.key === "Escape" && !mixer.hidden) {
      show(false);
      button.focus();
    }
  });
  const dismiss = (event: Event) => {
    if (!mixer.hidden && event.target instanceof Node && !group.contains(event.target))
      show(false);
  };
  document.addEventListener("pointerdown", dismiss, true);
  document.addEventListener("focusin", dismiss, true);
  const blocked = () => document.hidden || document.body.inert || document.querySelector("main")?.inert;

  const musicButton = mixer.querySelector<HTMLButtonElement>("#music")!;
  const musicLevel = mixer.querySelector<HTMLInputElement>("#music-level")!;
  const message = mixer.querySelector<HTMLElement>("#music-message")!;
  function displayMusic() {
    musicButton.setAttribute("aria-pressed", String(music.enabled));
    musicButton.querySelector("small")!.textContent = music.enabled ? "вкл." : "выкл.";
    const value = String(music.enabled ? music.level : 0);
    musicLevel.value = value;
    musicLevel.setAttribute("aria-valuetext", value + "%");
    musicLevel.previousElementSibling!.textContent = value + "%";
    message.hidden = !music.message;
    message.textContent = music.message;
  }
  music.onError = displayMusic;
  musicButton.onclick = event => {
    if (!event.isTrusted || blocked()) return;
    music.setVolume(music.enabled ? 0 : music.level);
    music.save();
    displayMusic();
  };
  musicLevel.oninput = event => {
    if (!event.isTrusted || blocked()) return;
    music.setVolume(musicLevel.valueAsNumber);
    displayMusic();
  };
  musicLevel.onchange = event => {
    if (event.isTrusted && !blocked()) music.save();
  };
  displayMusic();

  function update() {
    for (const channel of ["effects", "sea"] as const) {
      const toggle = channel === "effects" ? effects : ambient;
      const on = channel === "effects" ? sound.enabled : sound.ambient;
      if (toggle.getAttribute("aria-pressed") !== String(on))
        toggle.setAttribute("aria-pressed", String(on));
      const slider = sliders[channel];
      const value = String(on ? sound.levels[channel] : 0);
      if (slider.value !== value) slider.value = value;
      if (slider.getAttribute("aria-valuetext") !== value + "%") {
        slider.setAttribute("aria-valuetext", value + "%");
        slider.previousElementSibling!.textContent = value + "%";
      }
    }
  }

  function save() {
    update();
    try {
      storage?.setItem(key, Number(sound.enabled) + String(Number(sound.ambient)));
      storage?.setItem(volumeKey, JSON.stringify(sound.levels));
    } catch { /* A failed preference write must never disable game saves. */ }
  }
  function range(channel: Channel) {
    const slider = sliders[channel];
    slider.oninput = () => {
      if (blocked()) return;
      void sound.setVolume(channel, slider.valueAsNumber).then(update);
      update();
    };
    slider.onchange = () => {
      if (blocked()) return;
      save();
      if (channel === "effects") sound.play("select");
    };
  }
  range("effects");
  range("sea");
  effects.onclick = () => { if (!blocked()) void sound.toggle().then(save); };
  ambient.onclick = () => { if (!blocked()) void sound.toggleAmbient().then(save); };

  function gesture(event: Event) {
    if (!event.isTrusted || blocked()) return;
    // Restored opt-in still waits for a gesture. Never start on pointerdown
    // over a mute control or while the player is adjusting the music level.
    const target = event.target instanceof Element ? event.target : null;
    if (event.type !== "pointerdown" && !target?.closest("#music, #music-level"))
      music.unlock();
    if (target?.closest("#sound, #ambient, #mixer")) return;
    if (sound.enabled || sound.ambient) void sound.unlock().then(update);
  }
  document.addEventListener("pointerdown", gesture, { capture: true, passive: true });
  document.addEventListener("keydown", gesture, true);
  // A tap on a touchscreen can grant media permission later than pointerdown.
  document.addEventListener("click", gesture, true);
  update();
  return sound;
}
