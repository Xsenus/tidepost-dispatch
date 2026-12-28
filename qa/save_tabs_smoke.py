"""One-origin, two-tab regression. Run after npm run build."""
import re
import argparse
import json
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, Handler

KEY = "tidepost.dispatch.v2"
FIRST, SECOND = "TP-0001", "TP-0002"


def stored(page):
    return json.loads(page.evaluate("key => localStorage.getItem(key)", KEY))


def move(page, tick, destination):
    page.select_option(f"#move-{tick}", destination)


def open_contract(page, contract_id):
    if page.locator("#chapters").count():
        group = f"{(int(contract_id[3:])-1)//8+1:02}"
        if page.locator("#chapters").input_value() != group:
            page.select_option("#chapters", group)
    page.select_option("#levels", contract_id)


def finish(page):
    for _ in range(2):
        page.locator("#step").click()
    expect(page.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))


def enter_route(page):
    move(page, 0, "H")
    move(page, 1, "D")


def selection_keeps_win(tabs):
    a, b = tabs()
    enter_route(a)
    finish(a)
    win = stored(a)["entries"][FIRST]
    assert win["completed"] and win["plan"]["A"] == ["H", "D"], win
    open_contract(b, SECOND)  # No plan change in the stale tab.
    a.reload()
    current = stored(a)
    assert current["selected"] == SECOND, current
    assert current["entries"].get(FIRST) == win, (
        "After stale selection/reload the other tab's stamp and plan vanished",
        win, current,
    )
    open_contract(a, FIRST)
    expect(a.locator("#levels option:checked")).to_contain_text("✓")
    expect(a.locator("#move-0")).to_have_value("H")
    expect(a.locator("#move-1")).to_have_value("D")


def different_contract_edits(tabs):
    a, b = tabs()
    open_contract(b, SECOND)
    enter_route(a)
    finish(a)
    move(b, 0, "H")
    saved = stored(a)
    assert saved["selected"] == SECOND, saved
    assert saved["entries"][FIRST]["completed"], saved
    assert saved["entries"][SECOND]["plan"]["A"][0] == "H", saved
    expect(a.locator("#levels")).to_have_value(FIRST)  # Other tab's selection is not forced.


def same_contract_edits_and_clear(tabs):
    a, b = tabs()
    move(a, 0, "H")
    move(b, 1, "D")
    saved = stored(a)
    assert saved["entries"][FIRST]["plan"]["A"] == ["H", "D"], saved
    expect(b.locator("#move-0")).to_have_value("H")
    finish(b)
    move(a, 0, "A")  # A stale edit must first acknowledge the new stamp.
    assert stored(a)["entries"][FIRST] == {"revision": 1, "plan": {"A": ["H","D"]}, "completed": True}
    move(a, 0, "A")  # Repeat on the updated draft.
    assert stored(a)["entries"][FIRST] == {
        "revision": 1, "plan": {"A": ["A", "D"]}, "completed": True,
    }
    move(a, 0, "")
    move(a, 1, "")
    assert stored(a)["entries"][FIRST] == {
        "revision": 1, "plan": {"A": ["", ""]}, "completed": True,
    }
    expect(a.locator("#levels option:checked")).to_contain_text("✓")


def stale_identical_move_is_not_undoable(tabs):
    a, b = tabs()
    enter_route(a)
    finish(a)
    original = stored(a)
    move(b, 0, "H")
    expect(b.locator("#undo")).to_be_disabled()
    expect(b.locator("#move-1")).to_have_value("D")
    assert stored(b) == original


def stale_win_keeps_newer_draft(tabs):
    a, b = tabs(enter_route)  # Both initially see the same unsolved plan.
    a.locator("#step").click()
    move(b, 1, "")
    open_contract(b, SECOND)
    a.locator("#step").click()
    expect(a.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
    saved = stored(a)
    assert saved["selected"] == SECOND, saved
    assert saved["entries"][FIRST] == {
        "revision": 1, "plan": {"A": ["H", ""]}, "completed": True,
    }
    a.reload()
    expect(a.locator("#levels")).to_have_value(SECOND)
    open_contract(a, FIRST)
    expect(a.locator("#levels option:checked")).to_contain_text("✓")
    expect(a.locator("#move-1")).to_have_value("")


def newer_revision_bytes_are_untouched(tabs):
    a, b = tabs()
    protected = ('{"version":2,"selected":"TP-0001","entries":'
                 '{"TP-0001":{"revision":2,"plan":{"A":["H","D"]},"completed":true}}}')
    b.evaluate("([key,raw]) => localStorage.setItem(key,raw)", [KEY, protected])
    move(a, 0, "H")  # A was already open before the newer revision appeared.
    expect(a.locator("#save-state")).to_contain_text("Прежние данные защищены и не перезаписаны")
    assert a.evaluate("key => localStorage.getItem(key)", KEY) == protected
    a.reload()
    expect(a.locator("#save-state")).to_contain_text("Временная сессия: сохранение недоступно")
    open_contract(a, SECOND)
    assert a.evaluate("key => localStorage.getItem(key)", KEY) == protected


def check(dist, only_repro, channel):
    assert (dist / "index.html").is_file(), "npm run build first"
    cases = [selection_keeps_win]
    if not only_repro:
        cases += [different_contract_edits, same_contract_edits_and_clear,
                  stale_win_keeps_newer_draft, stale_identical_move_is_not_undoable,
                  newer_revision_bytes_are_untouched]
    failures = []
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=dist)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel=channel)
            for width, height in [(320, 568), (1440, 900)]:
                for case in cases:
                    ctx = browser.new_context(viewport={"width": width, "height": height},
                                              reduced_motion="reduce")
                    errors, requests = [], []

                    def tabs(before_second=None):
                        pages = []
                        for i in range(2):
                            page = ctx.new_page()
                            page.on("pageerror", lambda err: errors.append(str(err)))
                            page.on("request", lambda req: requests.append(req.url))
                            page.goto(base, wait_until="domcontentloaded")
                            expect(page.locator("#levels")).to_have_value(FIRST)
                            pages.append(page)
                            if i == 0 and before_second is not None:
                                before_second(page)
                        return pages

                    try:
                        case(tabs)
                        assert not errors, errors
                        assert all(urlsplit(url).netloc == urlsplit(base).netloc
                                   for url in requests), requests
                        print(f"PASS {width}x{height} {case.__name__}")
                    except AssertionError as error:
                        failures.append((width, case.__name__, str(error)))
                        print(f"FAIL {width}x{height} {case.__name__}: {error}")
                    finally:
                        ctx.close()
            browser.close()
        server.shutdown()
    assert not failures, failures


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--only-repro", action="store_true")
    parser.add_argument('--channel', choices=['chrome', 'msedge'])
    args = parser.parse_args()
    check(args.dist.resolve(), args.only_repro, args.channel)
