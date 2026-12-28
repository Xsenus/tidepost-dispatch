"""Check the phone layout for all extra voyages, plus touch editing across rotations."""
import argparse
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import Handler, ROOT
from phone_smoke import rotate
from yandex_preview_smoke import sandbox_resources


CHECK = """() => {
  const q = s => document.querySelector("#storm-room " + s);
  const picker = q("#storm-picker");
  let edge = 0;
  for (const option of picker.options) {
    picker.value = option.value;
    picker.dispatchEvent(new Event("change"));
    const check = (ok, detail) => {
      if (!ok) throw Error([innerWidth, innerHeight, option.text, detail].join(" / "));
    };
    for (const box of [q("#storm-body"), q(".storm-sea"), q(".watch-actions"), q("#storm-lights")])
      check(box.scrollWidth <= box.clientWidth + 1, box.id || box.className);
    const track = q(".signal-track").getBoundingClientRect();
    let prev = track.left;
    for (const tick of q("#beacon-band").children) {
      const mark = tick.getBoundingClientRect();
      check(mark.left >= prev - .5 && mark.right <= track.right + .5, "overlapping timeline");
      prev = mark.right;
    }
    for (const button of q("#storm-body").querySelectorAll(
         ".watch-head button, #storm-lights button, #storm-fleet button, .storm-controls button, #storm-guide button")) {
      const r = button.getBoundingClientRect();
      if (r.width === 0) continue;
      check(r.width >= 44 && r.height >= 44 && button.scrollWidth <= button.clientWidth + 1,
            "small or clipped " + (button.id || button.textContent));
    }
    for (const sel of ["#storm-map svg", "#storm-seek", "#storm-fleet", ".storm-controls",
                       "#storm-guide", "#storm-departures button"]) {
      const el = q(sel);
      if (!el && sel === "#storm-departures button") continue;
      const r = el.getBoundingClientRect();
      check(r.height && r.top >= 0 && r.bottom <= innerHeight + .5 && r.left >= 0 && r.right <= innerWidth,
            sel + " outside viewport " + JSON.stringify(r));
      edge = Math.max(edge, r.bottom);
    }
  }
  return [picker.length, Math.ceil(edge)];
}"""


def run(browser, url, captures):
    page = browser.new_page(viewport={"width": 320, "height": 568}, is_mobile=True,
                            has_touch=True, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(url)
    get = page.locator
    for mode, size in [("storm", 32), ("return", 32), ("beacon", 40)]:
        page.tap(f"#{mode}-open")
        for width, height in [(320, 568), (568, 320), (390, 844), (844, 390)]:
            rotate(page, width, height)
            count, bottom = page.evaluate(CHECK)
            assert count == size
            print(mode, width, count, "initial layouts, lowest action", bottom)
            if captures:
                page.screenshot(path=captures / f"{mode}-{width}.png")

        # One physical set of controls, including across the desktop breakpoint.
        rotate(page, 320, 568)
        page.tap("#storm-lights button:first-child")
        expect(get("#storm-picker")).to_be_focused()
        expect(get("#storm-wait")).to_be_in_viewport(ratio=1)
        page.tap("#storm-wait")
        expect(get("#storm-seek")).to_have_value("1")
        rotate(page, 844, 390)
        page.tap("#storm-undo")
        expect(get("#storm-seek")).to_have_value("0")
        page.tap("#storm-redo")
        expect(get("#storm-seek")).to_have_value("1")
        page.tap("#storm-tip")
        expect(get("#storm-help")).to_be_in_viewport(ratio=1)
        rotate(page, 1440, 900)
        expect(get(".storm-plan #storm-guide")).to_have_count(1)
        expect(get(".watch-route #storm-lights button")).to_have_count(8)
        expect(get("#desk-crews #storm-fleet")).to_have_count(1)
        rotate(page, 320, 568)
        page.tap("#storm-help")
        expect(get("#storm-command")).to_be_focused()
        expect(get("#storm-advice")).to_be_in_viewport(ratio=1)
        page.tap("#storm-close")
    assert not errors, errors
    page.close()
    print("PASS chart, playback, wait, history, hints and desktop restoration")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--captures", type=Path)
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, browser, _):
        run(browser, url, args.captures)
