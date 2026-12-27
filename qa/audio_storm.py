"""Check both special voyages, chartbook and the return to campaign audio in Chromium."""
import argparse
import json
import os
import subprocess
from functools import partial
from pathlib import Path
from typing import NamedTuple

from playwright.sync_api import expect

from audio_cues import CLIPS, MILLISECONDS
from audio_smoke import PROBE
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


CUES = {**MILLISECONDS, "watch": 647, "patrol": 291, "beacon": 809, "allClear": 1234,
        "doorstep": 582, "postbag": 272, "welcome": 823, "homecoming": 1263, "chartbook": 302}
REWARDS = {CUES[name] for name in ("win", "beacon", "allClear", "welcome", "homecoming")}


class Voyage(NamedTuple):
    entry: str
    label: str
    duration: float
    opening: str
    change: str
    first: str
    last: str


VOYAGES = [
    Voyage("#storm-open", "Штормовая вахта", 15.7, "watch", "patrol", "beacon", "allClear"),
    Voyage("#return-open", "Вечерняя гавань", 13.7, "doorstep", "postbag", "welcome", "homecoming"),
]


def fixtures():
    # Build genuine proofs offline. Derive storage keys from the same
    # channel and level revision as the game, never from display numbers.
    node = ["node", "--experimental-strip-types"]
    keys = json.loads(subprocess.check_output(node + ["--input-type=module", "-e", """
      import {storms} from './src/storm.ts';
      import {returns} from './src/return-trip.ts';
      import {stormKey, returnKey} from './src/storm-log.ts';
      console.log(JSON.stringify({
        storms: storms.map(s => [stormKey(s), stormKey(s, true)]),
        returns: returns.map(s => [returnKey(s), returnKey(s, true)])
      }));
    """], cwd=ROOT))
    first, final = {}, {}
    for name, routes in keys.items():
        rows = json.loads(subprocess.check_output(node + [f"qa/{name}.mjs"], cwd=ROOT))
        assert len(rows) == len(routes) == 32
        first[routes[0][0]] = rows[0]["plan"]
        final.update({routes[i][1]: row["plan"] for i, row in enumerate(rows[:-1])})
        final[routes[-1][0]] = rows[-1]["plan"]
    assert len(first) == 2 and len(final) == 64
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

    def enter(voyage, number):
        page.locator(voyage.entry).click()
        expect(page.locator("#storm-picker")).to_have_value(number)
        expect(label).to_have_text(voyage.label)
        sea(voyage.duration)
        played(voyage.opening)

    def leave(button):
        page.locator(button).click()
        sea(10.7)
        expect(label).to_have_text("Северное сияние")

    def finish(voyage, cue, score):
        if page.locator("#storm-speed").inner_text().strip() != "2×":
            page.locator("#storm-speed").click()
            played("speed")
        page.locator("#storm-run").click()
        expect(page.locator("#storm-result.win")).to_be_visible(timeout=15000)
        expect(page.locator("#storm-score")).to_have_text(score)
        sea(voyage.duration)
        clips = page.evaluate("audioProbe.clips.splice(0)")
        rewards = [c for c in clips if c in REWARDS]
        assert clips[0] == CUES["start"] and clips[-1] == CUES[cue] and rewards == [CUES[cue]], clips

    # Before consent both sets of routes and the chartbook stay silent.
    for voyage in VOYAGES:
        page.locator(voyage.entry).click()
        page.select_option("#storm-picker", "1")
        page.locator("#storm-close").click()
    page.locator("#chartbook-open").click()
    page.locator("#chartbook-close").click()
    assert page.evaluate("!audioProbe.devices && !audioProbe.coasts")
    store(first)
    open_contract(page, "TP-0041")
    page.locator("#ambient").click()
    sea(10.7)
    page.locator("#sound").click()
    played("select")
    page.locator("#chartbook-open").click()
    played("chartbook")
    page.locator("#chartbook-close").click()
    sea(10.7)
    assert page.evaluate("audioProbe.coasts === 1 && audioProbe.loops === 2")

    for count, voyage in enumerate(VOYAGES, start=2):
        enter(voyage, "0")
        old_loops = page.evaluate("audioProbe.loops")
        for number in ("1", "0"):
            page.select_option("#storm-picker", number)
            played(voyage.change)
        assert page.evaluate("audioProbe.loops") == old_loops
        page.evaluate("audioProbe.visibility(true, false)")
        assert page.evaluate("audioProbe.active === 0")
        page.evaluate("audioProbe.visibility(false, false)")
        sea(voyage.duration)
        assert page.evaluate("!audioProbe.clips.length")
        finish(voyage, voyage.first, "1 / 32")
        leave("#storm-close")
        assert page.evaluate("audioProbe.coasts") == count

    # Full sets get their own final cue instead of the normal award.
    # Restored sound preferences must still wait for a gesture.
    store(final)
    assert page.evaluate("!audioProbe.devices")
    page.keyboard.press("Tab")
    sea(10.7)
    for voyage in VOYAGES:
        enter(voyage, "31")
        finish(voyage, voyage.last, "32 / 32")
        finish(voyage, "win", "32 / 32")  # A replay must not repeat the reward.
        leave("#storm-next")
    assert page.evaluate("audioProbe.coasts === 3")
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
        print(f"PASS Chromium {browser.version}: two voyage scenes, nine cues, pause, return and mute")
