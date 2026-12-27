"""50 independent local UI review rounds on the production entry point.
Use --channel msedge for installed Edge, omit for Playwright Chromium.
Only loopback static files and disposable browser contexts are used.
Each case exercises first load → navigation/hint → map → real input → win → reload.
Passes do not certify platform SDKs, other engines or physical hardware.
"""
import argparse, json, threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, Handler, open_contract


def run(dist, output, channel=None, start=1, end=50):
    manifest = json.loads((ROOT / 'qa/catalog.json').read_text(encoding='utf-8'))['levels']
    assert len(manifest) == 1000
    widths = (320, 390, 768, 1024, 1440)
    # Disjoint campaign samples; cover intro, the final chapter and all boat counts.
    cases = [round(i*999/49) for i in range(50)]
    assert len(set(cases)) == 50
    proof = []
    output.mkdir(parents=True, exist_ok=True)
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(dist))) as srv, sync_playwright() as pw:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = 'http://127.0.0.1:' + str(srv.server_port)
        browser = pw.chromium.launch(**({'channel':channel} if channel else {}))
        for i in range(start-1, end):
            row = manifest[cases[i]]
            width = widths[i % len(widths)]
            height = (568,844,1024,768,900)[i%5]
            ctx = browser.new_context(viewport={'width':width,'height':height},
                reduced_motion='reduce' if i%2 == 0 else 'no-preference',
                forced_colors='active' if i%7 == 0 else 'none')
            page = ctx.new_page()
            errors, net = [], []
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.on('request',lambda request: net.append(request.url))
            try:
                page.goto(base,wait_until='load')
                expect(page.get_by_role('heading',level=1)).to_be_visible()
                assert page.locator('html').get_attribute('lang') == 'ru'
                # First tab should skip navigation to a focusable timetable.
                page.keyboard.press('Tab')
                expect(page.locator('a.skip')).to_be_focused()
                page.keyboard.press('Enter')
                expect(page.locator('#planner')).to_be_focused()
                open_contract(page,row['id'])
                expect(page.locator('#hint')).to_have_attribute('aria-expanded','false')
                page.locator('#hint').click()
                expect(page.locator('#advice')).to_be_visible()
                expect(page.locator('#hint')).to_have_attribute('aria-controls','advice')
                expect(page.locator('#hint')).to_have_attribute('aria-expanded','true')
                page.locator('#hint').press('Enter')
                expect(page.locator('#advice')).to_be_hidden()
                expect(page.locator('#passages')).not_to_have_attribute('open','')
                page.locator('#passages summary').press('Enter')
                expect(page.locator('#positions')).to_be_visible()
                expect(page.locator('#positions li')).to_have_count(len(row['replay']))
                assert page.locator('#routes li').count()>=1
                assert page.locator('#passages summary').bounding_box()['height']>=44
                expect(page.locator('#positions')).to_contain_text('в порту')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
                for name, orders in row['replay'].items():
                    boat=page.locator('#boats button').filter(has_text=name+' ·')
                    boat.click()
                    expect(boat).to_be_focused()
                    expect(boat).to_have_attribute('aria-pressed','true')
                    for tick,dest in enumerate(orders):
                        sel=page.locator(f'#move-{tick}')
                        assert sel.get_attribute('aria-label')
                        if dest:
                            sel.select_option(dest)
                            expect(sel).to_have_value(dest)
                if i%5==1:
                    page.locator('#run').click()
                    expect(page.locator('#run')).to_have_text('Пауза')
                    page.locator('#run').click()
                    expect(page.locator('#run')).to_have_text('Продолжить')
                    page.locator('#rewind').click()
                if i%5==2:
                    ctx.set_offline(True)  # already-loaded game, not offline cold start
                for _ in range(row['deliveryTick']):
                    page.locator('#step').press('Enter')
                expect(page.locator('#step')).to_be_disabled()
                # The last contract focuses the status itself. Its focus ring
                # must coexist with the win state, with no next-contract link.
                if row['id'] == manifest[-1]['id']:
                    expect(page.locator('#result')).to_be_focused()
                    expect(page.locator('#result')).to_have_class('win result-focus')
                    expect(page.locator('#next-contract')).to_be_hidden()
                else:
                    expect(page.locator('#result')).to_have_class('win')
                expect(page.locator('#positions')).to_contain_text('доставлено')
                assert 'в этой вкладке' not in page.locator('#result').inner_text()
                assert page.locator('#levels option:checked').inner_text().endswith('✓')
                ctx.set_offline(False)
                saved = page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")
                assert saved
                page.reload(wait_until='load')
                expect(page.locator('#levels')).to_have_value(row['id'])
                expect(page.locator('#levels option:checked')).to_contain_text('✓')
                assert page.evaluate("localStorage.getItem('tidepost.dispatch.v2')")==saved
                assert not errors and all(urlsplit(u).hostname=='127.0.0.1' for u in net), (errors,net)
                item={'round':i+1,'contract':row['id'],'width':width,'height':height,
                      'boats':len(row['replay']),'ticks':row['deliveryTick'],
                      'motion':'reduce' if i%2==0 else 'normal','contrast':'forced' if i%7==0 else 'normal',
                      'extra':'paused-and-rewound' if i%5==1 else 'offline-warm' if i%5==2 else 'normal',
                      'result':'pass','engine':browser.version}
                proof.append(item)
                (output/'polish50.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf8')
                print(f"{i+1}/50 {row['id']} {width}px OK",flush=True)
            except Exception:
                page.screenshot(path=str(output/f'failed-{i+1}.png'),full_page=True)
                raise
            finally:
                ctx.close()
        browser.close()
        srv.shutdown()
    return proof

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--channel')
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--start',type=int,default=1)
    parser.add_argument('--end',type=int,default=50)
    args=parser.parse_args()
    if not (1 <= args.start <= args.end <= 50): parser.error('invalid range')
    run(args.dist.resolve(),args.output,args.channel,args.start,args.end)
