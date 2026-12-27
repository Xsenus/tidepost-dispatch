"""Check voyage timing in Chromium with chart animation enabled after npm run build."""
import argparse
import json
import os
from functools import partial
from pathlib import Path

from audio_cues import drafts
from audio_smoke import PROBE
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


# Record the audio clock requested by the game. Measuring elapsed Python
# wall time would also include browser automation and machine load.
TIMING = """
(() => {
  const events = audioProbe.events = [];
  const rates = new WeakMap(), clips = new WeakMap();
  const ramp = AudioParam.prototype.linearRampToValueAtTime;
  AudioParam.prototype.linearRampToValueAtTime = function(value, end) {
    rates.set(this, end);
    return ramp.call(this, value, end);
  };
  const proto = AudioBufferSourceNode.prototype;
  const {start, stop} = proto;
  proto.start = function(...args) {
    const clip = {ms: Math.round(this.buffer.duration * 1000),
      at: args[0], rate: this.playbackRate.value, end: rates.get(this.playbackRate)};
    clips.set(this, clip);
    events.push(clip);
    return start.apply(this, args);
  };
  proto.stop = function(...args) {
    const clip = clips.get(this);
    if (clip) clip.stopped = this.context.currentTime;
    return stop.apply(this, args);
  };
})();
"""


def check(page, base):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.emulate_media(reduced_motion="no-preference")
    page.add_init_script(PROBE + TIMING)
    page.goto(base)
    entries = drafts()
    entries["entries"]["TP-0001"]["plan"]["A"] = ["H", "D"]
    catalog = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
    transfer = catalog[16]
    entries["entries"][transfer["id"]] = {
        "revision": transfer["version"], "completed": False, "plan": transfer["replay"],
    }
    record = catalog[536]
    entries["entries"][record["id"]] = {
        "revision": record["version"], "completed": False,
        "plan": {"A": ["H", "D", "", ""], "B": ["E", "", "", ""]},
    }
    page.evaluate("s => localStorage.setItem('tidepost.dispatch.v2', JSON.stringify(s))", entries)
    page.reload()

    def drain():
        page.wait_for_function("audioProbe.events.length > 0 && !audioProbe.active", timeout=8000)
        return page.evaluate("audioProbe.events.splice(0)")

    def click(button):
        page.locator(button).click()
        return drain()

    def strike(events, duration, finish, hull=207):
        wake, land = events
        assert wake["ms"] == hull and land["ms"] == finish, events
        assert 0 < wake["end"] - wake["at"] <= duration + .001, events
        # Contact is at 98% of the crossing, the wake ends at 100%.
        assert abs((wake["end"] - land["at"]) - duration * .02) < .002, events

    click("#sound")
    for duration in (.32, .16):
        stroke, = click("#step")
        assert stroke["ms"] == 235 and 0 < stroke["end"] - stroke["at"] <= duration + .001, stroke
        strike(click("#step"), duration, 988 if duration == .32 else 735)
        click("#rewind")
        click("#speed")

    # Replay the personal best from the chartbook. A recorded arrival
    # gets the pier bell, never a second live victory or chapter stamp.
    opening, = click("#chartbook-open")
    assert opening["ms"] == 302
    page.locator("#book-fast").click()
    page.wait_for_function("""() => {
        const seek = document.querySelector('#book-seek');
        return seek.value === seek.max && audioProbe.events.length >= 3;
    }""", timeout=8000)
    stroke, wake, pier = drain()
    assert stroke["ms"] == 235
    strike([wake, pier], .32, 490)
    page.locator("#chartbook-close").click()
    assert page.evaluate("!audioProbe.active")

    # Cancel the pending stamp synchronously, before the compositor can
    # finish the crossing. The rewind feedback must remain audible.
    click("#step")
    page.evaluate("""() => {
        document.querySelector("#step").click();
        document.querySelector("#rewind").click();
    }""")
    wake, stamp, rewind = drain()
    assert stamp["stopped"] < stamp["at"] and "stopped" in wake, stamp
    assert rewind["ms"] == 180 and "stopped" not in rewind

    # All three vessels sail at once. They must sound different and
    # converge at the same instant, with one gain shared by this fleet.
    open_contract(page, "TP-0011")
    drain()
    for duration in (.32, .16):
        launches = click("#step")
        assert [c["ms"] for c in launches] == [235, 221, 187], launches
        assert len({c["end"] for c in launches}) == 1
        assert all(0 < c["end"] - c["at"] <= duration + .001 for c in launches)
        assert page.evaluate("""audioProbe.gains.length === 3 &&
            Math.abs(audioProbe.gains[2].value - 1 / Math.sqrt(3)) < .001""")
        click("#rewind")
        click("#speed")

    open_contract(page, "TP-0013")
    drain()
    assert [c["ms"] for c in click("#step")] == [235, 187]
    wake, launch, bell = click("#step")
    assert launch["ms"] == 187 and launch["end"] == wake["end"]
    strike([wake, bell], .32, 490)
    strike(click("#step"), .32, 490, hull=158)
    wake, clasp = click("#step")
    assert wake["ms"] == 194 and clasp["ms"] == 360, (wake, clasp)
    assert abs(clasp["at"] + .042 / clasp["rate"] - wake["at"]) < .025, (wake, clasp)
    assert abs(wake["end"] - wake["at"] - .32 * .66) < .025, wake

    # At tick 4 the receiver leaves the dock while another boat delivers
    # to a different island. Both impacts must survive the four-voice cap.
    open_contract(page, "TP-0017")
    drain()
    for duration in (.32, .16):
        for _ in range(3):
            click("#step")
        receiver, courier, clasp, bell = click("#step")
        assert [c["ms"] for c in (receiver, courier, clasp, bell)] == [194, 158, 360, 490]
        assert receiver["end"] == courier["end"]
        assert abs(clasp["at"] + .042 / clasp["rate"] - receiver["at"]) < .025
        strike([courier, bell], duration, 490, hull=158)
        click("#rewind")
        click("#speed")

    open_contract(page, "TP-0537")
    drain()
    click("#step")
    left, right, flag = click("#step")
    assert left["end"] == right["end"] and [left["ms"], right["ms"]] == [207, 194]
    strike([left, flag], .32, 876)
    assert page.evaluate("audioProbe.devices === 1 && !audioProbe.active")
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
        print(f"PASS Chromium {browser.version}: three hulls, 320/160 ms, chartbook replay, simultaneous pickup and delivery, unison and canceled stamp")
