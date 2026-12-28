"""Check the pilot's four sounds, quiet previews and pause handling in real Web Audio."""
import argparse
import os
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from audio_cues import CLIPS
from audio_smoke import PROBE
from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources


# Use the native audio clock to check rapid alternation, independent of how
# fast this machine lays out the map and how long an automation call takes.
PREVIEWS = """
(() => {
  const proto = AudioBufferSourceNode.prototype, start = proto.start;
  const times = audioProbe.previews = [];
  proto.start = function(...args) {
    if (!this.loop && [141, 173].includes(Math.round(this.buffer.duration * 1000))) {
      times.push(this.context.currentTime);
      audioProbe.clock = this.context;
    }
    return start.apply(this, args);
  };
})();
"""


def check(page, base):
    get = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(PROBE + CLIPS + PREVIEWS)
    page.goto(base)
    safe = get('#sound-options button[data-port="H"][data-safe=true]')
    risk = get('#sound-options button[data-port=""][data-safe=false]')

    def waves():
        page.wait_for_function("""audioProbe.waves === 2 && audioProbe.active === 2 &&
            audioProbe.state === 'running'""")

    def heard(ms):
        page.wait_for_function("audioProbe.clips.length > 0")
        waves()
        clips = page.evaluate("audioProbe.clips.splice(0)")
        assert clips == [ms], clips

    def ready():
        page.wait_for_function("""audioProbe.clock.currentTime - audioProbe.previews.at(-1) > .2""")

    # Text and the disabled state must work even on a silent first visit.
    get("#sounding-open").click()
    risk.press("Enter")
    expect(get("#sound-apply")).to_be_disabled()
    expect(get("#sound-summary")).not_to_be_empty()
    safe.press("Enter")
    expect(get("#sound-apply")).to_be_enabled()
    get("#sound-close").click()
    assert page.evaluate("!audioProbe.devices && !audioProbe.effects")

    get("#ambient").click()
    waves()
    get("#sound").click()
    heard(105)
    get("#sounding-open").click()
    heard(347)
    risk.press("Enter")
    heard(173)
    assert page.evaluate("audioProbe.pan.value < -.3")
    ready()
    safe.press("Enter")
    heard(141)
    assert page.evaluate("Math.abs(audioProbe.pan.value) < .03")
    ready()
    # Simulate rapid switching between outcomes. Only explicitly clicked
    # options should be audible. Confirming gets its own distinct sound.
    page.evaluate("""() => {
        const pick = id => document.querySelector('#sound-options [data-port="' + id + '"]').click();
        for (let i = 0; i < 11; i++) pick(i % 2 ? '' : 'H');
    }""")
    waves()
    previews = page.evaluate("audioProbe.previews")
    assert 3 <= len(previews) < 13, previews
    assert all(b - a >= .18 for a, b in zip(previews, previews[1:])), previews
    assert all(c in (141, 173) for c in page.evaluate("audioProbe.clips.splice(0)"))
    get("#sound-apply").click()
    heard(288)
    expect(get("#move-0")).to_have_value("H")
    ready()
    get('#sound-options button[data-port="D"]').click()
    heard(141)
    assert page.evaluate("audioProbe.pan.value > .3")
    page.evaluate("audioProbe.visibility(true, false)")
    assert page.evaluate("!audioProbe.active")
    page.evaluate("audioProbe.visibility(false, false)")
    waves()
    assert page.evaluate("!audioProbe.clips.length && audioProbe.loops === 4")
    if get("#soundings").is_visible():
        get("#sound-close").click()

    for entry, opening in [("#storm-open", 647), ("#return-open", 582)]:
        get(entry).click()
        heard(opening)
        get("#storm-sounding").click()
        heard(347)
        get("#sound-close").click()
        get("#storm-close").click()
        waves()
    get("#sound").click()
    get("#ambient").click()
    page.wait_for_function("!audioProbe.active && audioProbe.state === 'suspended'")
    get("#sounding-open").click()
    get("#sound-close").click()
    assert page.evaluate("audioProbe.devices === 1 && !audioProbe.active && !audioProbe.clips.length")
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
        print(f"PASS Chromium {browser.version}: pilot cues, three modes, pan, preview throttle, pause and mute")
