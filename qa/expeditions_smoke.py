"""Complete all expeditions in one clean Chromium session through the shipping UI."""
import argparse
import json
import subprocess
from functools import partial
from pathlib import Path

from playwright.sync_api import expect

from browser_smoke import ROOT, Handler
from yandex_preview_smoke import sandbox_resources


# The second win may need a completely different route. Edit conflicting cells
# including waits, without resetting the contract or touching browser storage.
SAIL = """({plan, finish}) => {
  const el = id => document.getElementById(id);
  for (const [boat, moves] of Object.entries(plan)) {
    Array.from(el("boats").children).find(b => b.textContent.startsWith(boat + " ·")).click();
    moves.forEach((dest, tick) => {
      const field = el("move-" + tick);
      if (field.value === dest) return;
      field.value = dest;
      field.dispatchEvent(new Event("change", {bubbles:true}));
      if (field.value !== dest) throw Error("Rejected order " + boat + "/" + tick);
    });
  }
  for (let tick = 0; tick < finish; tick++) {
    if (el("step").disabled) throw Error(el("levels").value + " stopped early at " + tick);
    el("step").click();
  }
}"""


def goal_text(stop):
    goal, target = stop["goal"], stop["target"]
    if goal == "stamp":
        return "Доставить почту"
    if goal == "fastest":
        return f"Экспресс · такт {target['fastest']}"
    if goal == "fewest":
        count = target["fewest"]
        unit = "переход" if count == 1 else "перехода" if count <= 4 else "переходов"
        return f"Точный курс · {count} {unit}"
    return "Обе награды" if target["together"] else "Обе награды за два рейса"


def check_banner(page, trip, index, done=False):
    get = page.locator
    stop = trip["stops"][index]
    expect(get("#levels")).to_have_value(stop["id"])
    expect(get("#trip-title")).to_have_text(f"{trip['name']} · {index + 1} из 5")
    expect(get("#trip-brief")).to_be_visible()
    expect(get("#stop-goal")).to_have_text(("✓ " if done else "") + goal_text(stop))
    expect(get("#stop-tip")).to_have_text(stop["tip"])


def check_map(page, number, trip, completed):
    get = page.locator
    expect(get("#voyages")).to_be_visible()
    expect(get("#trip-select")).to_have_value(str(number))
    expect(get("#trip-select option:checked")).to_contain_text(trip["name"])
    expect(get("#trip-count")).to_have_text(
        "Экспедиция завершена!" if completed == 5 else f"Пройдено {completed} из 5"
    )
    total = number + int(completed == 5)
    expect(get("#trip-info")).to_have_text(f"Экспедиции · {total} из 10")
    expect(get("#stops button[data-done]")).to_have_count(completed)
    assert get("#stops button").evaluate_all("nodes => nodes.map(n => n.dataset.id)") == [
        s["id"] for s in trip["stops"]
    ]
    assert get("#logbook, .trip-page, #stops button").evaluate_all(
        "nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1)"
    )


def check(page, base, expeditions):
    get = page.locator
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(base)
    expect(get("#progress")).to_have_text("0 / 1000")
    get("#open-trips").click()
    expect(get("#trip-select option")).to_have_count(10)
    get("#trip-prev").click()
    expect(get("#trip-select")).to_have_value("9")
    get("#trip-next").click()
    expect(get("#trip-select")).to_have_value("0")
    wins = retries = stops = 0
    for number, trip in enumerate(expeditions):
        # Resize the same tab so prior stamps and records remain in place.
        width, height = (320, 568) if number % 2 == 0 else (1440, 900)
        page.set_viewport_size({"width": width, "height": height})
        page.select_option("#trip-select", str(number))
        check_map(page, number, trip, 0)
        get("#stops button").first.click()
        for index, stop in enumerate(trip["stops"]):
            check_banner(page, trip, index)
            expect(get(".awards [data-earned]")).to_have_count(0)
            earned = set()
            for attempt, run in enumerate(stop["runs"]):
                page.evaluate(SAIL, run)
                wins += 1
                earned.update(run["medals"])
                expect(get("#result.win")).to_be_visible()
                expect(get("#clock")).to_contain_text(f"Такт {run['finish']} ·")
                expect(get("#progress")).to_have_text(f"{stops + 1} / 1000")
                expect(get(".awards [data-earned]")).to_have_count(len(earned))
                for key in earned:
                    expect(get(f"#award-{key}[data-earned]")).to_have_count(1)
                done = attempt + 1 == len(stop["runs"])
                check_banner(page, trip, index, done)
                action = "#retry-goal" if not done else "#trip-finish" if index == 4 else "#next-contract"
                expect(get("#result-actions button:visible")).to_have_count(1)
                expect(get(action)).to_be_focused()
                if not done:
                    retries += 1
                    expect(get("#stop-result")).to_contain_text("ещё одна попытка")
                    get(action).click()
                    missing = "fewest" if "fastest" in earned else "fastest"
                    expect(get(f"#award-{missing}")).to_have_attribute("aria-expanded", "true")
                    expect(get("#coach")).to_be_focused()
                    page.reload()
                    check_banner(page, trip, index)
                    expect(get(f"#award-{next(iter(earned))}[data-earned]")).to_have_count(1)
                    get("#trip-list").click()
                    check_map(page, number, trip, index)
                    expect(get("#stops [aria-current]")).to_have_attribute("data-id", stop["id"])
                    get("#close-log").click()
            stops += 1
            if index < 4:
                expect(get("#stop-result")).to_contain_text(f"Пройдено {index + 1} из 5")
                expect(get("#next-contract")).to_have_text("Следующая остановка")
                get("#next-contract").press("Enter")
            else:
                expect(get("#stop-result")).to_have_text(f"Экспедиция «{trip['name']}» завершена!")
                get("#trip-finish").click()
                check_map(page, number, trip, 5)
        assert not errors, errors
        print(f"PASS {trip['name']} · {width}x{height} · {wins} cumulative wins", flush=True)

    assert (stops, wins, retries) == (50, 56, 6)
    get("#close-log").click()
    page.reload()
    check_banner(page, expeditions[-1], 4, done=True)
    get("#leave-trip").click()
    expect(get("#trip-brief")).to_be_hidden()
    page.reload()
    expect(get("#trip-brief")).to_be_hidden()
    expect(get("#progress")).to_have_text("50 / 1000")
    get("#open-trips").click()
    expect(get("#trip-info")).to_have_text("Экспедиции · 10 из 10")
    assert all(text.endswith("✓") for text in get("#trip-select option").all_text_contents())
    assert not errors, errors
    print("PASS 10 expeditions, 50 stops, 56 victories, 6 split goals, reload and exit")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    routes = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "qa/expedition-plans.mjs"], cwd=ROOT
    ))
    with sandbox_resources(partial(Handler, directory=args.dist.resolve()), None) as (base, _, ctx):
        check(ctx.new_page(), base, routes)
