"""Phone controls on the release build. Emulated touch first, then all voyage plans."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from browser_smoke import Handler, ROOT, open_contract
from yandex_preview_smoke import sandbox_resources


# No saved plans. Choose the active boat and time explicitly so the order
# below has to be possible right now, including after a mail transfer.
PLAY = """({rows, extra}) => {
  const el = id => document.getElementById(id);
  const tap = id => el(id).click();
  const pick = (id, value) => {
    if (el(id).value === value) return;
    el(id).value = value;
    if (el(id).value !== value) throw Error(id + " missing " + value);
    el(id).dispatchEvent(new Event("change"));
  };
  const strip = el(extra ? "storm-departures" : "departures");
  const map = el(extra ? "storm-map" : "map");
  let sent = 0;
  for (const {id, plan, arrival, index} of rows) {
    if (extra) pick("storm-picker", String(index));
    else {
      pick("chapters", String(1 + Math.floor(index / 8)).padStart(2,"0"));
      pick("levels", id);
      tap("phone-play");
      for (const button of [el("map-run"), ...strip.children]) {
        const r = button.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight + .5 || r.left < 0 || r.right > innerWidth + .5)
          throw Error(id + " initial control outside screen: " + button.textContent);
      }
    }
    const score = () => parseInt(el(extra ? "storm-score" : "progress").textContent);
    if (score() !== index) throw Error(id + " wrong initial score");
    for (let t=0; t<arrival; t++) {
      for (const [boat, orders] of Object.entries(plan)) {
        const dest = orders[t];
        if (!dest) continue;
        if (extra) el("storm-orders").querySelector('[data-boat="'+boat+'"][data-tick="'+t+'"]').click();
        else {
          const fleet = el("bridge-fleet");
          Array.from(fleet.children).find(b => b.querySelector("b").textContent.startsWith(boat+" ·")).click();
          el("seek").value = String(t);
          el("seek").dispatchEvent(new Event("input"));
        }
        const ports = Array.from(map.querySelectorAll("[data-port][data-open]"), p => p.dataset.port);
        const choices = Array.from(strip.children, b => b.dataset.destination);
        if (ports.sort().join() !== choices.sort().join() || !choices.includes(dest))
          throw Error([id, boat, t, dest, ports, choices].join(" "));
        const button = strip.querySelector('[data-destination="'+dest+'"]');
        if (button.clientHeight < 44 || button.clientWidth < 44 || button.scrollWidth > button.clientWidth + 1)
          throw Error(id + " small or cropped " + button.outerHTML);
        button.click();
        sent++;
      }
    }
    if (score() !== index) throw Error(id + " premature award");
    if (!extra) tap("bridge-back");
    const step = extra ? "storm-step" : "bridge-step";
    for (let n=0; n<arrival; n++) {
      tap(step);
      if (!strip.hidden) throw Error(id + " edit during playback");
    }
    if (score() !== index + 1) throw Error(id + " missing award");
    if (!extra) tap("bridge-close");
  }
  return sent;
}"""


def rotate(page, w, h):
    page.set_viewport_size({"width": w, "height": h})
    page.evaluate("() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))")
    # WebKit may still be updating the layout viewport after the resize.
    overflow = page.evaluate("""async () => {
      const items = [document.documentElement, ...document.querySelectorAll(
        'dialog[open],dialog[open] #helm,dialog[open] .departures, .deck-links')];
      const metric = e => [e.id || e.className || e.tagName, e.clientWidth, e.scrollWidth,
        Math.round(e.getBoundingClientRect().right)];
      const overflowing = e => e.scrollWidth > e.clientWidth + 1;
      for (let i = 0; i < 8 && items.some(overflowing); ++i)
        await new Promise(resolve => requestAnimationFrame(resolve));
      const issues = items.filter(overflowing);
      return issues.map(e => {
        const right = e === document.documentElement ? e.clientWidth : e.getBoundingClientRect().right;
        return [metric(e), ...Array.from(e.querySelectorAll('*')).filter(n =>
          n instanceof HTMLElement && n.clientWidth &&
          (n.getBoundingClientRect().right > right + 1 || n.scrollWidth > n.clientWidth + 1)
        ).slice(0, 24).map(metric)];
      });
    }""")
    if overflow:
        details = page.evaluate("""() => [innerWidth, innerHeight, visualViewport.width, visualViewport.scale,
          ...Array.from(document.querySelectorAll('body,.wrap,.top,.workbench,.right-deck,dialog[open]'),
            e => [e.id || e.className || e.tagName,e.clientWidth,e.scrollWidth,e.getBoundingClientRect().right])]""")
        raise AssertionError((w, h, overflow, details))


def touch(browser, url, captures, offline=None):
    page = browser.new_page(viewport={"width": 320, "height": 568}, is_mobile=True,
                            has_touch=True, device_scale_factor=2, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    engine = browser.browser_type.name
    if offline:
        # Use a stable origin for localStorage. Serve just the packaged HTML
        # from memory. No request is allowed out to a network or asset host.
        def respond(route):
            if route.request.url == url:
                route.fulfill(path=offline, content_type="text/html; charset=utf-8")
            else:
                errors.append("external resource " + route.request.url[:120])
                route.abort()
        page.route("**/*", respond)
    page.goto(url)
    get = page.locator
    tap = page.tap
    expect(get("#phone-play")).to_be_in_viewport(ratio=1)
    expect(get("#map svg")).to_be_in_viewport(ratio=.995)
    # Browsing a chapter must never launch the previously active contract.
    tap('a[href="#phone-voyages"]')
    expect(get("#phone-voyages-title")).to_be_in_viewport(ratio=1)
    tap("#open-trips")
    expect(get("#logbook #trip-select")).to_be_visible()
    tap("#close-log")
    expect(get("#phone-voyages")).to_be_visible()
    page.select_option("#chapters", "02")
    expect(get("#voyage-play")).to_be_hidden()
    page.select_option("#levels", "TP-0015")
    expect(get("#voyage-play")).to_contain_text("0015")
    tap("#voyage-play")
    expect(get("#bridge-number")).to_contain_text("0015")
    for w, h in [(320, 568), (568, 320), (960, 540), (540, 740)]:
        rotate(page, w, h)
        for key in ["#map svg", "#bridge-fleet", "#bridge-step", "#map-run", "#departures button"]:
            expect(get(key).first).to_be_in_viewport(ratio=.995)
        assert get("#bridge .course-buttons button").evaluate_all("""buttons =>
          buttons.length === 4 && buttons.every(b => {
            const r = b.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && b.scrollWidth <= b.clientWidth + 1;
          })"""), (engine, w, h)
    tap("#bridge-close")
    expect(get("#voyage-play")).to_be_focused()
    open_contract(page, "TP-0001")
    tap('#phone-voyages a[href="#title"]')
    rotate(page, 320, 568)
    tap("#phone-play")
    expect(get("#bridge #departures")).to_be_visible()
    expect(get("#map-run")).to_be_in_viewport(ratio=1)
    expect(get("#departures button").first).to_contain_text("такт 1")
    if engine == "chromium":
        # Check the transient course before the browser has synthesized a click.
        port = get('#map [data-port="H"] text').first.bounding_box()
        cdp = page.context.new_cdp_session(page)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [
            {"x": port["x"] + port["width"]/2, "y": port["y"] + port["height"]/2}]})
        expect(get('#map [data-arrival="1"]')).to_have_count(1)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchCancel", "touchPoints": []})
        expect(get("#map [data-pointed]")).to_have_count(0)
        expect(get("#move-0")).to_have_value("")
    tap('#departures [data-destination="H"]')
    expect(get("#move-0")).to_have_value("H")
    tap("#undo")
    expect(get("#move-0")).to_have_value("")
    tap("#redo")
    rotate(page, 1280, 800)
    expect(get("#bridge-play #map-run")).to_have_count(1)
    expect(get("#phone-voyages")).to_be_hidden()
    expect(get(".top #levels")).to_have_value("TP-0001")
    for w, h in [(568, 320), (667, 375), (844, 390), (915, 412),
                 (360, 640), (375, 667), (412, 915), (430, 932), (390, 844)]:
        rotate(page, w, h)
        expect(get("#map svg")).to_be_in_viewport(ratio=.995)
        expect(get("#map-run")).to_be_in_viewport(ratio=.995)
        expect(get("#move-0")).to_have_value("H")
        if captures and w in (390, 844):
            page.screenshot(path=captures / f"phone-{engine}-{w}.png")
    expect(get(".charthead #bridge-step")).to_have_count(1)
    expect(get(".course-buttons #map-run")).to_have_count(1)
    tap("#zoom")
    assert get("#map").evaluate("m => m.scrollWidth > m.clientWidth && m.scrollLeft > 0")
    tap("#zoom")
    tap('#departures [data-destination="D"]')
    expect(get("#progress")).to_have_text("0 / 1000")
    tap("#map-run")
    expect(get("#bridge-continue")).to_have_text("Следующий контракт")
    tap("#bridge-continue")
    expect(get("#bridge-number")).to_contain_text("0002")
    expect(get("#map svg")).to_be_in_viewport(ratio=1)
    tap("#bridge-close")
    expect(get("#phone-play")).to_be_focused()
    expect(get("#chart-panel .course-buttons #map-run")).to_have_count(1)
    expect(get("#phone-voyages #levels")).to_have_value("TP-0002")
    tap("#row-1 button")
    expect(get("#map svg")).to_be_in_viewport(ratio=1)
    tap("#edit-tick")
    expect(get("#move-1")).to_be_focused()
    tap("#plan-bridge")
    tap("#bridge-close")
    expect(get("#plan-bridge")).to_be_focused()
    open_contract(page, "TP-0001")
    expect(get("#move-1")).to_have_value("D")
    page.reload()
    expect(get("#progress")).to_have_text("1 / 1000")
    tap("#beacon-open")
    tap('#storm-departures [data-destination="H"]')
    tap("#storm-undo")
    expect(get('#storm-departures [data-destination="H"]')).to_be_visible()
    rotate(page, 667, 375)
    tap("#storm-zoom")
    assert get("#storm-map").evaluate("m => m.scrollWidth > m.clientWidth")
    rotate(page, 390, 844)
    tap("#storm-zoom")
    tap("#storm-close")
    rotate(page, 1280, 800)
    expect(get("#phone-play")).to_be_hidden()
    expect(get("#departures")).to_be_hidden()
    assert not errors, errors
    page.close()
    print("PASS", engine, "offline HTML" if offline else "web build and touch cancellation",
          "phone taps, zoom, rotations, timetable, history and campaign reload")


def sweep(browser, url):
    page = browser.new_page(viewport={"width": 320, "height": 568}, has_touch=True,
                            is_mobile=True, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    for mode, count in [("", 1000), ("storm", 32), ("return", 32), ("beacon", 40)]:
        if mode:
            page.tap(f"#{mode}-open")
            rows = json.loads(subprocess.check_output(
                ["node", "--experimental-strip-types", f"qa/{mode}s.mjs"], cwd=ROOT))
        else:
            data = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
            rows = [dict(id=r["id"], plan=r["replay"], arrival=r["deliveryTick"]) for r in data]
        assert len(rows) == count
        for i, row in enumerate(rows):
            row["index"] = i
        sent = 0
        for start in range(0, count, 20):
            sent += page.evaluate(PLAY, {"rows": rows[start:start+20], "extra": bool(mode)})
            assert not errors, errors
        if mode:
            page.tap("#storm-close")
        print("PASS phone departures", mode or "campaign", count, "voyages", sent, "orders")
    page.reload()
    for key, total in [("progress", 1000), ("watch-total", 32), ("return-total", 32), ("beacon-total", 40)]:
        expect(page.locator("#"+key)).to_have_text(f"{total} / {total}")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--captures", type=Path)
    parser.add_argument("--webkit-html", type=Path, help="Run the touch scenario in WebKit on the standalone file")
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    if args.webkit_html:
        with sync_playwright() as pw:
            with pw.webkit.launch() as browser:
                touch(browser, "https://tidepost.invalid/game.html", args.captures, args.webkit_html.resolve())
    else:
        with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (url, browser, _):
            touch(browser, url, args.captures)
            sweep(browser, url)
