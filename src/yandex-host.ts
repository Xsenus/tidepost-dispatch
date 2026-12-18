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
  if (!sdk?.features?.LoadingAPI || typeof sdk.on !== "function" || typeof sdk.off !== "function") return;
  const board = document.querySelector("main")!;
  const boardStatus = document.querySelector("#result")!;
  const subscriptions = new Map<() => void, () => void>();
  let hiddenDuringPortalPause = false, portalPaused = false;
  const connect = connectYandexPreview({
    features:sdk.features,
    on(event:PortalEvent,fn) {
      const handler = () => {
        if (event === "game_api_pause" && !portalPaused) {
          hiddenDuringPortalPause = document.hidden;
          portalPaused=true;
          board.inert=true;
          preview.silence();
        } else if (event === "game_api_resume" && portalPaused) {
          portalPaused=false;
          board.inert=false;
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
  });
  // Results change on win, invalid preview, edit and on a fresh contract.
  const observer=new MutationObserver(connect.notifyPreview);
  observer.observe(boardStatus,{attributes:true,attributeFilter:["class"]});
  function visibility() {
    if (portalPaused && document.hidden) hiddenDuringPortalPause=true;
    connect.notifyPreview();
  }
  document.addEventListener("visibilitychange",visibility);
  host.addEventListener("pagehide",(event) => {
    if (event.persisted) return; // bfcache retains the wiring; underlying UI stops on hide
    observer.disconnect();
    document.removeEventListener("visibilitychange",visibility);
    connect.dispose();
  },{once:false});
  connect.markReady();
}
void boot().catch(() => {
  const target = document.querySelector("#result");
  if (target) target.textContent = locales.ru.failed;
});
