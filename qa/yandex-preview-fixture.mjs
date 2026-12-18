// Scripts exist only for local acceptance. The standalone entry does not import this module.
import { connectYandexPreview } from "../src/portal-lifecycle.ts";

const frame = document.querySelector("iframe");
const statuses = [], errors = [];
const subscriptions = new Map();

frame.onload = () => {
  const board = frame.contentDocument;
  const control = board.querySelector("#run");
  const game = {
    isReady: () => Boolean(board.querySelector("#move-0") && control?.textContent),
    isPlaying: () => control.textContent === "Пауза",
    pause: () => control.click(),
    mayResume: () => !board.hidden,
    resume: () => control.click(),
  };
  const sdk = {
    on: (name,fn) => subscriptions.set(name,fn),
    off: (name,fn) => { if(subscriptions.get(name)===fn) subscriptions.delete(name); },
    features: {
      LoadingAPI: {ready(){statuses.push("ready");}},
      GameplayAPI: {start(){statuses.push("start");}, stop(){statuses.push("stop");}},
    },
  };
  const logic=connectYandexPreview(sdk,game,phase=>errors.push(phase));
  const changes=new MutationObserver(()=>logic.notifyPreview());
  changes.observe(control,{childList:true,subtree:true,characterData:true});
  window.tidepostPortalFixture = {
    statuses,errors,
    emit(ev) {
      // Fixture models a host-owned overlay to keep local input out during the pause.
      if (ev==="resume") frame.inert=false;
      subscriptions.get("game_api_"+ev)?.();
      if (ev==="pause") frame.inert=true;
    },
    markReady:logic.markReady,
    listeners:()=>subscriptions.size,
    dispose(){changes.disconnect();frame.inert=false;logic.dispose();},
  };
  logic.markReady();
};
frame.src="/game/";
