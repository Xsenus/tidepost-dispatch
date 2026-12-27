"""Check playback motion and distinguish independent diagonals on the real map."""
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler, open_contract

def check_motion(page):
    open_contract(page, "TP-0001")
    page.select_option("#move-0", "H")
    page.select_option("#move-1", "D")
    assert page.locator("#map [data-course]").count() == 2
    assert "Маршрут лодки A" in page.locator("#map svg").get_attribute("aria-label")
    for motion, duration in [("reduce", 0), ("no-preference", 320), ("no-preference", 160)]:
        page.emulate_media(reduced_motion=motion)
        page.click("#rewind")
        if duration == 160:
            page.click("#speed")
        # Inspect WAAPI in the click task, before the first compositor tick.
        # Seeking the animation must never change the clock or rebuild islands.
        info = page.evaluate("""() => {
            const map = document.querySelector('#map svg');
            const boat = () => map.querySelector('[data-boat="A"]');
            const island = map.querySelector('[data-port="H"]');
            const start = boat().getBoundingClientRect().x;
            document.querySelector('#step').click();
            const move = boat().getAnimations()[0];
            const duration = move?.effect.getTiming().duration ?? 0;
            if (move) {
                move.pause();
                move.currentTime = duration / 2;
            }
            const middle = boat().getBoundingClientRect().x;
            move?.finish();
            const end = boat().getBoundingClientRect().x;
            const preserved = island === document.querySelector('#map [data-port="H"]');
            const firstTick = document.querySelector('#clock').textContent;
            const arrows = map.querySelectorAll('[data-course]').length;
            const waves = map.querySelector('[data-ripples]').getAnimations().length;
            const wake = boat().querySelector('[data-wake]').getAnimations().length;
            const sails = boat().querySelector('[data-sails]').getAnimations().length;
            const foam = map.querySelector('[data-foam]').getAnimations().length;
            document.querySelector('#step').click();
            const delivered = boat().querySelector('[data-delivered]');
            return {start, middle, end, duration, preserved, firstTick, arrows, waves, wake, sails, foam,
                    badge: !!delivered, badgeAnimations: delivered?.getAnimations().length};
        }""")
        assert info["duration"] == duration and info["preserved"], info
        assert not info["arrows"] and info["waves"] == info["wake"] == int(duration > 0), info
        assert info["sails"] == int(duration == 320) and info["foam"] == int(duration > 0), info
        assert info["badge"] and info["badgeAnimations"] == int(duration > 0), info
        assert info["firstTick"].startswith("Такт 1") and info["start"] < info["end"], info
        if duration:
            assert info["start"] < info["middle"] < info["end"], info
        else:
            assert info["middle"] == info["end"], info
        assert "win" in page.locator("#result").get_attribute("class"), info
        if duration:
            # Press step again while the first crossing is only 37% complete.
            # The second arc must begin at the visible hull, not the next island.
            continuity = page.evaluate("""() => {
                const map = document.querySelector('#map svg');
                const hull = () => map.querySelector('[data-boat="A"]');
                const keel = () => {
                    const p = new DOMPoint(0, 0);
                    // The victory panel can scroll a narrow viewport.
                    return p.matrixTransform(hull().firstElementChild.getScreenCTM())
                            .matrixTransform(map.getScreenCTM().inverse());
                };
                document.querySelector('#rewind').click();
                document.querySelector('#step').click();
                const first = hull().getAnimations()[0];
                first.pause();
                first.currentTime = first.effect.getTiming().duration * .37;
                const old = keel();
                document.querySelector('#step').click();
                const next = hull().getAnimations()[0];
                next.pause();
                next.currentTime = 0;
                const start = keel();
                const landing = map.querySelector('[data-port="D"] [data-landing]').getAnimations();
                return {gap: Math.hypot(old.x-start.x, old.y-start.y), landing: landing.length,
                        duration: next.effect.getTiming().duration};
            }""")
            assert continuity["gap"] < .1 and continuity["duration"] == duration, continuity
            assert continuity["landing"] == 1, continuity
    # Trigger each pause synchronously, while the step's animations are active.
    # Check both a normal pause and the document lifecycle handlers.
    for event in ("pause", "visibilitychange", "pagehide"):
        counts = page.evaluate("""event => {
            const map = document.querySelector('#map');
            const count = () => map.getAnimations({subtree: true}).length;
            const run = document.querySelector('#run');
            document.querySelector('#rewind').click();
            document.querySelector('#step').click();
            const before = count();
            run.click();
            if (event === "pause") run.click();
            if (event === "visibilitychange") {
                Object.defineProperty(document, "hidden", {configurable: true, value: true});
                document.dispatchEvent(new Event(event));
                delete document.hidden;
            }
            if (event === "pagehide") window.dispatchEvent(new Event(event));
            return {before, after: count(), paused: run.textContent === 'Продолжить'};
        }""", event)
        assert counts["before"] > 0 and counts["after"] == 0 and counts["paused"], (event, counts)
    print("PASS TP-0001: course, wake, badge, reduced motion, 1×, 2× and inactive map on pause/hide")


def check_mail(page):
    open_contract(page, "TP-0005")
    page.select_option("#move-0", "H")
    page.locator("#boats button").nth(1).click()
    page.select_option("#move-2", "D")
    for motion, speed in [("reduce", 1), ("no-preference", 1), ("no-preference", 2)]:
        page.emulate_media(reduced_motion=motion)
        page.click("#rewind")
        if not page.locator("#speed").text_content().startswith(str(speed)):
            page.click("#speed")
        info = page.evaluate("""() => {
            const map = document.querySelector('#map');
            const step = () => document.querySelector('#step').click();
            const b = () => map.querySelector('[data-boat="B"]');
            const cargo = () => b().querySelector('[data-cargo]').dataset.cargo;
            const states = [cargo()];
            step(); states.push(cargo());
            step(); states.push(cargo());
            const berth = b().getBoundingClientRect().x;
            const origin = map.querySelector('[data-boat="A"] [data-delivered]').getBoundingClientRect().x;
            step(); states.push(cargo());
            const letter = b().querySelector('[data-letter]');
            const badge = b().querySelector('[data-delivered]');
            const boatAnimations = b().getAnimations();
            const flight = letter.getAnimations()[0];
            const stamp = badge.getAnimations()[0];
            const duration = flight?.effect.getTiming().duration ?? 0;
            let moving = false;
            if (flight && stamp) {
                for (const a of [...boatAnimations, flight, stamp]) {
                    a.pause();
                    a.currentTime = duration * .18;
                }
                const middle = letter.getBoundingClientRect().x;
                moving = origin < middle && middle < berth + b().getBoundingClientRect().width &&
                    getComputedStyle(letter).opacity === '1' && getComputedStyle(badge).opacity === '0';
            }
            const from = letter.getAttribute('data-transfer');
            const marking = badge.getAnimations().length;
            const bearing = b().querySelector('[data-bearing]').getAnimations();
            const prow = b().querySelector('[data-prow]').getAnimations();
            const turned = bearing.length === 1 && prow.length === 1 &&
                new DOMMatrix(bearing[0].effect.getKeyframes()[0].transform).a < 0 &&
                new DOMMatrix(bearing[0].effect.getKeyframes().at(-1).transform).a > 0;
            document.querySelector('#rewind').click();
            const cancelled = map.getAnimations({subtree: true}).length === 0;
            const seek = document.querySelector('#seek');
            for (const tick of [2, 3]) {
                seek.value = tick;
                seek.dispatchEvent(new Event('input'));
            }
            return {states, from, marking, duration, moving, turned, boats: boatAnimations.length,
                    cancelled, projection: cargo(), fake: !!map.querySelector('[data-transfer]')};
        }""")
        animated = motion != "reduce"
        assert info["states"] == ["waiting", "waiting", "ready", "delivered"], info
        assert info["from"] == ("A" if animated else None), info
        assert info["boats"] == info["marking"] == int(animated), info
        assert info["turned"] == animated, info
        assert info["moving"] == animated and info["duration"] == (320 / speed if animated else 0), info
        assert info["cancelled"] and info["projection"] == "delivered" and not info["fake"], info
    print("PASS TP-0005: letter, transfer, postmark, reduced motion, 1×, 2×, rewind and preview")


def check_weather(page):
    if not page.locator("#speed").text_content().startswith("1"):
        page.click("#speed")
    for contract, weather in [("TP-0002", "bay"), ("TP-0009", "fjord"),
                              ("TP-0017", "shower"), ("TP-0025", "moon"),
                              ("TP-0033", "lagoon"), ("TP-0041", "aurora"),
                              ("TP-0049", "volcano"), ("TP-0057", "reef")]:
        open_contract(page, contract)
        for motion in ("no-preference", "reduce"):
            page.emulate_media(reduced_motion=motion)
            info = page.evaluate("""() => {
                const map = document.querySelector('#map svg');
                const sky = map.querySelector('[data-atmosphere]');
                const step = () => document.querySelector('#step').click();
                const all = () => map.getAnimations({subtree: true});
                const count = attr => map.querySelector('[data-' + attr + ']')?.getAnimations().length ?? 0;
                document.querySelector('#rewind').click();
                step();
                const result = {weather: sky.dataset.atmosphere, foam: count('foam'),
                    glint: count('glint'), rain: count('squall'), climate: count('climate')};
                const foam = () => map.querySelector('[data-foam]').getAnimations()[0];
                const effect = foam();
                step();
                result.reused = effect === foam();
                if (sky.dataset.atmosphere === 'bay') {
                    result.open = count('tide-turn');
                    result.rising = map.querySelector('[data-tide-turn]')?.dataset.tideTurn;
                    step();
                    result.closed = count('tide-turn');
                    result.falling = map.querySelector('[data-tide-turn]')?.dataset.tideTurn;
                }
                result.kept = sky === document.querySelector('#map [data-atmosphere]');
                result.finite = all().every(a => a.effect.getComputedTiming().endTime <= 500);
                document.querySelector('#rewind').click();
                result.pending = all().length;
                return result;
            }""")
            enabled = int(motion != "reduce")
            assert info["weather"] == weather and info["kept"] and info["finite"], info
            assert info["reused"], info
            assert info["climate"] == enabled * int(weather in ("lagoon", "aurora", "volcano", "reef")), info
            assert not info["pending"] and info["glint"] == info["foam"] == enabled, info
            assert info["rain"] == enabled * int(weather in ("fjord", "shower")), info
            if weather == "bay":
                assert info["open"] == info["closed"] == enabled, info
                assert info["rising"] == "open" and info["falling"] == "closed", info
    print("PASS eight horizons, weather, reused foam, glint, opening and closing tide rings")


def check():
    assert (ROOT/"dist"/"index.html").is_file()
    results=ROOT/"qa"/"output"
    results.mkdir(parents=True,exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"dist")) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(320,568),(1440,900)]:
                page=browser.new_page(viewport={"width":width,"height":height},reduced_motion="reduce")
                page.goto(f"http://127.0.0.1:{server.server_port}",wait_until="networkidle")
                open_contract(page,"TP-0217")
                info=page.locator("#map svg").evaluate("""svg => {
                    const lines=[...svg.querySelectorAll("path[data-lane]")];
                    if(lines.some(line=>!/^M[\\d.,]+L[\\d.,]+$/.test(line.getAttribute("d"))))
                       throw Error("TP-0217 expects six straight channels");
                    const islands=[...svg.querySelectorAll("[data-port] > g")];
                    const origin=(name) => {
                       const island=islands.find(el=>el.querySelector("text").textContent===name);
                       const {e:x,f:y}=island.transform.baseVal.getItem(0).matrix;
                       return {x,y};
                    };
                    const coords=lines.map(l=>[l.getPointAtLength(0),l.getPointAtLength(l.getTotalLength())]);
                    const same=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<.01;
                    const chord=(a,b)=>{
                       const A=origin(a), B=origin(b);
                       const i=coords.findIndex(([x,y])=>same(A,x)&&same(B,y)||same(B,x)&&same(A,y));
                       if(i<0) throw Error("Missing drawn chord "+a+" "+b);
                       return {i,A,B};
                    };
                    const d1=chord("Гавань","Яр"), d2=chord("Якорь","Маяк");
                    const hubLinks=[chord("Гавань","Рейд"),chord("Якорь","Рейд"),
                                    chord("Рейд","Яр"),chord("Рейд","Маяк")];
                    const cross=(u,v)=>u.x*v.y-u.y*v.x;
                    const minus=(u,v)=>({x:u.x-v.x,y:u.y-v.y});
                    const a=minus(d1.B,d1.A), b=minus(d2.B,d2.A), delta=minus(d2.A,d1.A);
                    const t=cross(delta,b)/cross(a,b), k=cross(delta,a)/cross(a,b);
                    if(!(t>0&&t<1&&k>0&&k<1)) throw Error("Diagonals do not cross inside");
                    const X=new DOMPoint(d1.A.x+t*a.x,d1.A.y+t*a.y);
                    const screen=svg.getScreenCTM();
                    const sx=X.matrixTransform(screen);
                    const onIsland=islands.some(el=>{
                       const shore=el.querySelector('use[href="#shore"]');
                       const shape=svg.querySelector("[data-shore]");
                       return shape.isPointInFill(sx.matrixTransform(shore.getScreenCTM().inverse()));
                    });
                    const dist=(p,a,b)=>{
                       const d=minus(b,a), e=minus(p,a), dot=(a,b)=>a.x*b.x+a.y*b.y;
                       const t=Math.min(1,Math.max(0,dot(d,e)/dot(d,d)));
                       return Math.hypot(e.x-d.x*t,e.y-d.y*t);
                    };
                    const branchDistance=Math.min(...hubLinks.map(({A,B})=>
                       dist(sx,new DOMPoint(A.x,A.y).matrixTransform(screen),new DOMPoint(B.x,B.y).matrixTransform(screen))));
                    const labelDistance=Math.min(...islands.map(el=>{
                       const b=el.querySelector("text").getBoundingClientRect();
                       return Math.hypot(Math.max(b.left-sx.x,0,sx.x-b.right),Math.max(b.top-sx.y,0,sx.y-b.bottom));
                    }));
                    return {islands:islands.length, lanes:lines.length, onIsland, branchDistance,labelDistance};
                }""")
                assert info["islands"]==5 and info["lanes"]==6, info
                assert not info["onIsland"] and info["branchDistance"]>=12 and info["labelDistance"]>=12, (width,info)
                page.locator("#map svg").screenshot(path=results/f"tp0217-map-{width}.png")
                print(f"PASS {width}x{height}: visible X; branches and labels separate {info}")
                check_motion(page)
                check_mail(page)
                check_weather(page)
                page.close()
            browser.close()
        server.shutdown()

if __name__=="__main__": check()
