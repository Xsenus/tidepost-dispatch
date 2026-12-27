"""Browse every chapter in a shipping build and replay two personal routes without editing the voyage."""
import argparse
import json
import os
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import Handler, ROOT, install_game_clock, open_contract
from yandex_preview_smoke import sandbox_resources

SAVE = "tidepost.dispatch.v2"
RECORD = "TP-0145"


def storage(page):
    return page.evaluate("Object.fromEntries(Object.entries(localStorage))")


def earn_records(page):
    # Leave an unfinished route on the first island. On 145, one medal
    # requires sailing via two stops, the other waiting until turn four.
    page.select_option("#move-0", "H")
    open_contract(page, RECORD)
    for tick, port in enumerate(["H", "K", "D"]):
        page.select_option(f"#move-{tick}", port)
    for _ in range(3):
        page.locator("#step").click()
    expect(page.locator("#award-fastest[data-earned]")).to_have_count(1)
    for tick in range(3):
        page.select_option(f"#move-{tick}", "")
    page.select_option("#move-4", "D")
    for _ in range(5):
        page.locator("#step").click()
    expect(page.locator(".awards [data-earned]")).to_have_count(2)

    # Deliberately replace the winning plan with a third, unfinished draft.
    page.select_option("#move-4", "")
    page.select_option("#move-0", "H")
    page.reload()
    expect(page.locator("#levels")).to_have_value(RECORD)
    expect(page.locator(".awards [data-earned]")).to_have_count(2)
    saved = storage(page)
    plans = {k.split(".")[-1]: json.loads(v)["A"] for k, v in saved.items()
             if k.startswith("tidepost.voyage.v1." + RECORD + ".")}
    assert plans == {"fastest": ["H", "K", "D", "", ""], "fewest": ["", "", "", "", "D"]}
    entries = json.loads(saved[SAVE])["entries"]
    assert entries[RECORD]["plan"]["A"] == ["H", "", "", "", ""]
    assert entries["TP-0001"]["plan"]["A"] == ["H", ""]
    return saved


# Batch DOM actions by chapter to avoid thousands of round trips. Click
# every map marker and every list row from a different selection.
CHAPTER = """({chapter, records}) => {
  const el = name => document.getElementById('book-' + name);
  const check = (ok, what) => { if (!ok) throw Error('Chapter ' + (chapter+1) + ': ' + what); };
  if (chapter) el('next').click();
  check(el('chapter').selectedIndex === chapter, 'wrong chapter');
  check(el('prev').disabled === (chapter === 0), 'previous boundary');
  check(el('next').disabled === (chapter === 124), 'next boundary');
  check(el('finished').textContent === (chapter === 18 ? '1' : '0') + ' из 8', 'stamp counter');
  check(el('land').querySelectorAll('svg [data-stop]').length === 8, 'island artwork');
  const map = [...el('islands').children], list = [...el('index').children];
  check(map.length === 8 && list.length === 8, 'incomplete page');
  for (const group of [map, list]) {
    for (let step = 1; step <= 8; step++) {
      const i = step % 8, {id, tier} = records[i], n = Number(id.slice(3));
      group[i].click();
      const stamp = n === 145, label = stamp ? 'Доставлено' : n === 1 ? 'Черновик' : 'Без штампа';
      const title = el('title').textContent;
      check(el('status').textContent === 'Контракт ' + id.slice(3) + ' · сложность ' + tier + ' из 5', id);
      check(title.trim() && el('note').textContent.trim(), id + ' empty mission');
      check(map[i].textContent === String(n) && list[i].firstElementChild.textContent === String(n), id);
      check(map[i].getAttribute('aria-label') === n + '. ' + title + ' · ' + label, id + ' map label');
      check(list[i].lastElementChild.textContent.startsWith(title + label), id + ' row');
      for (const controls of [map, list]) {
        check(controls.every((b,j) => b.getAttribute('aria-pressed') === String(i === j)), id + ' selection');
        check(controls[i].hasAttribute('data-stamp') === stamp, id + ' stamp');
      }
      check(el('fast').hidden !== stamp && el('short').hidden !== stamp, id + ' personal records');
      check(document.getElementById('levels').value === 'TP-0145', id + ' changed campaign');
    }
  }
  const dialog = document.getElementById('chartbook');
  check(dialog.scrollWidth <= dialog.clientWidth + 1, 'horizontal overflow');
}"""


def replay(page, selector, title, ticks):
    get = page.locator
    get(selector).click()
    expect(get("#book-coast")).to_have_text(title)
    expect(get("#book-seek")).to_have_attribute("max", str(ticks))
    expect(get("#book-play")).to_be_focused()
    expect(get("#map svg")).to_have_count(0)

    def frame(n):
        expect(get("#book-time")).to_have_text(f"{n} / {ticks}")
        expect(get("#book-seek")).to_have_value(str(n))
        expect(get("#book-map svg")).to_have_attribute(
            "aria-label", f"Схема островов и лодок на такте {n}. A — письмо " +
            ("доставлено" if n == ticks else "на борту"))
        return get('#book-map [data-boat="A"] > g').first.get_attribute("transform")

    origin = frame(0)
    page.clock.run_for(550)
    # At tick 1 only the fastest record has left its berth.
    assert (frame(1) != origin) == (ticks == 3)
    get("#book-play").click()
    expect(get("#book-play")).to_have_text("Пуск")
    # Jump past two deadlines. An uncancelled replay would advance.
    page.clock.fast_forward(1200)
    frame(1)
    get("#book-seek").press("End")
    frame(ticks)
    get("#book-seek").press("Home")
    frame(0)
    get("#book-seek").press("ArrowRight")
    frame(1)
    get("#book-play").click()
    page.clock.run_for(550 * (ticks - 1))
    frame(ticks)
    expect(get("#book-play")).to_have_text("Заново")
    get("#book-play").click()
    frame(0)
    get("#book-end").click()
    page.clock.fast_forward(1100)
    expect(get("#book-replay")).to_be_hidden()
    expect(get("#book-map svg")).to_have_count(0)
    expect(get("#map svg")).to_have_count(1)
    expect(get(selector)).to_be_focused()


def check(page, base, records):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    install_game_clock(page)
    page.goto(base)
    get = page.locator
    saved = earn_records(page)
    get("#chartbook-open").click()
    expect(get("#book-count")).to_have_text("1 из 1 000 · глав пройдено 0")
    expect(get("#book-chapter option")).to_have_count(125)
    expect(get("#book-chapter")).to_have_value("18")
    expect(get("#book-index button").first).to_contain_text("2 из 2 наград")
    for selector, title, ticks in [("#book-fast", "Личное время", 3), ("#book-short", "Личный маршрут", 5)]:
        replay(page, selector, title, ticks)
        assert storage(page) == saved, selector + " wrote to storage"

    # Skip the completed record across a chapter boundary.
    get("#book-prev").click()
    get("#book-index button").last.click()
    get("#book-continue").click()
    expect(get("#book-status")).to_contain_text("Контракт 0146")
    expect(get("#book-chapter")).to_have_value("18")
    page.select_option("#book-chapter", "0")
    for chapter in range(125):
        page.evaluate(CHAPTER, {"chapter": chapter, "records": records[chapter * 8:chapter * 8 + 8]})
        if (chapter + 1) % 25 == 0:
            print(f"{page.viewport_size['width']}px: {(chapter + 1) * 8} contracts checked", flush=True)
    assert storage(page) == saved, "browsing the map changed game progress"
    get("#book-islands button").last.click()
    expect(get("#book-status")).to_contain_text("Контракт 1000")
    expect(get("#book-start")).to_have_text("Открыть рейс")
    get("#book-start").click()
    expect(get("#chartbook")).to_be_hidden()
    expect(get("#levels")).to_have_value("TP-1000")

    # Wrap to the first incomplete island and continue its original draft.
    get("#chartbook-open").click()
    get("#book-continue").click()
    expect(get("#book-status")).to_contain_text("Контракт 0001")
    expect(get("#book-start")).to_have_text("Продолжить рейс")
    get("#book-start").click()
    expect(get("#levels")).to_have_value("TP-0001")
    expect(get("#move-0")).to_have_value("H")
    get("#chartbook-open").click()
    page.select_option("#book-chapter", "18")
    get("#book-start").click()
    page.reload()
    expect(get("#levels")).to_have_value(RECORD)
    expect(get(".awards [data-earned]")).to_have_count(2)
    expect(get("#progress")).to_have_text("1 / 1000")
    for i, value in enumerate(["H", "", "", "", ""]):
        expect(get(f"#move-{i}")).to_have_value(value)
    assert storage(page) == saved, "round trip changed the drafts or medals"
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--channel", default=os.getenv("PLAYWRIGHT_CHANNEL"))
    args = parser.parse_args()
    assert (args.dist / "index.html").is_file(), "npm run build first"
    rows = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
    assert [r["id"] for r in rows] == [f"TP-{n:04}" for n in range(1, 1001)]
    records = [{"id": r["id"], "tier": r["tier"]} for r in rows]
    handler = partial(Handler, directory=args.dist.resolve())
    with sandbox_resources(handler, args.channel) as (origin, browser, _):
        for width, height in [(1440, 900), (390, 844)]:
            page = browser.new_page(viewport={"width": width, "height": height}, reduced_motion="reduce")
            check(page, origin, records)
            page.close()
            print(f"PASS Chromium {browser.version} {width}×{height}: 125 chapters, 1000 selections via "
                  "map and list, two personal replays, pause, seek, wraparound and preserved drafts", flush=True)
