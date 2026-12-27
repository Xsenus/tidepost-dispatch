"""Check the storm, the four watch cues and return to the campaign in Chromium."""
import argparse
import json
import os
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from audio_cues import CLIPS, MILLISECONDS
from audio_smoke import PROBE
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


CUES = {**MILLISECONDS, "watch": 647, "patrol": 291, "beacon": 809, "allClear": 1234}
REWARDS = {CUES[name] for name in ("win", "beacon", "allClear")}


def fixtures():
    # Build genuine proofs offline. Derive storage keys from the same
    # channel and level revision as the game, never from display numbers.
    node = ["node", "--experimental-strip-types"]
    rows = json.loads(subprocess.check_output(node + ["qa/storms.mjs"], cwd=ROOT))
    keys = json.loads(subprocess.check_output(node + ["--input-type=module", "-e", """
      import {storms} from './src/storm.ts';
      import {stormKey} from './src/storm-log.ts';
      console.log(JSON.stringify(storms.map(s => [stormKey(s), stormKey(s, true)])));
    """], cwd=ROOT))
    assert len(rows) == len(keys) == 32
    first = {keys[0][0]: rows[0]["plan"]}
    final = {keys[i][1]: row["plan"] for i, row in enumerate(rows[:-1])}
    final[keys[-1][0]] = rows[-1]["plan"]
    return first, final


def check(page, origin, first, final):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(PROBE + CLIPS)
    page.goto(origin)
    label = page.locator('label[for="sea-level"]')

    def store(data):
        page.evaluate("""entries => Object.entries(entries).forEach(([key, plan]) =>
            localStorage.setItem(key, JSON.stringify(plan)))""", data)
        page.reload()

    def sea(duration):
        page.wait_for_function("""d => audioProbe.state === 'running' &&
            audioProbe.active === 2 && audioProbe.waves === 2 &&
            audioProbe.layers[0] === 11.3 && audioProbe.layers[1] === d""", arg=duration)

    def played(cue):
        page.wait_for_function("""() => audioProbe.clips.length && audioProbe.active === 2 &&
            audioProbe.waves === 2""")
        clips = page.evaluate("audioProbe.clips.splice(0)")
        assert clips == [CUES[cue]], (clips, cue)

    def finish(cue, score):
        if page.locator("#storm-speed").inner_text().strip() != "2×":
            page.locator("#storm-speed").click()
            played("speed")
        page.locator("#storm-run").click()
        expect(page.locator("#storm-result.win")).to_be_visible(timeout=15000)
        expect(page.locator("#storm-score")).to_have_text(score)
        sea(15.7)
        clips = page.evaluate("audioProbe.clips.splice(0)")
        rewards = [c for c in clips if c in REWARDS]
        assert clips[0] == CUES["start"] and clips[-1] == CUES[cue] and rewards == [CUES[cue]], clips

    # Opening and changing a storm route without consent stays silent.
    page.locator("#storm-open").click()
    page.select_option("#storm-picker", "1")
    page.locator("#storm-close").click()
    assert page.evaluate("!audioProbe.devices && !audioProbe.coasts")
    store(first)
    open_contract(page, "TP-0041")
    page.locator("#ambient").click()
    sea(10.7)
    page.locator("#sound").click()
    played("select")
    page.locator("#storm-open").click()
    expect(label).to_have_text("Штормовая вахта")
    sea(15.7)
    played("watch")
    for number in ("1", "0"):
        page.select_option("#storm-picker", number)
        played("patrol")
    assert page.evaluate("audioProbe.coasts === 2 && audioProbe.loops === 3")
    page.evaluate("audioProbe.visibility(true, false)")
    assert page.evaluate("audioProbe.active === 0")
    page.evaluate("audioProbe.visibility(false, false)")
    sea(15.7)
    assert page.evaluate("audioProbe.coasts === 2 && !audioProbe.clips.length")
    finish("beacon", "1 / 32")
    page.locator("#storm-close").click()
    sea(10.7)
    expect(label).to_have_text("Северное сияние")
    assert page.evaluate("audioProbe.coasts === 2")

    # The last remaining job gets a longer all-clear in place of the
    # normal beacon. Saved sound preferences still wait for a gesture.
    store(final)
    assert page.evaluate("!audioProbe.devices")
    page.keyboard.press("Tab")
    sea(10.7)
    page.locator("#storm-open").click()
    expect(page.locator("#storm-picker")).to_have_value("31")
    sea(15.7)
    played("watch")
    finish("allClear", "32 / 32")
    finish("win", "32 / 32")  # Replays must not award the last light twice.
    page.locator("#storm-close").click()
    sea(10.7)
    page.locator("#sound").click()
    page.locator("#ambient").click()
    page.wait_for_function("!audioProbe.active && audioProbe.state === 'suspended'")
    assert page.evaluate("audioProbe.devices === 1")
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel", default=os.getenv("PLAYWRIGHT_CHANNEL"))
    args = parser.parse_args()
    assert (args.dist / "index.html").is_file(), "npm run build first"
    first, final = fixtures()
    handler = partial(Handler, directory=args.dist.resolve())
    with sandbox_resources(handler, args.channel) as (origin, browser, context):
        check(context.new_page(), origin, first, final)
        print(f"PASS Chromium {browser.version}: storm, four watch cues, pause, return and mute")
