import { Signal } from "./audio.ts";

const key = "tidepost.mix.v1";
export function mountSound(effects: HTMLElement, ambient: HTMLElement, storage?: Storage) {
  let prefs = "";
  try { prefs = storage?.getItem(key) ?? ""; } catch { /* Session only. */ }
  const sound = new Signal(prefs === "10" || prefs === "11", prefs === "01" || prefs === "11");
  const update = () => {
    effects.setAttribute("aria-pressed", String(sound.enabled));
    ambient.setAttribute("aria-pressed", String(sound.ambient));
  };
  async function toggle(waves: boolean) {
    if (document.hidden || document.body.inert || document.querySelector("main")?.inert) return;
    await (waves ? sound.toggleAmbient() : sound.toggle());
    update();
    try {
      storage?.setItem(key, Number(sound.enabled) + String(Number(sound.ambient)));
    } catch { /* A failed preference write must never disable game saves. */ }
  }
  effects.onclick = () => void toggle(false);
  ambient.onclick = () => void toggle(true);
  function gesture(event: Event) {
    if (!event.isTrusted || document.hidden || document.body.inert || document.querySelector("main")?.inert) return;
    if (event.target instanceof Element && event.target.closest("#sound, #ambient")) return;
    if (sound.enabled || sound.ambient) void sound.unlock().then(update);
  }
  document.addEventListener("pointerdown", gesture, { capture: true, passive: true });
  document.addEventListener("keydown", gesture, true);
  update();
  return sound;
}
