"""Focused keyboard, timetable-error and local-storage recovery checks; loopback only."""
import argparse, json, threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, Handler, open_contract


def check(dist, channel):
    rows = {r['id']:r for r in json.loads((ROOT/'qa/catalog.json').read_text(encoding='utf8'))['levels']}
    key = 'tidepost.dispatch.v2'
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(dist))) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(**({'channel':channel} if channel else {}))
        base = f'http://127.0.0.1:{server.server_port}'
        ctx = browser.new_context(viewport={'width':390,'height':844}, forced_colors='active')
        page = ctx.new_page(); page.goto(base)
        for target in ('chart-panel', 'planner'):
            page.locator(f'nav a[href="#{target}"]').click()
            expect(page.locator('#'+target)).to_be_focused()
        print('PASS mobile jump links focus the live destinations')
        page.locator('#hint').click()
        open_contract(page, 'TP-0003')
        expect(page.locator('#hint')).to_have_attribute('aria-expanded','false')
        expect(page.locator('#advice')).to_be_hidden()
        print('PASS changing contract closes old hint and exposes matching state')
        page.locator('#passages summary').click()
        page.select_option('#move-0','S');page.locator('#step').click()
        expect(page.locator('#positions')).to_contain_text('в пути до порта Южная, прибытие на такте 2')
        page.locator('#step').click()
        expect(page.locator('#positions')).to_contain_text('в порту Южная')
        print('PASS real multi-tick passage has text destination and ETA, then updates on arrival')
        open_contract(page,'TP-0005')
        row=rows['TP-0005']
        for boat, orders in row['replay'].items():
            page.locator('#boats button').filter(has_text=boat+' ·').click()
            for t,p in enumerate(orders): page.select_option(f'#move-{t}',p)
        page.select_option('#move-1','D')
        page.locator('#step').click();page.locator('#step').click()
        expect(page.locator('#result')).to_have_class('bad')
        expect(page.locator('#move-1')).to_have_attribute('aria-invalid','true')
        expect(page.locator('#move-1')).to_have_attribute('aria-describedby','result')
        assert page.locator('select[aria-invalid="true"]').count()==1
        page.select_option('#move-1','')
        assert page.locator('select[aria-invalid="true"]').count()==0
        assert page.locator('#move-1').get_attribute('aria-describedby') is None
        for _ in range(row['deliveryTick']): page.locator('#step').click()
        expect(page.locator('#result')).to_have_class('win')
        print('PASS bad handoff marks only the failing input; correcting removes all error state and wins')
        ctx.close()
        ctx=browser.new_context();page=ctx.new_page();page.goto(base)
        page.evaluate("k=>localStorage.setItem(k,'future-or-corrupt')", key)
        page.reload()
        expect(page.locator('#save-state')).to_contain_text('Временная сессия')
        for t,p in enumerate(rows['TP-0001']['replay']['A']): page.select_option(f'#move-{t}',p)
        for _ in range(rows['TP-0001']['deliveryTick']): page.locator('#step').click()
        expect(page.locator('#result')).to_have_class('win')
        expect(page.locator('#result')).to_contain_text('Запись на устройство не подтверждена')
        assert page.evaluate('k=>localStorage.getItem(k)', key)=='future-or-corrupt'
        page.reload()
        assert '✓' not in page.locator('#levels option:checked').inner_text()
        print('PASS corrupt/newer bytes untouched; temporary winning stamp not attributed to disk or recovered after reload')
        ctx.close();browser.close();server.shutdown()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--channel')
    p.add_argument('--dist',type=Path,default=ROOT/'dist')
    args=p.parse_args();check(args.dist.resolve(),args.channel)
