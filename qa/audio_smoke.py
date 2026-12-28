"""After npm run build, exercise real Web Audio in isolated headless Chromium."""
import argparse
import os
import re
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


# Preserve the browser's native clock, processing and output. Only observe source
# lifetimes and simulate the host's page lifecycle, without an audio recording.
PROBE = """
(() => {
  const live = new Set(), contexts = [];
  const probe = window.audioProbe = {
    effects: 0, loops: 0, gains: [], coasts: 0,
    get active() { return live.size; },
    get devices() { return contexts.length; },
    get state() { return contexts[0]?.state; },
    get waves() { return [...live].filter(node => node.loop).length; },
    get layers() { return [...live].filter(node => node.loop).map(node => node.buffer.duration); },
    visibility(hidden, pageEvent) {
      if (pageEvent) {
        window.dispatchEvent(new PageTransitionEvent(hidden ? "pagehide" : "pageshow",
          {persisted: true}));
      } else {
        Object.defineProperty(document, "hidden", {configurable: true, value: hidden});
        document.dispatchEvent(new Event("visibilitychange"));
      }
    }
  };
  window.AudioContext = class extends AudioContext {
    constructor(...args) { super(...args); contexts.push(this); }
    createBuffer(channels, length, rate) {
      if (channels === 2 && (rate === 12000 || rate === 8000)) probe.coasts++;
      return super.createBuffer(channels, length, rate);
    }
    createGain() {
      const bus = super.createGain();
      probe.gains.push(bus.gain);
      return bus;
    }
  };
  const proto = AudioBufferSourceNode.prototype;
  const {start, stop} = proto;
  proto.start = function(...args) {
    start.apply(this, args);
    live.add(this);
    probe[this.loop ? "loops" : "effects"]++;
    this.addEventListener("ended", () => live.delete(this), {once: true});
  };
  proto.stop = function(...args) {
    stop.apply(this, args);
    if (!args[0] || args[0] <= this.context.currentTime) live.delete(this);
  };
})();
"""


def check(page, base):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(PROBE)
    page.goto(base)
    sound, ambient = page.locator("#sound"), page.locator("#ambient")
    step, run = page.locator("#step"), page.locator("#run")

    def settings(effects, sea):
        expect(sound).to_have_attribute("aria-pressed", str(effects).lower())
        expect(ambient).to_have_attribute("aria-pressed", str(sea).lower())

    def waves_only():
        page.wait_for_function(
            "audioProbe.state === 'running' && audioProbe.active === 2 && audioProbe.waves === 2"
        )

    settings(False, False)
    page.select_option("#move-0", "H")
    page.select_option("#move-1", "D")
    step.click()
    page.locator("#rewind").click()
    assert page.evaluate("audioProbe.devices === 0")

    sound.click()
    settings(True, False)
    assert page.evaluate("audioProbe.effects > 0 && audioProbe.loops === 0")
    ambient.click()
    settings(True, True)
    waves_only()

    # Native sliders work with the keyboard, including the end stops. A drag
    # should change existing gains without allocating new sources.
    mixer = page.locator("#mix-toggle")
    mixer.click()
    fx, sea = page.locator("#effects-level"), page.locator("#sea-level")
    expect(fx).to_be_focused()
    fx.press("PageDown")
    sea.press("PageDown")
    expect(fx).to_have_value("78")
    expect(sea).to_have_value("65")
    page.wait_for_function("""() => {
      const [a,b] = audioProbe.gains;
      return Math.abs(a.value - .78 ** 1.5) < .001 && Math.abs(b.value - .65 ** 1.5) < .001;
    }""")
    assert page.evaluate("audioProbe.loops === 2 && audioProbe.gains.length === 5")
    sea.press("Home")
    settings(True, False)
    assert page.evaluate("audioProbe.waves === 0")
    fx.press("Home")
    settings(False, False)
    page.wait_for_function("audioProbe.state === 'suspended' && audioProbe.active === 0")
    fx.press("Escape")
    expect(page.locator("#mixer")).to_be_hidden()
    expect(mixer).to_be_focused()
    sound.click()
    ambient.click()
    settings(True, True)
    waves_only()

    # Saved preferences must not bypass the first gesture on the new page.
    page.reload()
    settings(True, True)
    assert page.evaluate("audioProbe.devices === 0")
    expect(fx).to_have_value("78")
    expect(sea).to_have_value("65")
    page.keyboard.press("Tab")
    waves_only()
    before = page.evaluate("audioProbe.effects")
    step.click()
    assert page.evaluate("audioProbe.effects") > before
    before = page.evaluate("audioProbe.effects")
    run.click()
    expect(page.locator("#result")).to_have_class(re.compile(r"\bwin\b"))
    assert page.evaluate("audioProbe.effects") >= before + 2  # departure and stamp

    # Send duplicate hide/restore notifications. Neither may restart prior cues.
    effects = page.evaluate("audioProbe.effects")
    for i in range(30):
        for hidden in (True, False):
            page.evaluate("""([hidden, pageEvent]) => {
              audioProbe.visibility(hidden, pageEvent);
              audioProbe.visibility(hidden, pageEvent);
            }""", [hidden, i % 2 == 0])
            if hidden:
                assert page.evaluate("audioProbe.active === 0")
                page.wait_for_function("audioProbe.state === 'suspended'")
            else:
                waves_only()
    assert page.evaluate("audioProbe.devices === 1 && audioProbe.loops === 62 && audioProbe.gains.length === 5")
    assert page.evaluate("audioProbe.effects") == effects

    sound.click()
    settings(False, True)
    page.locator("#rewind").click()
    step.click()
    waves_only()
    assert page.evaluate("audioProbe.effects") == effects
    ambient.click()
    settings(False, False)
    page.wait_for_function("audioProbe.state === 'suspended' && audioProbe.active === 0")
    run.click()
    expect(page.locator("#result")).to_have_class(re.compile(r"\bwin\b"))
    assert page.evaluate("audioProbe.effects") == effects
    assert page.evaluate("audioProbe.loops === 62 && audioProbe.active === 0")
    page.reload()
    settings(False, False)
    step.click()
    assert page.evaluate("audioProbe.devices === 0")
    # Check each chapter group and confirm that the old loop is gone
    # after a real crossfade. Only the weather layer may be replaced.
    ambient.click()
    waves_only()
    assert page.evaluate("audioProbe.layers") == [11.3, 11.9]
    for contract, duration, label in (
        ("TP-0009", 8.3, "Ветер во фьордах"), ("TP-0017", 7.9, "Дождь у причала"),
        ("TP-0025", 9.1, "Ночной прибой"), ("TP-0033", 8.7, "Коралловая лагуна"),
        ("TP-0041", 10.7, "Северное сияние"), ("TP-0049", 8.9, "Вулканический берег"),
        ("TP-0057", 9.7, "Светящийся риф"), ("TP-0065", 11.9, "Бухта и чайки"),
        ("TP-0057", 9.7, "Светящийся риф"),
    ):
        open_contract(page, contract)
        expect(page.locator('label[for="sea-level"]')).to_have_text(label)
        page.wait_for_function(
            "duration => audioProbe.waves === 2 && audioProbe.layers[1] === duration",
            arg=duration, timeout=5000,
        )
        assert page.evaluate("audioProbe.layers[0] === 11.3")
    # A full circuit rebuilt the oldest coast, then a step back reused the reef.
    assert page.evaluate("audioProbe.loops === 11 && audioProbe.gains.length === 5 && audioProbe.coasts === 9")
    open_contract(page, "TP-0009")
    ambient.click()
    page.wait_for_function("audioProbe.active === 0 && audioProbe.state === 'suspended'")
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
        print(f"PASS Chromium {browser.version}: Web Audio, 30 pauses, eight coastlines, saved preferences, silent play")
