"""Check opt-in, volume, a loop boundary and page lifecycle on a real local build."""
import argparse
import os
from functools import partial
from pathlib import Path
from urllib.parse import quote, urlsplit

from playwright.sync_api import expect

from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources

PROBE = """
(() => {
  window.tracks = [];
  window.starts = 0;
  window.Audio = new Proxy(Audio, {
    construct(ctor, args) {
      const element = new ctor(...args);
      tracks.push(element);
      const play = element.play;
      element.play = function(...args) {
        starts++;
        return play.apply(this, args);
      };
      return element;
    }
  });
})();
"""


def check(page, address, embedded):
    errors, media, outside = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def observe(request):
        if urlsplit(request.url).path.endswith(".mp3"):
            media.append(request.url)
        if urlsplit(request.url).scheme in ("http", "https") and urlsplit(request.url).netloc != urlsplit(address).netloc:
            outside.append(request.url)

    page.on("request", observe)
    page.add_init_script(PROBE)
    page.goto(address)
    button = page.locator("#music")
    level = page.locator("#music-level")
    page.locator("#mix-toggle").click()
    expect(button).to_have_attribute("aria-pressed", "false")
    button.evaluate("el => el.click()")  # a synthetic click is not consent
    assert not media and page.evaluate("tracks.length === 0")
    button.click()
    expect(button).to_have_attribute("aria-pressed", "true")
    expect(level).to_have_value("24")
    page.wait_for_function("tracks.length === 1 && tracks[0].currentTime > .05")
    assert page.evaluate("""() => {
      const track = tracks[0];
      return track.loop && track.volume < .15 && Math.abs(track.duration - 48) < .1;
    }""")
    if embedded:
        assert not media and page.evaluate("tracks[0].currentSrc.startsWith('data:audio/mpeg')")
    else:
        assert media
    level.press("ArrowUp")
    expect(level).to_have_value("25")
    assert page.evaluate("Math.abs(tracks[0].volume - .125) < .001 && starts === 1")
    # Cross the actual end of the MP3 instead of waiting 48 seconds.
    page.evaluate("tracks[0].currentTime = tracks[0].duration - .35")
    page.wait_for_function("tracks[0].currentTime < 3 && !tracks[0].paused")
    assert page.evaluate("tracks.length === 1 && starts === 1")

    page.evaluate("tracks[0].currentTime = 7")
    page.wait_for_function("!tracks[0].seeking && tracks[0].currentTime >= 7")
    for i in range(3):
        for hidden in (True, False):
            page.evaluate("""([hidden, visibility]) => {
              for (let n = 0; n < 2; n++) {
                if (visibility) {
                  Object.defineProperty(document, "hidden", {configurable: true, value: hidden});
                  document.dispatchEvent(new Event("visibilitychange"));
                } else dispatchEvent(new PageTransitionEvent(hidden ? "pagehide" : "pageshow"));
              }
            }""", [hidden, i % 2 == 1])
            assert page.evaluate("tracks[0].paused") is hidden
        assert page.evaluate("tracks.length === 1 && tracks[0].currentTime >= 7 && starts") == i + 2
    for selector in ("#sound", "#ambient"):
        expect(page.locator(selector)).to_have_attribute("aria-pressed", "false")

    media.clear()
    page.reload()
    expect(button).to_have_attribute("aria-pressed", "true")
    expect(level).to_have_value("25")
    assert not media and page.evaluate("tracks.length === 0")
    page.keyboard.press("Tab")
    page.wait_for_function("tracks.length === 1 && tracks[0].currentTime > .05")
    page.locator("#mix-toggle").click()
    level.press("Home")
    expect(button).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("tracks[0].paused")
    button.click()
    expect(level).to_have_value("25")
    assert page.evaluate("!tracks[0].paused && tracks.length === 1")
    button.click()
    page.locator("#step").click()
    assert page.evaluate("tracks[0].paused && starts === 2")
    page.reload()
    page.keyboard.press("Tab")
    expect(button).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("tracks.length === 0")
    assert not outside and not errors, (outside, errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--html", type=Path, help="Optional self-contained HTML with embedded MP3")
    parser.add_argument("--channel", default=os.getenv("PLAYWRIGHT_CHANNEL"))
    args = parser.parse_args()
    target = args.html if args.html else args.dist / "index.html"
    assert target.is_file(), "npm run build first"
    handler = partial(Handler, directory=target.resolve().parent)
    with sandbox_resources(handler, args.channel) as (origin, browser, context):
        page = context.new_page()
        check(page, origin + "/" + quote(target.name), bool(args.html))
        print(f"PASS Chromium {browser.version}: opt-in, loop, mute, restore, one music player")
