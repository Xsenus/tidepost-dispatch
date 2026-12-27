"""Run after npm run build. Verify the game's 20 event sounds in headless Chromium."""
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
    "expedition": 469, "seal": 856,
}
CLIPS = """
(() => {
  const proto = AudioBufferSourceNode.prototype;
  const start = proto.start;
  const clips = window.audioProbe.clips = [];
  proto.start = function(...args) {
    if (!this.loop) {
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
        if action.startswith("TP-"):
            open_contract(page, action)
        elif action == "run-pause":
            # Use a single task so no timer tick can intervene.
            page.locator("#run").evaluate("button => { button.click(); button.click(); }")
        else:
            page.locator(action).click()
        page.wait_for_function("audioProbe.clips.length > 0 && audioProbe.active === 0",
                               timeout=10000)
        actual = page.evaluate("audioProbe.clips.splice(0)")
        assert actual == [MILLISECONDS[name] for name in expected], (action, expected, actual)
        seen.update(expected)

    check_action("#sound", "select")
    check_action("#hint", "hint")
    check_action("#hint", "paper")
    check_action("#speed", "speed")
    check_action("#wait", "wait")
    check_action("#undo", "rewind")
    for port in ("H", "D"):
        check_action(f"#map [data-open][data-port={port}]", "plot")
    check_action("run-pause", "start", "pause")
    check_action("#step", "step")
    check_action("#step", "chapter")
    for level, sounds in (
        ("TP-0002", ("step", "tide")),
        ("TP-0003", ("step", "step", "error")),
        ("TP-0004", ("step", "collision")),
        ("TP-0013", ("step", "delivery", "delivery", "exchange", "win")),
    ):
        check_action(level, "contract")
        for name in sounds:
            check_action("#step", name)
    check_action("#open-trips", "expedition")
    assert page.locator("#trip-select").input_value() == "0"
    check_action("#stops button[data-id=TP-0786]", "contract")
    assert page.locator("#levels").input_value() == "TP-0786"
    for name in ("step", "step", "step", "step", "seal"):
        check_action("#step", name)
    assert page.locator("#trip-finish").is_visible()
    assert seen == set(MILLISECONDS) and len(set(MILLISECONDS.values())) == 20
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
        print(f"PASS Chromium {browser.version}: 20 distinct cues, no live sources at the end")
