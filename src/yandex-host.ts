import {connectYandexPreview, type PortalEvent, type PortalListeners} from "./portal-lifecycle.ts";

type SDK = PortalListeners & {environment?: {i18n?: {lang?: string}}};
type Loader = { init(): Promise<SDK> };
type HostWindow = Window & {YaGames?: Loader};
const host = window as HostWindow;
const DEADLINE_MS = 3000;
const locales = { ru: { failed: "Не удалось запустить игру." } } as const;
function locale(language: unknown): keyof typeof locales {
  return typeof language === "string" && Object.hasOwn(locales,language) ? language as keyof typeof locales : "ru";
}

async function getSdk(): Promise<SDK | undefined> {
  let timer = 0;
  const script = document.querySelector("#yandex-platform-sdk");
  let done = () => {};
  let closed = false;
  try {
    // Start measuring at module boot; both a lost script and a hanging init have one limit.
    const timeout = new Promise<undefined>(resolve => {
      timer = host.setTimeout(() => resolve(undefined),DEADLINE_MS);
    });
    const init = async () => {
      if (!host.YaGames && script) await new Promise<void>(resolve => {
        done = resolve;
        script.addEventListener("load",done,{once:true});
        script.addEventListener("error",done,{once:true});
      });
      return closed ? undefined : await host.YaGames?.init();
    };
    return await Promise.race([init(),timeout]);
  } catch { return undefined; }
  finally {
    closed = true;
    host.clearTimeout(timer);
    script?.removeEventListener("load",done);
    script?.removeEventListener("error",done);
    done();
  }
}

async function boot() {
  const sdk = await getSdk();
  // This package claims only RU. Unsupported locales fall back before mounting the board.
  let requested:unknown;
  try { requested = sdk?.environment?.i18n?.lang; } catch { /* preserve RU standalone fallback */ }
  document.documentElement.lang = locale(requested);
  const {portalPreview:preview} = await import("./ui.ts");
  const board = document.querySelector("main")!;
  const mast = document.querySelector("header")!;
  const boardStatus = document.querySelector("#result")!;
  const subscriptions = new Map<() => void, () => void>();
  let hiddenDuringPortalPause = false, portalPaused = false, receiving = true;
  let removePageListeners = () => {};
  function deactivate() {
    // on()/off() may synchronously deliver a queued callback. Drop it before unlocking.
    receiving = false;
    portalPaused = false;
    board.inert = mast.inert = false;
    removePageListeners();
  }
  function useLocalGame() {
    deactivate();
    preview.resumeSound();
    const existing = document.querySelector("#portal-status");
    if (existing) return;
    const notice = document.createElement("p");
    notice.id = "portal-status";
    notice.setAttribute("role","status");
    notice.textContent = "Подключение к Яндекс Играм недоступно. Можно играть, прогресс сохраняется при доступном хранилище браузера.";
    board.prepend(notice);
  }
  let features:SDK["features"];
  try {
    if (!sdk || typeof sdk.features?.LoadingAPI?.ready !== "function" ||
        typeof sdk.on !== "function" || typeof sdk.off !== "function") {
      useLocalGame();
      return;
    }
    features = sdk.features;
  } catch { useLocalGame(); return; }

  const connect = connectYandexPreview({
    features,
    on(event:PortalEvent,fn) {
      const handler = () => {
        if (!receiving) return;
        if (event === "game_api_pause" && !portalPaused) {
          hiddenDuringPortalPause = document.hidden;
          portalPaused=true;
          board.inert=mast.inert=true;
          preview.silence();
        } else if (event === "game_api_resume" && portalPaused) {
          portalPaused=false;
          board.inert=mast.inert=false;
          preview.resumeSound();
        }
        fn();
      };
      subscriptions.set(fn,handler);
      sdk.on(event,handler);
    },
    off(event,fn) {
      const handler=subscriptions.get(fn);
      if (handler) {
        subscriptions.delete(fn);
        sdk.off(event,handler);
      }
    },
  }, {
    isReady:()=>document.querySelector("#move-0")!==null,
    isPlaying:preview.running,
    isGameplayActive:()=>!document.hidden && !boardStatus.matches(".bad,.win"),
    pause:preview.stop,
    mayResume:()=>!document.hidden && !hiddenDuringPortalPause,
    resume:preview.resume,
  }, phase => {
    if (phase === "subscribe" || phase === "ready") useLocalGame();
  });
  if (!receiving) return; // subscribe() can fail synchronously before the observer exists
  // Results change on win, invalid preview, edit and on a fresh contract.
  const observer=new MutationObserver(connect.notifyPreview);
  observer.observe(boardStatus,{attributes:true,attributeFilter:["class"]});
  function visibility() {
    if (portalPaused && document.hidden) hiddenDuringPortalPause=true;
    connect.notifyPreview();
  }
  function onPageHide(event:PageTransitionEvent) {
    if (event.persisted) return; // bfcache retains the wiring; underlying UI stops on hide
    deactivate();
    connect.dispose();
  }
  removePageListeners = () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange",visibility);
    host.removeEventListener("pagehide",onPageHide);
  };
  document.addEventListener("visibilitychange",visibility);
  host.addEventListener("pagehide",onPageHide);
  connect.markReady();
}
void boot().catch(() => {
  const target = document.querySelector("#result");
  if (target) target.textContent = locales.ru.failed;
});
