"""The tide board is a forecast tool. Browsing it must not edit a saved plan."""
import argparse
from functools import partial
from pathlib import Path

from playwright.sync_api import expect
from browser_smoke import ROOT, Handler, open_contract
from yandex_preview_smoke import sandbox_resources


def run(page, base, width):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(base)
    open_contract(page, 'TP-0018')
    get = page.locator
    get("summary").press('Enter')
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
    get('summary').click()
    open_contract(page, 'TP-0079')
    get('summary').click()
    page.select_option('#channel', '3')
    expect(get('#channel option:checked')).to_contain_text('Каменный ↔ Береста')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert cells.evaluate_all('all => all.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44)')
    assert not errors, errors
    print(f'PASS {width} tide closure, next window, keyboard, preview only, channel switch')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    args = parser.parse_args()
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (base, browser, _):
        for width in (320, 390, 1440):
            page = browser.new_page(viewport={'width': width, 'height': 740})
            run(page, base, width)
            page.close()
