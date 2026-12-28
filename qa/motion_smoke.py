"""Sample animations in a real browser across all coasts and reduced motion."""
import argparse
import json
from functools import partial
from pathlib import Path

from browser_smoke import Handler, ROOT
from yandex_preview_smoke import sandbox_resources


INSPECT = """rows => {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const choose = (id, value) => {
    const field = get(id);
    field.value = value;
    if (field.value !== value) throw Error(id + ' ' + value);
    field.dispatchEvent(new Event('change', {bubbles: true}));
  };
  const css = new Set(), seen = new WeakSet();
  let samples = 0, handles = 0;
  function inspect() {
    for (const a of document.getAnimations()) {
      if (a instanceof CSSTransition || seen.has(a)) continue;
      seen.add(a);
      const target = a.effect.target;
      const {duration, iterations, endTime} = a.effect.getComputedTiming();
      const frames = a.effect.getKeyframes();
      if (!(duration > 0 && endTime < 3000 && iterations <= 2) ||
          frames.length < 2 || /NaN|Infinity/.test(JSON.stringify(frames)))
        throw Error('invalid animation on ' + (a.animationName || target.localName));
      if (a instanceof CSSAnimation) css.add(a.animationName);
      else handles++;
      a.pause();
      for (const phase of [.05, .5, .95]) {
        a.currentTime = endTime * phase;
        const style = getComputedStyle(target, a.effect.pseudoElement);
        if (/NaN|Infinity/.test(style.transform) || !Number.isFinite(+style.opacity))
          throw Error('invalid sample at ' + phase);
        samples++;
      }
      a.finish();
    }
  }
  function open(n) {
    choose('chapters', String(Math.ceil(n / 8)).padStart(2, '0'));
    choose('levels', 'TP-' + String(n).padStart(4, '0'));
    inspect();
    const port = get('map').querySelector('[data-open]');
    if (port) {
      port.dispatchEvent(new PointerEvent('pointerover', {bubbles: true, pointerType: 'mouse'}));
      inspect();
      port.dispatchEvent(new PointerEvent('pointerout', {bubbles: true, pointerType: 'mouse'}));
    }
    for (const [id, route] of Object.entries(rows[n])) {
      [...get('boats').children].find(b => b.textContent.startsWith(id + ' ·')).click();
      route.forEach((p, t) => { if (p) choose('move-' + t, p); });
    }
    for (let t = 0; t < 12 && !get('step').disabled; t++) { click('step'); inspect(); }
    if (!get('result').classList.contains('win')) throw Error('failed voyage ' + n);
  }
  // Restart the once-only light independently of the page load time.
  const signal = document.querySelector('.watch-glow');
  signal.classList.remove('watch-glow');
  getComputedStyle(signal).animationName;
  signal.classList.add('watch-glow');
  inspect();
  for (const mode of ['storm-open', 'return-open']) {
    click(mode); inspect();
    click('storm-tip'); inspect();
    choose('storm-picker', '25'); inspect();
    click('storm-step'); inspect();
    click('storm-close');
  }
  click('sounding-open'); inspect(); click('sound-close');
  click('chartbook-open'); inspect(); choose('book-chapter', '20'); inspect(); click('chartbook-close');
  for (const id of ['hint', 'mix-toggle', 'pilot-toggle', 'award-fastest', 'open-album',
                    'album-close', 'sos', 'radio-close', 'open-log', 'shift-open',
                    'radio-close', 'unison', 'close-log']) { click(id); inspect(); }
  for (const key of Object.keys(rows)) {
    open(+key);
    if (key === '9') {
      for (const id of ['bridge-toggle', 'bridge-review', 'review-prev', 'review-next',
                        'bridge-close']) { click(id); inspect(); }
    }
    if (key === '3') { click('open-trips'); inspect(); click('close-log'); }
  }
  return {css: [...css].sort(), handles, samples};
}"""


def check(dist):
    catalog = json.loads((ROOT / "qa/catalog.json").read_bytes())["levels"]
    rows = {str(n): catalog[n - 1]["replay"] for n in (3, 5, 8, 9, 17, 25, 33, 41, 49, 57, 537)}
    rows["8"] = {"A": ["C", "", "D"]}  # the lighthouse postmark
    with sandbox_resources(partial(Handler, directory=dist), None) as (url, browser, _):
        for mode in ("no-preference", "reduce"):
            page = browser.new_page(viewport={"width": 1280, "height": 860}, reduced_motion=mode)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url)
            result = page.evaluate(INSPECT, rows)
            assert not errors, errors
            print(mode, result)
            if mode == "reduce":
                assert result["samples"] == 0
            else:
                assert result["handles"] > 0
                assert set(result["css"]) == {
                    "beacon", "book-foam", "cancel-letter", "hoist", "imprint", "raise-print",
                    "sound-fill", "stamp", "tide", "trace-route", "transmit", "unfold", "wind",
                }
            page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    check(parser.parse_args().dist.resolve())
