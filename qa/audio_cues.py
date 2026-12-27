"""Check 33 voyage, bridge, navigator and SOS cues after build. Album cues use album_smoke.py."""
import argparse
import json
import os
from functools import partial
from pathlib import Path

from audio_smoke import PROBE
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


# The durations of the authored PCM buffers are distinct. Use those rather
# than wall time, which varies with the pitch variation and the test machine.
MILLISECONDS = {
    "select": 105, "paper": 185, "start": 385, "step": 235, "exchange": 360,
    "delivery": 490, "win": 735, "error": 205, "rewind": 180,
    "wait": 148, "plot": 164, "hint": 298, "pause": 132, "speed": 168,
    "contract": 310, "collision": 312, "tide": 400, "chapter": 988,
    "expedition": 469, "seal": 856, "radio": 620, "rescue": 940, "erase": 157,
    "navigator": 427, "window": 278, "wake": 207, "hold": 127,
    "bridge": 319, "review": 254, "scrub": 78, "redo": 136, "strokeB": 221, "strokeC": 187,
}
CLIPS = """
(() => {
  const proto = AudioBufferSourceNode.prototype;
  const {start, connect} = proto;
  const routes = new WeakMap();
  proto.connect = function(node, ...args) {
    if (node instanceof StereoPannerNode) routes.set(this, node.pan);
    return connect.call(this, node, ...args);
  };
  const clips = window.audioProbe.clips = [];
  proto.start = function(...args) {
    if (!this.loop) {
      window.audioProbe.pan = routes.get(this);
      const samples = this.buffer.getChannelData(0);
      if (!samples.some(s => Math.abs(s) > .01)) throw Error("Silent cue");
      clips.push(Math.round(1000 * this.buffer.duration));
    }
    start.apply(this, args);
  };
})();
"""


def drafts():
    # Leave just one stamp to earn in the first chapter. Three edited
    # replays trigger a closed lane, a missed deadline and a collision.
    records = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
    entries = {
        r["id"]: {"revision": r["version"], "plan": r["replay"], "completed": 1 <= i < 8}
        for i, r in enumerate(records[:13])
    }
    entries["TP-0001"]["plan"]["A"] = ["", ""]
    entries["TP-0002"]["plan"]["A"] = ["H", "D", ""]
    entries["TP-0003"]["plan"]["A"] = ["", "", ""]
    entries["TP-0004"]["plan"]["B"] = ["H", "C", "", ""]
    # TP-0003 already has its stamp. Leave just the final stop of the
    # first expedition unfinished and ready to replay.
    for number in (697, 529, 770, 786):
        r = records[number - 1]
        entries[r["id"]] = {"revision": r["version"], "plan": r["replay"], "completed": number != 786}
    return {"version": 2, "entries": entries, "selected": "TP-0001"}


def check(page, base):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(PROBE + CLIPS)
    page.goto(base)
    page.evaluate("s => localStorage.setItem('tidepost.dispatch.v2', JSON.stringify(s))", drafts())
    page.reload()
    seen = set()

    def check_action(action, *expected):
        if isinstance(action, tuple):
            page.locator(action[0]).select_option(action[1])
        elif action.startswith("TP-"):
            open_contract(page, action)
        elif action == "run-pause":
            # Use a single task so no timer tick can intervene.
            page.locator("#run").evaluate("button => { button.click(); button.click(); }")
        else:
            page.locator(action).click()
        page.wait_for_function("n => audioProbe.clips.length >= n && audioProbe.active === 0",
                               arg=len(expected), timeout=10000)
        actual = page.evaluate("audioProbe.clips.splice(0)")
        assert actual == [MILLISECONDS[name] for name in expected], (action, expected, actual)
        seen.update(expected)

    check_action("#sound", "select")
    check_action("#bridge-toggle", "bridge")
    page.locator("#bridge-close").click()
    check_action("#hint", "hint")
    check_action("#hint", "paper")
    check_action("#speed", "speed")
    check_action("#wait", "wait")
    check_action("#undo", "rewind")
    for port in ("H", "D"):
        check_action(f"#map [data-open][data-port={port}]", "plot")
    check_action(("#move-1", ""), "erase")
    check_action("#undo", "rewind")
    check_action("#redo", "redo")
    check_action("#undo", "rewind")
    check_action("run-pause", "start", "pause")
    check_action("#step", "step")
    # The first crossing ends in the middle of the chart. The second
    # reaches the lighthouse on the right.
    assert page.evaluate("Math.abs(audioProbe.pan.value) < .1")
    check_action("#step", "chapter")
    assert page.evaluate("audioProbe.pan.value > .25")
    check_action("#review", "review")
    direction = "#review-prev" if page.locator("#review-prev").is_enabled() else "#review-next"
    check_action(direction, "scrub")
    page.locator("#bridge-close").click()
    for level, sounds in (
        ("TP-0002", ("step", "tide")),
        ("TP-0003", ("hold", "hold", "error")),
        ("TP-0004", (("step", "strokeB"), "collision")),
        ("TP-0013", (("step", "strokeC"), "delivery", "delivery", "exchange", "win")),
    ):
        check_action(level, "contract")
        if level == "TP-0003":
            check_action("#pilot-toggle", "navigator")
            check_action('#pilot-routes [data-depart="1"][data-port="H"]', "window")
            page.locator("#pilot-toggle").click()
        for cue in sounds:
            check_action("#step", *(cue if isinstance(cue, tuple) else (cue,)))
    check_action("#open-trips", "expedition")
    assert page.locator("#trip-select").input_value() == "0"
    check_action("#stops button[data-id=TP-0786]", "contract")
    assert page.locator("#levels").input_value() == "TP-0786"
    for name in ("hold", "hold", "step", "hold", "seal"):
        check_action("#step", name)
    assert page.locator("#trip-finish").is_visible()
    check_action("#sos", "radio")
    # SOS 1 contains a repeated order on tick 1 of the trip to Yar.
    page.locator('#radio-orders [data-boat="A"][data-tick="1"]').click()
    check_action(("#radio-command", ""), "erase")
    check_action("#radio-run", "start", "step", "wake", "rescue")
    assert page.locator("#radio-next").is_visible()
    assert seen == set(MILLISECONDS) and len(set(MILLISECONDS.values())) == 33
    assert page.evaluate("audioProbe.devices === 1 && !audioProbe.loops && !audioProbe.active")
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel", default=os.getenv("PLAYWRIGHT_CHANNEL"))
    args = parser.parse_args()
    assert (args.dist / "index.html").is_file(), "npm run build first"
    handler = partial(Handler, directory=args.dist.resolve())
    with sandbox_resources(handler, args.channel) as (origin, browser, context):
        check(context.new_page(), origin)
        print(f"PASS Chromium {browser.version}: 33 distinct cues, no live sources at the end")
