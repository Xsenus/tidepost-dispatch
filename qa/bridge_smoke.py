"""Use real touch and keyboard input. Pair with chart_replays.py --bridge."""
import argparse
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


def check(dist, channel):
    with sandbox_resources(partial(Handler, directory=dist), channel) as (url, browser, _):
        context = browser.new_context(viewport={"width": 320, "height": 568},
                                reduced_motion="reduce", has_touch=True)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        get = lambda selector: page.locator("#" + selector)
        tap = lambda selector: get(selector).tap()
        sail = lambda target: tap(f'map [data-open][data-port="{target}"] text')
        snapshot = lambda: page.evaluate("JSON.stringify(localStorage)")
        expect(get("review")).to_be_hidden()
        tap("bridge-toggle")
        expect(get("bridge")).to_be_visible()
        tap("mix-toggle")
        expect(get("mixer")).to_be_in_viewport(ratio=1)
        page.keyboard.press("Escape")
        expect(get("mixer")).to_be_hidden()
        expect(get("bridge")).to_be_visible()
        tap("pilot-toggle")
        page.keyboard.press("Escape")
        expect(get("pilot-panel")).to_be_hidden()
        expect(get("bridge")).to_be_visible()
        tap("bridge-step")
        tap("bridge-step")
        expect(get("bridge-review")).to_be_in_viewport(ratio=1)
        original = snapshot()
        tap("bridge-review")
        expect(get("review-title")).to_contain_text("Срок")
        expect(get("review-seek")).to_be_focused()
        page.keyboard.press("Home")
        expect(get("clock")).to_contain_text("Такт 0")
        tap("review-next")
        expect(get("clock")).to_contain_text("Такт 1")
        assert not get("map [data-open]").count()
        tap("review-clue summary")
        assert snapshot() == original
        tap("review-edit")
        expect(get("bridge")).to_be_hidden()
        expect(get("move-0")).to_be_focused()
        assert snapshot() == original

        tap("bridge-toggle")
        tap("wait")
        tap("undo")
        tap("redo")
        expect(get("clock")).to_contain_text("Такт 1")
        tap("undo")
        sail("H")
        expect(get("redo")).to_be_disabled()
        sail("D")
        tap("undo")
        expect(get("move-1")).to_have_value("")
        tap("redo")
        expect(get("clock")).to_contain_text("Такт 2")
        expect(get("progress")).to_have_text("0 / 1000")
        tap("bridge-speed")
        expect(get("bridge-speed")).to_have_text("2×")
        tap("map-run")
        expect(get("bridge-continue")).to_have_text("Следующий контракт")
        original = snapshot()
        tap("bridge-review")
        tap("review-prev")
        expect(get("review-events [data-event=depart]")).to_have_count(1)
        assert page.evaluate("document.getAnimations().length") == 0
        page.keyboard.press("Escape")
        expect(get("bridge-review")).to_be_focused()
        expect(get("clock")).to_contain_text("Такт 2")
        assert snapshot() == original
        tap("bridge-continue")
        expect(get("bridge-number")).to_contain_text("0002")
        expect(get("undo")).to_be_disabled()
        expect(get("redo")).to_be_disabled()
        page.keyboard.press("Escape")
        expect(get("bridge-toggle")).to_be_focused()
        expect(get("chart-panel #map")).to_have_count(1)
        expect(get("bridge #map")).to_have_count(0)
        page.reload()
        expect(get("progress")).to_have_text("1 / 1000")

        open_contract(page, "TP-0003")
        tap("bridge-toggle")
        sail("S")
        tap("undo")
        tap("redo")
        expect(get("clock")).to_contain_text("Такт 2")
        tap("bridge-plan")
        expect(get("planner")).to_be_focused()
        open_contract(page, "TP-0011")
        tap("bridge-toggle")
        for width, height in [(320, 568), (390, 844), (568, 320), (844, 390), (768, 1024), (1440, 900)]:
            page.set_viewport_size(dict(width=width, height=height))
            for key in ["map svg", "map-run", "bridge-close", "bridge-fleet", "bridge-step"]:
                expect(get(key)).to_be_in_viewport(ratio=.995)
            assert page.evaluate("""() => {
              const el = id => document.getElementById(id);
              const z = el("zoom").getBoundingClientRect();
              return (!z.width || z.top >= el("map").getBoundingClientRect().bottom) &&
                ["bridge", "helm", "bridge-chart"].every(id => el(id).scrollWidth <= el(id).clientWidth);
            }"""), width
        tap("bridge-fleet button:nth-child(2)")
        sail("H")
        tap("bridge-fleet button:nth-child(1)")
        sail("H")
        tap("undo")
        tap("undo")
        tap("redo")
        expect(get("bridge-fleet button:nth-child(2)")).to_have_attribute("aria-pressed", "true")
        tap("redo")
        expect(get("bridge-fleet button:nth-child(1)")).to_have_attribute("aria-pressed", "true")
        tap("bridge-close")
        expect(get("move-0")).to_have_value("H")

        # A changed order in a second tab must take precedence over stale redo.
        tap("undo")
        other = page.context.new_page()
        other.goto(url)
        other.select_option("#move-0", "A")
        tap("redo")
        expect(get("move-0")).to_have_value("A")
        expect(get("redo")).to_be_disabled()
        expect(get("undo")).to_be_disabled()
        expect(get("save-state")).to_contain_text("в другой вкладке")
        other.close()
        context.close()
        assert not errors, errors
        print("PASS bridge, touch, keyboard, navigation, read-only review, timeline, history and stale tab")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel")
    args = parser.parse_args()
    check(args.dist.resolve(), args.channel)
