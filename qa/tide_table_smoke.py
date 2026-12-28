"""The tide board is a forecast tool. Browsing it must not edit a saved plan."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from audio_smoke import PROBE
from audio_cues import CLIPS
from browser_smoke import ROOT, Handler, open_contract
from yandex_preview_smoke import sandbox_resources


def run(page, base, width):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(base)
    open_contract(page, 'TP-0018')
    get = page.locator
    get("#passages summary").press('Enter')
    before = page.evaluate('JSON.stringify(localStorage)')
    page.select_option('#channel', '2')
    expect(get('#channel option:checked')).to_contain_text('Шлюз ↔ Рейд')
    cells = get('#windows button')
    expect(cells).to_have_count(11)
    expect(get('#window-note')).to_contain_text('Закрыто на такте 2')
    expect(get('#window-note')).to_contain_text('Ближайший выход на такте 3')
    expect(get('#windows [data-outside]')).to_have_count(2)
    expect(cells.nth(3)).to_contain_text('→6')
    cells.nth(3).press('Enter')
    expect(cells.nth(3)).to_be_focused()
    expect(cells.nth(3)).to_have_attribute('aria-pressed', 'true')
    expect(get('#seek')).to_have_value('3')
    expect(get('#window-note')).to_contain_text('прибытия на такте 6')
    expect(get('#progress')).to_have_text('0 / 1000')
    assert page.evaluate('JSON.stringify(localStorage)') == before
    get('#passages summary').click()
    open_contract(page, 'TP-0079')
    get('#passages summary').click()
    page.select_option('#channel', '3')
    expect(get('#channel option:checked')).to_contain_text('Каменный ↔ Береста')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert cells.evaluate_all('all => all.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44)')
    # A native toggle event is queued. Choose a channel in the same task
    # as reopening, before a delayed toggle could reset the current selection.
    immediate = page.evaluate('''() => {
        const panel = document.getElementById("passages");
        const channel = document.getElementById("channel");
        const choose = (id, value) => {
            const node = document.getElementById(id);
            node.value = value;
            node.dispatchEvent(new Event("change", {bubbles: true}));
        };
        panel.open = false;
        choose("chapters", "03");
        choose("levels", "TP-0018");
        panel.open = true;
        choose("channel", "2");
        return channel.selectedOptions[0]?.textContent;
    }''')
    assert immediate and 'Шлюз ↔ Рейд' in immediate, immediate
    expect(get('#window-note')).to_contain_text('Закрыто на такте 2')
    expect(get('#channel option:checked')).to_contain_text('Шлюз ↔ Рейд')
    assert not errors, errors
    print(f'PASS {width} tide closure, next window, keyboard, preview only, channel switch')


def traffic(page, base, width, captures):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(PROBE + CLIPS)
    page.goto(base)
    get = page.locator
    page.set_default_timeout(8000)
    open_contract(page, "TP-0002")
    page.select_option("#move-0", "H")
    get('#map [data-gate="1"]').tap()
    expect(get("#channel")).to_be_focused()
    expect(get("#channel")).to_have_value("1")
    expect(get("#windows [data-traffic=free]")).to_have_count(1)
    expect(get("#map [data-inspect]")).to_have_attribute("data-lane", "1")
    go = get("#passages .lane-bulletin button")
    expect(go).to_have_text("К такту 2")
    assert page.evaluate("audioProbe.devices === 0")
    get("#sound").click()
    page.wait_for_function("audioProbe.clips.length && audioProbe.active === 0")
    page.evaluate("audioProbe.clips.length = 0")
    before = page.evaluate("JSON.stringify(localStorage)")
    go.tap()
    expect(get("#seek")).to_have_value("2")
    expect(get('#map [data-gate="1"]')).to_have_attribute("data-state", "last")
    expect(get("#windows [data-traffic=free]")).to_be_focused()
    page.wait_for_function("audioProbe.clips.length && audioProbe.active === 0")
    assert page.evaluate("audioProbe.clips.splice(0)") == [201]
    page.wait_for_timeout(300)
    get("#windows button").nth(1).press("Enter")
    page.wait_for_function("audioProbe.clips.length && audioProbe.active === 0")
    assert page.evaluate("audioProbe.clips.splice(0)") == [179]
    assert page.evaluate("JSON.stringify(localStorage)") == before
    get("#sound").click()
    page.wait_for_timeout(300)
    go.press("Enter")
    assert page.evaluate("audioProbe.clips.length === 0")
    get("#bridge-toggle").click()
    expect(get("#bridge-passages #windows")).to_be_visible()
    page.select_option("#channel", "0")
    get("#windows button").first.tap()
    expect(get("#bridge .crossing-boat")).to_have_attribute("data-vessel", "A")
    expect(get("#window-note")).to_contain_text("Освободит пролив на такте 1")
    get("#bridge-close").click()
    expect(get("#move-0")).to_have_value("H")
    expect(get("#move-2")).to_have_value("")
    get("#beacon-open").click()
    page.select_option("#storm-picker", "24")
    get('#storm-map [data-port="H"] text').tap()
    get('#storm-map [data-port="K"] text').tap()
    get('#storm-map [data-gate="1"]').tap()
    expect(get("#storm-channel")).to_have_value("1")
    cells = get("#storm-windows button")
    expect(cells.nth(1)).to_have_attribute("data-traffic", "planned")
    expect(cells.nth(2)).to_have_attribute("data-traffic", "busy")
    cells.nth(2).tap()
    expect(get("#storm-command")).to_be_focused()
    get("#storm-tides summary").click()
    expect(get("#storm-window-note")).to_contain_text("Освободит пролив на такте 3")
    expect(get("#storm-tides .crossing-boat")).to_be_visible()
    expect(get("#storm-map [data-occupied]")).to_have_attribute("data-occupied", "A")
    assert get("#storm-tides").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    if captures:
        get("#storm-tides .lane-view").evaluate('el => el.scrollIntoView({block:"center"})')
        page.wait_for_timeout(450)
        page.screenshot(path=captures / f"traffic-{width}.png")
    expect(get("#storm-score")).to_have_text("0 / 40")
    assert not errors, errors
    print("PASS", width, "buoy tap, keyboard, both sounds, mute, bridge and occupied beacon lane")


def sweep(page, base):
    # Change level with the details panel closed, reopen and choose the
    # *last* channel before the browser dispatches any queued toggle event.
    levels = json.loads(subprocess.check_output([
        'node', '--experimental-strip-types', '--input-type=module', '-e',
        'import {levels} from "./src/levels.ts"; console.log(JSON.stringify(levels))',
    ], cwd=ROOT))
    page.goto(base)
    total = channels = 0
    for start in range(0, len(levels), 25):
        count, windows = page.evaluate("""batch => {
          const get = id => document.getElementById(id);
          const choose = (id, value) => {
            const el = get(id);
            el.value = value;
            el.dispatchEvent(new Event("change"));
          };
          let channels = 0, windows = 0;
          for (const level of batch) {
            const {id,lanes,ports,period,horizon} = level;
            const port = key => ports.find(p => p.id === key).name;
            get("passages").open = false;
            const chapter = String(Math.ceil(+id.slice(3)/8)).padStart(2,"0");
            if (get("chapters").value !== chapter) choose("chapters", chapter);
            if (get("levels").value !== id) choose("levels", id);
            get("passages").open = true;
            for (let k = lanes.length - 1; k >= 0; --k) {
              const {a,b,phases,length} = lanes[k];
              choose("channel", String(k));
              const choice = get("channel").selectedOptions[0];
              if (!choice?.textContent.startsWith(port(a)+" ↔ "+port(b)+" ·") ||
                  get("channel").selectedIndex !== k) throw Error(id+" channel "+k);
              const cells = get("windows").children;
              if (cells.length !== horizon) throw Error(id+" horizon");
              for (let t=0; t<horizon; ++t) {
                const eta = t+length;
                let closed = false;
                for (let j=t; j<eta; ++j) if (!phases.includes(j%period)) closed = true;
                const symbol = eta > horizon ? "—" : closed ? "×" : "→"+eta;
                if (cells[t].querySelector("small").textContent !== symbol)
                  throw Error(id+" channel "+k+" tick "+t);
                ++windows;
              }
              ++channels;
            }
          }
          return [channels, windows];
        }""", levels[start:start+25])
        channels += count
        total += windows
        if (start+25) % 200 == 0:
            print("PASS", start+25, "contracts", channels, "channels", total, "windows", flush=True)
    assert len(levels) == 1000 and channels == 7122 and total == 42177
    expect(page.locator('#progress')).to_have_text('0 / 1000')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--all', action='store_true')
    parser.add_argument('--captures', type=Path)
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (base, browser, _):
        for width in (320, 390, 1440):
            page = browser.new_page(viewport={'width': width, 'height': 740})
            run(page, base, width)
            page.close()
            with browser.new_page(viewport={'width': width, 'height': 740}, has_touch=True,
                                  reduced_motion='reduce' if width == 320 else 'no-preference') as page:
                traffic(page, base, width, args.captures)
        if args.all:
            with browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion="reduce") as page:
                sweep(page, base)
