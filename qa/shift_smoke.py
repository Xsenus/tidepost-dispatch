"""Exercise captain's shifts in the packaged game with no preloaded saves."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import Handler, ROOT, install_game_clock
from yandex_preview_smoke import sandbox_resources


def answers():
    # Derive only the test inputs from the reference replays. The browser
    # receives neither the test catalog nor any programmatic storage writes.
    return json.loads(subprocess.check_output([
        "node", "--experimental-strip-types", "--input-type=module", "-e", """
        import { readFileSync } from "node:fs";
        import { shifts } from "./src/shift.ts";
        const rows = JSON.parse(readFileSync("qa/catalog.json")).levels;
        console.log(JSON.stringify(shifts.map(task => task.cards.map(([boat, port]) => {
          const replay = rows[task.index].replay[boat];
          const t = replay.findIndex((v,i) => v === port && !task.plan[boat][i]);
          if (t < 0) throw Error(task.title);
          return t;
        }))));
        """
    ], cwd=ROOT))


def visit(page):
    page.locator("#open-log").click()
    page.locator("#shift-open").click()
    expect(page.locator("#shift-title")).to_be_visible()


def fit(page):
    assert page.evaluate("""() => ['radio-room','radio-inside','shift-cards','radio-orders'].every(id => {
      const e = document.getElementById(id); return e.scrollWidth <= e.clientWidth + 1;
    })""")


def check(dist, captures):
    rows = answers()
    with sandbox_resources(partial(Handler, directory=dist), None) as (url, browser, _):
        for width, height in [(320, 568), (1440, 900)]:
            page = browser.new_page(viewport={"width": width, "height": height},
                                    has_touch=width == 320,
                                    reduced_motion="reduce" if width == 320 else "no-preference")
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            install_game_clock(page)
            page.goto(url)
            page.select_option("#move-0", "H")
            visit(page)
            choices = page.locator("#shift-cards select")
            run = page.locator("#radio-run")
            total = page.locator("#rescued")
            expect(total).to_have_text("0 / 16")
            expect(run).to_be_disabled()
            choices.nth(0).select_option("2")
            choices.nth(1).select_option("4")
            choices.nth(0).select_option("4")
            expect(choices.nth(1)).to_have_value("2")
            page.locator("#shift-undo").click()
            expect(choices.nth(1)).to_have_value("4")
            run.click()
            page.clock.run_for(4000)
            expect(page.locator("#radio-feedback")).to_have_class("bad")
            expect(total).to_have_text("0 / 16")
            page.locator("#radio-reset").click()
            expect(run).to_be_disabled()
            for i, times in enumerate(rows):
                expect(page.locator("#radio-list")).to_have_value(str(i))
                expect(choices).to_have_count(len(times))
                expect(run).to_be_disabled()
                fit(page)
                if captures and i == 0:
                    page.clock.run_for(500)
                    page.screenshot(path=captures / f"watch-{width}.png")
                for j, t in enumerate(times):
                    choices.nth(j).select_option(str(t))
                expect(page.locator("#radio-orders [data-slip]")).to_have_count(len(times))
                expect(total).to_have_text(f"{i} / 16")
                page.locator("#radio-tip").click()
                run.click()
                if i == 0:
                    page.clock.run_for(450)
                    run.click()
                    page.clock.run_for(3000)
                    expect(total).to_have_text("0 / 16")
                    run.click()
                page.clock.run_for(5000)
                expect(page.locator("#radio-feedback")).to_have_class("win")
                expect(total).to_have_text(f"{i+1} / 16")
                if captures and width == 1440 and i == 7:
                    page.screenshot(path=captures / "watch-seal.png")
                page.locator("#radio-next").click()
            expect(page.locator("#radio-room")).not_to_be_visible()
            page.locator("#close-log").click()
            expect(page.locator("#move-0")).to_have_value("H")
            expect(page.locator("#progress")).to_have_text("0 / 1000")
            page.locator("#sos").click()
            expect(total).to_have_text("0 / 24")
            expect(page.locator("#radio-command")).to_be_visible()
            page.locator("#radio-close").click()
            page.reload()
            visit(page)
            expect(total).to_have_text("16 / 16")
            assert not errors, errors
            print("PASS", width, "16 logs, 56 cards, swap, undo, pause, failure, SOS, drafts and reload")
            page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--captures", type=Path)
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    check(args.dist.resolve(), args.captures)
