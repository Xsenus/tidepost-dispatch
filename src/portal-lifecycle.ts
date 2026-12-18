/**
 * Local contract for a future Yandex-hosted build. Not imported by standalone.
 * No SDK discovery, network calls, credentials, ads, payments or player data here.
 */
export type PortalEvent = "game_api_pause" | "game_api_resume";
export type PortalListeners = {
  on(event: PortalEvent, listener: () => void): void;
  off(event: PortalEvent, listener: () => void): void;
  features: {
    LoadingAPI: { ready(): void };
    GameplayAPI?: { start(): void; stop(): void };
  };
};
export type PreviewPort = {
  /** True only when a usable board has finished mounting. */
  isReady(): boolean;
  isPlaying(): boolean;
  isGameplayActive?(): boolean;
  /** Preserve the current turn, and release timer/audio. */
  pause(): void;
  /** False if visibility, user or another layer prevents resuming. */
  mayResume(): boolean;
  resume(): void;
};
type Phase = "subscribe" | "unsubscribe" | "ready" | "start" | "stop";

/** Intentionally scoped to actual gameplay previews for this research slice. */
export function connectYandexPreview(
  sdk: PortalListeners,
  game: PreviewPort,
  report: (phase: Phase) => void = () => {},
) {
  let closed = false, ready = false, playing = false, blocked = false, resume = false;
  const subscriptions: Array<[PortalEvent, () => void]> = [];
  const safely = (phase: Phase, effect: () => void) => {
    try { effect(); return true; }
    catch {
      try { report(phase); } catch { /* diagnostics never affect play */ }
      return false;
    }
  };
  function syncPlaying() {
    const next = ready && !closed && !blocked && (game.isGameplayActive?.() ?? game.isPlaying());
    if (next === playing) return;
    playing = next; // deduplicate even if the portal handler mutates or throws
    const api = sdk.features.GameplayAPI;
    if (api) safely(next ? "start" : "stop", () => next ? api.start() : api.stop());
  }
  function pause() {
    if (closed || blocked) return;
    blocked = true;
    resume = game.isPlaying();
    if (resume) game.pause();
    syncPlaying();
  }
  function resumeFromPortal() {
    if (closed || !blocked) return;
    blocked = false;
    const wantsResume = resume;
    resume = false;
    if (wantsResume && game.mayResume()) game.resume();
    syncPlaying();
  }
  function dispose() {
    if (closed) return;
    closed = true;
    syncPlaying();
    for (const [event,fn] of subscriptions) safely("unsubscribe", () => sdk.off(event,fn));
  }
  for (const [event,fn] of [["game_api_pause",pause],["game_api_resume",resumeFromPortal]] as const) {
    subscriptions.push([event,fn]);
    if (!safely("subscribe", () => sdk.on(event,fn))) { dispose(); break; }
  }
  return {
    /** If the portal rejected ready(), leave the UI usable; do not spam retries. */
    markReady() {
      if (closed || ready || !game.isReady()) return;
      ready = true;
      if (!safely("ready", () => sdk.features.LoadingAPI.ready())) { dispose(); return; }
      syncPlaying();
    },
    notifyPreview:syncPlaying,
    dispose,
  };
}
