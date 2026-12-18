import assert from "node:assert/strict";
import test from "node:test";
import {connectYandexPreview} from "../src/portal-lifecycle.ts";

function setup({throwOn, mayResume=true, optional=false}={}) {
  const events = new Map(), calls=[], reports=[];
  const state={ready:false, playing:false, mayResume};
  const sdk={
    features:{
      LoadingAPI:{ready(){calls.push("ready");if(throwOn==="ready")throw Error("remote details");}},
      ...(optional?{}:{GameplayAPI:{
        start(){calls.push("start");if(throwOn==="start")throw Error("remote details");},
        stop(){calls.push("stop");if(throwOn==="stop")throw Error("remote details");},
      }})},
    on(e,f){events.set(e,f);if(throwOn===e)throw Error("register failed");},
    off(e,f){assert.equal(events.get(e),f);events.delete(e);},
  };
  const logic=connectYandexPreview(sdk,{
    isReady:()=>state.ready, isPlaying:()=>state.playing,
    pause(){assert.equal(state.playing,true);state.playing=false;calls.push("pause");},
    resume(){assert.equal(state.playing,false);state.playing=true;calls.push("resume");},
    mayResume:()=>state.mayResume,
  },phase=>reports.push(phase));
  return {
    logic,state, fx:calls,reports, events,
    ready(){state.ready=true;logic.markReady();},
    user(set){state.playing=set;logic.notifyPreview();},
    emit(e){events.get("game_api_"+e)?.();},
  };
}
test("Ready is once, only after usable UI",()=>{
  const h=setup();h.logic.markReady();assert.deepEqual(h.fx,[]);
  h.ready();h.ready();assert.deepEqual(h.fx,["ready"]);
});
test("no telemetry before ready, then detects already-active preview",()=>{
  const h=setup();h.user(true);assert.deepEqual(h.fx,[]);
  h.ready();h.logic.notifyPreview();h.user(false);
  assert.deepEqual(h.fx,["ready","start","stop"]);
});
test("portal pause and resume deduplicate and preserve playing intent",()=>{
  const h=setup();h.ready();h.user(true);h.emit("pause");h.emit("pause");h.emit("resume");h.emit("resume");
  assert.deepEqual(h.fx,["ready","start","pause","stop","resume","start"]);
});
test("idle or locally paused preview never auto-starts on portal resume",()=>{
  const h=setup();h.ready();h.user(true);h.user(false);h.emit("pause");h.emit("resume");
  assert.deepEqual(h.fx,["ready","start","stop"]);
});
test("additional local gate, such as a hidden tab, can disallow automatic resume",()=>{
  const h=setup();h.ready();h.user(true);h.emit("pause");h.state.mayResume=false;h.emit("resume");
  assert.deepEqual(h.fx,["ready","start","pause","stop"]);
});
test("dispose is idempotent, stops telemetry and disconnects saved callbacks",()=>{
  const h=setup();h.ready();h.user(true);const late=h.events.get("game_api_resume");
  h.logic.dispose();h.logic.dispose();late();h.ready();h.logic.notifyPreview();
  assert.equal(h.events.size,0);
  assert.deepEqual(h.fx,["ready","start","stop"]);
});
test("second listener failure rolls back both registrations",()=>{
  const h=setup({throwOn:"game_api_resume"});h.ready();
  assert.deepEqual(h.fx,[]);assert.equal(h.events.size,0);assert.deepEqual(h.reports,["subscribe"]);
});
test("Ready throw leaves no listeners, no leaked details and no retry",()=>{
  const h=setup({throwOn:"ready"});h.ready();h.ready();
  assert.deepEqual(h.fx,["ready"]);assert.equal(h.events.size,0);assert.deepEqual(h.reports,["ready"]);
});
test("optional Gameplay capability does not prevent pause/resume",()=>{
  const h=setup({optional:true});h.ready();h.user(true);h.emit("pause");h.emit("resume");
  assert.deepEqual(h.fx,["ready","pause","resume"]);assert.equal(h.state.playing,true);
});
test("telemetry failures are reported once per transition and never escape",()=>{
  const h=setup({throwOn:"stop"});h.ready();h.user(true);h.emit("pause");h.emit("pause");
  assert.deepEqual(h.fx,["ready","start","pause","stop"]);assert.deepEqual(h.reports,["stop"]);
});
