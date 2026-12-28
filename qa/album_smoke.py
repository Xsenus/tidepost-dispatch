"""Play 24 ordinary deliveries, detours for stamps and ordinary replays in Chromium."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from audio_smoke import PROBE
from audio_cues import CLIPS
from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources


# Real DOM controls only. An ordinary delivery after each stamped run replaces
# the draft with one which cannot earn this stamp, then reload tests persistence.
EDIT = """
  const el = id => document.getElementById(id);
  function orders(plan) {
    for (const [boat, row] of Object.entries(plan)) {
      Array.from(el("boats").children).find(b => b.textContent.startsWith(boat + " ·")).click();
      row.forEach((to, tick) => {
        const move = el("move-" + tick);
        if (to === move.value) return;
        move.value = to;
        move.dispatchEvent(new Event("change", {bubbles:true}));
        if (move.value !== to) throw Error("Rejected " + boat + "/" + tick);
      });
    }
  }
"""

SAIL = """({i, row}) => {
""" + EDIT + """
  const id = "TP-" + String(row.index + 1).padStart(4, "0");
  const tile = el("stamp-box").children[i];
  const title = el("print-title").textContent;
  const rule = el("print-rule").textContent;
  const tick = Number(rule.match(/(\\d+)\\.$/)[1]);
  const check = (ok, label) => { if (!ok) throw Error(id + " " + label); };
  function score(n) {
    check(el("print-count").textContent === n + "/24", "counter");
    check(el("album-score").textContent === n + " / 24", "album score");
    check(Object.keys(localStorage).filter(k => k.startsWith("tidepost.stamp.v1.")).length === n,
          "stamp storage");
  }
  function inspect(issued) {
    check(el("album").open && tile.getAttribute("aria-pressed") === "true", "selection");
    check(tile.dataset.state === (issued ? "saved" : "missing"), "stamp state");
    check(!!el("print").querySelector(".cancellation") === issued, "cancellation");
    check(el("stamp-box").querySelectorAll(".cancellation").length === i + Number(issued), "sheet");
    check(el("print-title").textContent === title && el("print-text").textContent.trim(), "letter");
    for (const name of ["album", "album-pages", "dispatch", "dispatch-sheet", "sail", "print-rule"]) {
      const node = el(name);
      check(node.scrollWidth <= node.clientWidth + 1, "overflow " + name);
    }
  }
  function sail(plan, finish, arrival, count) {
    orders(plan);
    el("seek").value = String(finish);
    el("seek").dispatchEvent(new Event("input", {bubbles:true}));
    check(el("seek").valueAsNumber === finish && el("course-note").textContent.includes("План готов"),
          "forecast missing");
    check(el("mail-call").hasAttribute("data-arrival") === arrival, "forecast arrival");
    check(el("stamp-receipt").hidden, "premature receipt");
    score(count);
    for (let t = 1; t <= finish; t++) {
      check(!el("step").disabled, "early stop " + t);
      el("step").click();
      check(el("mail-call").hasAttribute("data-arrival") === (arrival && t >= tick),
            "arrival on turn " + t);
      if (t < finish) score(count);
    }
    check(el("result").classList.contains("win"), "failed delivery");
    check(el("progress").textContent === (i + 1) + " / 1000", "campaign score");
    check(!el("stamp-receipt").hidden && el("stamp-receipt").dataset.arrived === String(arrival),
          "receipt");
    score(count + Number(arrival));
    el("stamp-receipt").click();
    inspect(arrival || count > i);
  }
  inspect(false);
  check(el("print-status").textContent.includes(id.slice(3)), "wrong contract in letter");
  el("sail").click();
  check(el("levels").value === id && !el("mail-call").hidden, "letter launch");
  check(el("letter-rule").textContent === rule && el("letter-title").textContent.includes(title),
        "in-game banner");
  check(document.querySelectorAll("#map [data-call]").length === 1, "map marker");
  check(el("mail-call").scrollWidth <= el("mail-call").clientWidth + 1, "banner overflow");
  sail(row.other, row.otherTick, false, i);
  el("album-close").click();
  sail(row.replay, row.deliveryTick, true, i);
  el("album-close").click();
  sail(row.other, row.otherTick, false, i + 1);
  check(el("unread").hidden === (i === 23), "next letter visibility");
  if (i < 23) el("unread").click();
}"""


def keyboard(page, width):
    get = page.locator
    get("#open-album").click()
    expect(get("#stamp-box button")).to_have_count(24)
    expect(get("[data-print='0']")).to_be_focused()
    for key, index in [
        ("ArrowLeft", 23), ("ArrowRight", 0),
        ("ArrowDown", 1 if width == 320 else 6), ("ArrowUp", 0),
    ]:
        page.keyboard.press(key)
        tile = get(f"[data-print='{index}']")
        expect(tile).to_have_attribute("aria-pressed", "true")
        expect(tile).to_be_focused()
        expect(tile).to_be_in_viewport()
    page.keyboard.press("Escape")
    expect(get("#album")).to_be_hidden()
    expect(get("#open-album")).to_be_focused()


def check(page, base, plans):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base)
    sizes = [{"width": 320, "height": 568}, {"width": 1440, "height": 900}]
    for size in sizes:
        page.set_viewport_size(size)
        keyboard(page, size["width"])
    page.locator("#open-album").click()
    for i, row in enumerate(plans):
        if i % 3 == 0:
            page.set_viewport_size(sizes[(i // 3) % 2])
        page.evaluate(SAIL, {"i": i, "row": row})
        assert not errors, errors
        if i % 3 == 2:
            print(f"PASS {i + 1}/24 stamps · {page.viewport_size['width']} px", flush=True)
    page.reload()
    expect(page.locator("#progress")).to_have_text("24 / 1000")
    expect(page.locator("#print-count")).to_have_text("24/24")
    page.locator("#letter-open").click()
    expect(page.locator("#album-score")).to_have_text("24 / 24")
    expect(page.locator("#stamp-box [data-state=saved] .cancellation")).to_have_count(24)
    expect(page.locator("[data-print='23']")).to_be_focused()
    expect(page.locator("#unread")).to_be_hidden()
    assert not errors, errors
    print("PASS 72 deliveries, forecast, exact arrivals, keyboard and reload", flush=True)


def sounds(page, base, first):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(PROBE + CLIPS)
    page.goto(base)

    def ended():
        page.wait_for_function("audioProbe.clips.length && audioProbe.active === 0", timeout=10000)
        return page.evaluate("audioProbe.clips.splice(0)")

    def cue(button, duration):
        page.locator(button).click()
        clips = ended()
        assert clips == [duration], (button, clips)

    cue("#sound", 105)
    cue("#open-album", 527)
    cue("#stamp-next", 213)
    cue("#stamp-prev", 213)
    page.locator("#sail").click()
    ended()
    page.evaluate("plan => {" + EDIT + "orders(plan);}", first["replay"])
    ended()
    for _ in range(first["deliveryTick"] - 1):
        page.locator("#step").click()
        ended()
    cue("#step", 1038)
    expect(page.locator("#print-count")).to_have_text("1/24")
    assert page.evaluate("audioProbe.devices === 1 && !audioProbe.active")
    assert not errors, errors
    print("PASS native Web Audio · album 527 ms, page turn 213 ms, souvenir 1038 ms")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    rows = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "qa/commission-plans.mjs"], cwd=ROOT
    ))
    assert len(rows) == 24
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, browser, ctx):
        check(ctx.new_page(), url, rows)
        with browser.new_context(reduced_motion="reduce") as fresh:
            sounds(fresh.new_page(), url, rows[0])
