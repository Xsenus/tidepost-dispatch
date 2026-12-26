"""Replay each fixed campaign plan through browser event handlers in the real build."""
import re
import json
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from browser_smoke import ROOT, Handler, open_contract

CAPTURES=ROOT/"qa"/"output"

def check():
    manifest=json.loads((ROOT/"qa/catalog.json").read_text(encoding="utf8"))["levels"]
    expected_count=1000
    per_chapter=8
    expected_chapters=(expected_count+per_chapter-1)//per_chapter
    assert len(manifest)==expected_count, (len(manifest),expected_count)
    assert [e["id"] for e in manifest]==[f"TP-{n:04}" for n in range(1,expected_count+1)]
    assert (ROOT/"dist/index.html").is_file(), "npm run build first"
    CAPTURES.mkdir(parents=True, exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"dist")) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(390,844),(1440,900)]:
                ctx=browser.new_context(viewport={"width":width,"height":height},reduced_motion="reduce",has_touch=width<821)
                page=ctx.new_page()
                errors=[]; network=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("request",lambda req:network.append(req.url))
                page.goto(base,wait_until="networkidle")
                expect(page.locator("#chapters option")).to_have_count(expected_chapters)
                assert page.locator("#levels option:not([value=''])").count()==8
                for cid, due, opening, phase in [
                    ("TP-0073", "До такта 6", "Шлюз (фазы 0)", "Фаза 5"),
                    ("TP-0079", "До такта 3", "Луга (фазы 0)", "Фаза 2"),
                    ("TP-0096", "До такта 3", "Шлюз (фазы 0)", "Фаза 3"),
                    ("TP-0097", "До такта 5", "Шлюз (фазы 0, 1)", "Фаза 4"),
                    ("TP-0120", "До такта 3", "Шлюз (фазы 0)", "Фаза 5"),
                ]:
                    open_contract(page,cid)
                    expect(page.locator("#boats button").first).to_contain_text(due)
                    expect(page.locator("#start-windows")).to_contain_text(opening)
                    expect(page.locator(".tick-phase").filter(has_text=phase).first).to_be_visible()
                open_contract(page,"TP-0170")
                expect(page.locator("#brief")).to_contain_text("через общий промежуточный Якорь")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("раньше Чайки или одновременно с ней")
                open_contract(page,"TP-0177")
                expect(page.locator("#brief")).to_contain_text("фазы 4 и 0")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("в такте 4, не в 5")
                open_contract(page,"TP-0143")
                expect(page.locator("#advice")).not_to_be_visible()
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_be_visible()
                expect(page.locator("#advice")).to_have_text("Проведите обе лодки через Луга по очереди, в соседние такты.")
                open_contract(page,"TP-0199")
                expect(page.locator("#brief")).to_contain_text("ещё идти три такта")
                open_contract(page,"TP-0205")
                expect(page.locator("#brief")).to_contain_text("При поздней Крачка идёт через Рейд, Стриж — прямо в Яр.")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("ход через Рейд нужен Крачке")
                open_contract(page,"TP-0217")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("пересечение линий")
                open_contract(page,"TP-0220")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Стриж может выйти не раньше такта 3")
                open_contract(page,"TP-0224")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Стрижу нужен Шлюз")
                expect(page.locator("#advice")).to_contain_text("Для Крачки проверьте путь от Маяка через Крепость сразу в Амбар")
                open_contract(page,"TP-0230")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("в Амбар успевает одна лодка")
                open_contract(page,"TP-0234")
                expect(page.locator("#brief")).to_contain_text("из Луг прямо к Яру")
                open_contract(page,"TP-0238")
                expect(page.locator("#brief")).to_contain_text("в Амбаре")
                expect(page.locator("#brief")).to_contain_text("второй оборот")
                open_contract(page,"TP-0245")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Завершившая рейс лодка")
                open_contract(page,"TP-0256")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Визуальная близость портов не создаёт проход")
                open_contract(page,"TP-0267")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Одним тактом раньше полоса ещё занята")
                open_contract(page,"TP-0277")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Порт общий, но занятость считают у каждой полосы отдельно")
                open_contract(page,"TP-0288")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("до такта 3 и оба выбирают пролив")
                open_contract(page,"TP-0283")
                expect(page.locator("#brief")).to_contain_text("Крачка получает сумку в Якоре и идёт через Косу в Яр")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Одновременный вход в такте 3 конфликтует")
                open_contract(page,"TP-0286")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("после её освобождения Стрижом в 4")
                open_contract(page,"TP-0290")
                expect(page.locator("#boats button").first).to_contain_text("До такта 3")
                expect(page.locator("#boats button").last).to_contain_text("До такта 7")
                open_contract(page,"TP-0294")
                expect(page.locator("#brief")).to_contain_text("Крачка попадает в Рейд из Луг")
                open_contract(page,"TP-0298")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Стрижу нужен выход через Яр")
                open_contract(page,"TP-0307")
                expect(page.locator("#brief")).to_contain_text("доставляет его к Маяку через Косу")
                open_contract(page,"TP-0306")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("а освобождение полосы позволяет войти в неё сразу")
                open_contract(page,"TP-0310")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("это Стриж")
                open_contract(page,"TP-0312")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Крачка успевает через Луга вместо Маяка")
                open_contract(page,"TP-0304")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Последняя полоса Луга–Яр в обоих вариантах одна")
                open_contract(page,"TP-0305")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("в Рейде уже стоит другая лодка")
                open_contract(page,"TP-0308")
                expect(page.locator("#title")).to_have_text("Одна выдача, два старта")
                open_contract(page,"TP-0311")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Крачка ждёт Чайку, а не Стрижа")
                open_contract(page,"TP-0315")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Крачка, доставив своё письмо в Яр, уже закончила")
                open_contract(page,"TP-0316")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("лодка опоздает в 9, ещё не закончив проход")
                open_contract(page,"TP-0330")
                expect(page.locator("#brief")).to_contain_text("Стриж может пройти через Косу")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("успеет ли Крачка занять ранний путь")
                open_contract(page,"TP-0332")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Не выдавайте конверт на такт раньше")
                open_contract(page,"TP-0336")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Ответ не ждёт её выдачи")
                open_contract(page,"TP-0338")
                expect(page.locator("#brief")).to_contain_text("разные группы островов")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("два отдельных набора полос")
                open_contract(page,"TP-0342")
                expect(page.locator("#brief")).to_contain_text("конверты независимы")
                open_contract(page,"TP-0356")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Крачке выход в такте этого прибытия ещё запрещён")
                open_contract(page,"TP-0360")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("Крачке нужен вход с Рейда")
                for n, first, last, hint in [
                    (361,"До такта 3","До такта 7","двухтактовую полосу"),
                    (365,"До такта 3","До такта 4","Крачка идёт через чужой Маяк"),
                    (372,"До такта 2","До такта 7","через границу цикла"),
                    (378,"До такта 2","До такта 9","завозит сумку через Маяк"),
                    (384,"До такта 3","До такта 9","Одновременные ходы Рейд → Створ и Створ → Рейд"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first, last, hint in [
                    (385,"До такта 5","До такта 2","освобождённый пролив в 2"),
                    (386,"До такта 2","До такта 6","не передаёт письмо в тот же такт"),
                    (399,"До такта 1","До такта 6","После прибытия не задавайте ей новых команд"),
                    (406,"До такта 2","До такта 10","Стриж получит письмо"),
                    (408,"До такта 3","До такта 9","выходит со Створа к Амбару"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n,first,last,hint in [
                    (409,"До такта 6","До такта 4","на втором такте перехода"),
                    (414,"До такта 3","До такта 6","в такт своего прихода"),
                    (420,"До такта 5","До такта 6","две клетки после старта"),
                    (427,"До такта 3","До такта 4","Крачка может уйти через Луга"),
                    (432,"До такта 2","До такта 8","не помещаются два двухтактовых старта"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n,first,last,hint in [
                    (435,"До такта 4","До такта 4","только фазы 0 и 1"),
                    (438,"До такта 2","До такта 8","4, 5 и 0"),
                    (443,"До такта 5","До такта 5","Из Шлюза нужен путь через Створ"),
                    (448,"До такта 6","До такта 5","Крачка после Яра уже завершила рейс"),
                    (456,"До такта 1","До такта 11","Стриж может вернуться к Якорю"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                    if n==435: expect(page.locator("#start-windows")).to_contain_text("Маяк (нет полного окна)")
                for n,first,last,hint in [
                    (461,"До такта 6","До такта 5","короткий путь через Рейд"),
                    (468,"До такта 5","До такта 3","соседний такт"),
                    (474,"До такта 5","До такта 7","Обход через Якорь"),
                    (478,"До такта 5","До такта 6","Стриж может уйти до прибытия"),
                    (480,"До такта 3","До такта 11","а со следующего"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n,first,last,hint in [
                    (484,"До такта 5","До такта 5","Вход в такте 2"),
                    (493,"До такта 6","До такта 6","в 3, но не в 2"),
                    (497,"До такта 5","До такта 7","приходе в 3"),
                    (503,"До такта 5","До такта 5","общая полоса не становится двойной"),
                    (504,"До такта 6","До такта 10","прямой путь Чайки по сроку"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n,first,last,hint in [
                    (506,"До такта 5","До такта 5","такт 1 нужен уже в Шлюзе"),
                    (508,"До такта 6","До такта 6","В такте 3 Чайка ещё плывёт"),
                    (513,"До такта 6","До такта 6","но Чайка ещё на ней"),
                    (523,"До такта 4","До такта 5","Оба обхода начинаются в 2"),
                    (524,"До такта 5","До такта 8","прямой путь Чайки ещё открыт для выхода в 4"),
                    (527,"До такта 5","До такта 5","остаётся пара"),
                    (528,"До такта 4","До такта 4","географически с ними не связан"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first, last, hint in [
                    (529,"До такта 3","До такта 3","сама не проложит маршрут"),
                    (534,"До такта 4","До такта 4","дают доставку в 2, одна прямая полоса — в 3"),
                    (540,"До такта 4","До такта 5","закончится в 5"),
                    (545,"До такта 4","До такта 5","хватает прямого выхода в 3"),
                    (546,"До такта 2","До такта 4","в 1 либо в 3"),
                    (549,"До такта 5","До такта 3","Через Луга Крачка приходит в Шлюз в 2"),
                    (550,"До такта 3","До такта 6","могут одновременно выйти напрямую"),
                    (551,"До такта 2","До такта 4","право на ход появляется с 2"),
                    (552,"До такта 4","До такта 3","обход через Косу уже не укладывается"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first, last, hint in [
                    (553,"До такта 3","До такта 3","может дождаться Чайки у Маяка"),
                    (554,"До такта 3","До такта 4","продолжайте только рейс Крачки к Яру"),
                    (565,"До такта 3","До такта 4","Стриж может выйти после её освобождения"),
                    (566,"До такта 1","До такта 3","Крачке придётся ждать ещё до 2"),
                    (571,"До такта 9","До такта 4","фазы 5, 0 и 1"),
                    (576,"До такта 4","До такта 6","Стриж может сохранить свой путь"),
                    (567,"До такта 3","До такта 4","Крачка выходит в 2"),
                    (575,"До такта 2","До такта 5","в такте 3 он может сразу уйти к Почте"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first, last, hint in [
                    (577,"До такта 4","До такта 4","её длинный выход в 2 всё равно не успеет"),
                    (581,"До такта 4","До такта 4","В 2 лодка уже на берегу"),
                    (582,"До такта 5","До такта 5","в такте 3 на пути из Шлюза Чайка ещё плывёт"),
                    (583,"До такта 3","До такта 3","оба письма придут ровно в 3"),
                    (590,"До такта 4","До такта 6","Крачка может выйти из Луг в 3 или 4"),
                    (593,"До такта 6","До такта 4","Крачка в обоих случаях может выйти в 5"),
                    (600,"До такта 4","До такта 6","Крачка через Луга, Стриж через Косу"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first)
                    expect(page.locator("#boats button").last).to_contain_text(last)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                open_contract(page,"TP-0598")
                expect(page.locator("#brief")).to_contain_text("обе выйдут из Почты к Шлюзу в 0")
                open_contract(page,"TP-0599")
                page.locator("#hint").click()
                expect(page.locator("#advice")).to_contain_text("в 5 при сроке 4")
                for n, first_due, last_due, hint in [
                    (601,"До такта 2","До такта 2","разные пути из трёх"),
                    (603,"До такта 3","До такта 3","Оба порядка начинаются в 0"),
                    (604,"До такта 3","До такта 4","закрыты оба выхода Крачки"),
                    (605,"До такта 4","До такта 3","через Косу — в 3"),
                    (608,"До такта 5","До такта 5","пришлась бы на закрытую фазу 1"),
                    (613,"До такта 3","До такта 5","Стриж может начать только в 3"),
                    (617,"До такта 8","До такта 7","он получит сумку не раньше 7"),
                    (620,"До такта 2","До такта 2","не по числу лодок в Шлюзе"),
                    (621,"До такта 2","До такта 2","Крачка получит сумку лишь в 3"),
                    (624,"До такта 4","До такта 6","Стрижу подходит Шлюз при любой выдаче"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first_due, last_due, hint in [
                    (625,"До такта 1","До такта 2","Крачка может пойти следом в 1"),
                    (627,"До такта 4","До такта 4","в повторной фазе 0 тоже можно"),
                    (635,"До такта 4","До такта 4","После его прихода в 1 Чайка ещё ждёт"),
                    (637,"До такта 4","До такта 3","в 2 открыт и свободен, но приводит слишком поздно"),
                    (639,"До такта 5","До такта 5","в Шлюзе до 2 и у Косы до 4"),
                    (640,"До такта 4","До такта 5","Стриж получает сумку в 3 при обоих маршрутах"),
                    (643,"До такта 3","До такта 3","к Шлюзу раньше, в 0"),
                    (646,"До такта 3","До такта 5","Стриж может пройти между ними"),
                    (648,"До такта 2","До такта 4","её письмо не даёт разрешения"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first_due, last_due, hint in [
                    (649,"До такта 3","До такта 4","работает после хода Чайки к Косе"),
                    (651,"До такта 3","До такта 3","через Амбар, тогда обе придут к Маяку в 2"),
                    (652,"До такта 5","До такта 5","продолжить можно в 4"),
                    (653,"До такта 4","До такта 2","После освобождения в 2"),
                    (657,"До такта 3","До такта 3","из Шлюза"),
                    (659,"До такта 2","До такта 4","Через Луга Крачка может сделать так же"),
                    (660,"До такта 4","До такта 2","она ещё занята"),
                    (662,"До такта 2","До такта 5","Крачка в 4"),
                    (664,"До такта 2","До такта 3","только в 3, после передачи"),
                    (667,"До такта 3","До такта 4","Крачке нужно дождаться 3"),
                    (671,"До такта 5","До такта 5","При любой выдаче работают два плана"),
                    (672,"До такта 2","До такта 4","линия Якорь–Маяк в 2"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first_due, last_due, hint in [
                    (673,"До такта 3","До такта 3","оба решения дают финиш в 3"),
                    (677,"До такта 3","До такта 3","из Шлюза нет полосы прямо к Маяку"),
                    (680,"До такта 3","До такта 2","Чайка ждёт до 2"),
                    (685,"До такта 2","До такта 3","только у промежуточного причала"),
                    (688,"До такта 2","До такта 2","прибытие будет в 6 при сроке 5"),
                    (690,"До такта 3","До такта 3","сразу уйти из Шлюза к Маяку"),
                    (694,"До такта 2","До такта 7","Стриж уходит в 5 прямо или через Яр"),
                    (696,"До такта 3","До такта 3","но не в 1"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first_due, last_due, hint in [
                    (697,"До такта 2","До такта 2","Из Шлюза надо отдельно уйти"),
                    (700,"До такта 4","До такта 4","прибытие в 5 уже после срока 4"),
                    (705,"До такта 2","До такта 2","её строка пуста с 1"),
                    (709,"До такта 2","До такта 5","в 2 сумка ещё не готова"),
                    (712,"До такта 3","До такта 3","её открытие уже ушло"),
                    (715,"До такта 2","До такта 2","обе приходят в 2"),
                    (717,"До такта 2","До такта 2","не освобождает воду для Стрижа"),
                    (719,"До такта 3","До такта 6","всё равно преждевременный"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first_due, last_due, hint in [
                    (721,"До такта 3","До такта 3","с Косы в этот такт как раз надо уходить"),
                    (723,"До такта 3","До такта 3","у второй нет открытого окна"),
                    (729,"До такта 2","До такта 3","освобождая её к выходу Крачки в 2"),
                    (732,"До такта 2","До такта 5","открыт и в 3, но занят"),
                    (736,"До такта 2","До такта 7","передача сумки ещё не завершилась"),
                    (737,"До такта 4","До такта 5","второй длинный рейс"),
                    (742,"До такта 3","До такта 4","в 2 выходит Крачка, в 3 Стриж"),
                    (744,"До такта 2","До такта 4","Крачка через Косу, Стриж прямо в Шлюз"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for n, first_due, last_due, hint in [
                    (745,"До такта 4","До такта 4","ход покрывает фазы 2 и 0"),
                    (749,"До такта 2","До такта 2","оставьте такт 1 пустым"),
                    (752,"До такта 2","До такта 2","пройти встречный участок в 0"),
                    (753,"До такта 2","До такта 4","прямая к Маяку в 3 всё ещё открыта"),
                    (757,"До такта 2","До такта 7","коротким путём через Косу"),
                    (761,"До такта 4","До такта 5","когда встречная Крачка"),
                    (767,"До такта 2","До такта 4","одна лодка уходит в 0, другая в 2"),
                    (768,"До такта 2","До такта 4","выдача сама по себе воду не освобождает"),
                    (769,"До такта 3","До такта 6","прямо в такт её прибытия"),
                    (772,"До такта 3","До такта 3","новые приказы того такта не исполняются"),
                    (776,"До такта 2","До такта 3","Северный вход в 1 ещё встречный"),
                    (779,"До такта 1","До такта 4","если Крачка выбрала Косу"),
                    (781,"До такта 2","До такта 7","Крачке уже поздно выбирать Луга"),
                    (786,"До такта 5","До такта 5","перенести паузу назад к Почте"),
                    (788,"До такта 2","До такта 4","вход по диагонали в 1"),
                    (792,"До такта 1","До такта 4","покинуть Косу раньше"),
                    (793,"До такта 4","До такта 4","путь в Шлюз занимает два такта"),
                    (797,"До такта 4","До такта 1","У Стрижа письмо уже на месте"),
                    (800,"До такта 2","До такта 4","Крачка может вместо прямого выхода"),
                    (802,"До такта 4","До такта 4","следующая фаза закрыта"),
                    (806,"До такта 2","До такта 3","эта полоса уже закрыта приливом"),
                    (810,"До такта 3","До такта 2","Крачка может уйти только с 3"),
                    (813,"До такта 5","До такта 2","прямая Чайки уже закрыта"),
                    (816,"До такта 6","До такта 2","подождать до 4"),
                    (817,"До такта 4","До такта 4","короткое окно к Косе уже пропущено"),
                    (820,"До такта 2","До такта 1","в любом порядке, но не в одном такте"),
                    (824,"До такта 1","До такта 4","на Маяке она будет только в 2"),
                    (827,"До такта 12","До такта 12","второй двухтактовый ход захватил"),
                    (830,"До такта 4","До такта 1","она использует отдельную последнюю полосу"),
                    (834,"До такта 3","До такта 4","занять свою диагональ в 2"),
                    (838,"До такта 3","До такта 1","Стриж уже закончил"),
                    (840,"До такта 4","До такта 4","Стриж ждёт только Крачку"),
                    (841,"До такта 6","До такта 6","не держится с 0"),
                    (844,"До такта 2","До такта 8","Стриж ждёт до 6"),
                    (845,"До такта 2","До такта 6","поздняя сдача лишает Стрижа"),
                    (848,"До такта 4","До такта 4","разные такты не дают"),
                    (851,"До такта 3","До такта 5","после Стрижа"),
                    (855,"До такта 4","До такта 4","уже после её окна"),
                    (858,"До такта 2","До такта 5","она ещё занята в 3"),
                    (864,"До такта 3","До такта 7","полосу Рейд–Маяк в 3"),
                    (865,"До такта 5","До такта 5","Луга позволяют доставить письмо в 3"),
                    (868,"До такта 4","До такта 4","выход в Яр открывается только в 3"),
                    (872,"До такта 2","До такта 5","Крачка может выбрать Якорь"),
                    (876,"До такта 4","До такта 4","пролив свободен в 2"),
                    (878,"До такта 2","До такта 3","Крачка не может занять ту же полосу в 1"),
                    (881,"До такта 4","До такта 4","на такт раньше"),
                    (886,"До такта 3","До такта 9","Стриж берёт Луга"),
                    (888,"До такта 3","До такта 8","Крачке нужен вход к Косе в 4"),
                    (889,"До такта 5","До такта 5","прямая открыта в 4"),
                    (893,"До такта 4","До такта 4","добавить ещё один переход через Луга"),
                    (896,"До такта 5","До такта 5","Чайка может уйти с Почты к Якорю"),
                    (899,"До такта 1","До такта 4","не успевает к Шлюзу"),
                    (902,"До такта 3","До такта 2","Крачка идёт от Маяка в Яр в 1"),
                    (907,"До такта 2","До такта 8","поздний обход через Якорь"),
                    (912,"До такта 3","До такта 8","не навстречу на полосе Шлюз–Коса"),
                    (913,"До такта 7","До такта 7","прямая в 4 прибывает в 6"),
                    (916,"До такта 3","До такта 5","полосу в 3, она ещё занята"),
                    (919,"До такта 2","До такта 3","Крачке нельзя выйти в этот же такт"),
                    (922,"До такта 4","До такта 4","В 1 Чайка ещё плывёт"),
                    (926,"До такта 3","До такта 5","из Почты не успеет дальше к Амбару"),
                    (929,"До такта 6","До такта 6","через Луга можно прийти в 6"),
                    (933,"До такта 4","До такта 4","прямая приводит в 5"),
                    (936,"До такта 4","До такта 7","Крачка прямо к Маяку"),
                    (937,"До такта 5","До такта 5","в 1 лодка ещё плывёт"),
                    (940,"До такта 4","До такта 3","полоса занята и в 2"),
                    (943,"До такта 2","До такта 4","Косу в 2 можно отдать только одной лодке"),
                    (947,"До такта 3","До такта 3","Луга нужны Крачке"),
                    (950,"До такта 7","До такта 7","в 4 все три фазы открыты"),
                    (952,"До такта 3","До такта 3","Если Якорь взять Стрижу, он опоздает"),
                    (953,"До такта 5","До такта 5","окно не закроется, но письмо придёт поздно"),
                    (960,"До такта 3","До такта 7","Стриж должен оставить ей длинную полосу"),
                    (961,"До такта 7","До такта 7","три фазы стыка циклов"),
                    (963,"До такта 1","До такта 5","Крачка может выйти в 0 или 1"),
                    (967,"До такта 6","До такта 6","в этом такте выдача ещё недоступна"),
                    (970,"До такта 4","До такта 4","последний ход в 2 занимает два такта"),
                    (974,"До такта 3","До такта 3","может выбрать другой берег"),
                    (978,"До такта 2","До такта 7","сумка всё равно прибывает на Косу в 5. Стриж может выйти с сумкой только в 6."),  # TP-0978 replay: arrive 5, transfer permits departure 6.
                    (979,"До такта 3","До такта 3","одновременно разойтись по своим адресам"),
                    (984,"До такта 3","До такта 8","первой к ней уходит Крачка"),
                    (985,"До такта 4","До такта 3","готовится выйти туда из Якоря"),
                    (987,"До такта 4","До такта 4","в 2 ещё плывёт"),
                    (988,"До такта 2","До такта 5","Крачка в 3 берёт Луга"),
                    (992,"До такта 4","До такта 2","войти в 2 или уйти к Косе"),
                    (994,"До такта 3","До такта 4","прийти к Рейду в 1 по разным полосам"),
                    (996,"До такта 6","До такта 6","сначала сверните к Косе"),
                    (999,"До такта 3","До такта 5","его полоса не освободится до 3"),
                    (1000,"До такта 3","До такта 7","берег через Луга соединяет выдачу"),
                ]:
                    open_contract(page,f"TP-{n:04}")
                    expect(page.locator("#boats button").first).to_contain_text(first_due)
                    expect(page.locator("#boats button").last).to_contain_text(last_due)
                    page.locator("#hint").click()
                    expect(page.locator("#advice")).to_contain_text(hint)
                for e in manifest:
                    open_contract(page,e["id"])
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width,e["id"])
                    assert page.evaluate("""[...document.querySelectorAll("#boats button, #rows select")].every(el=>{
                       const box=el.getBoundingClientRect();return box.width>=44 && box.height>=44;
                    })"""), (width,e["id"],"compact controls")
                    page.evaluate("""entry => {
                      for (const [boat, orders] of Object.entries(entry.replay)) {
                        const btn=[...document.querySelectorAll("#boats button")]
                          .find(x=>x.textContent.startsWith(boat+" ·"));
                        if (!btn) throw Error("Boat missing "+boat);
                        btn.click();
                        orders.forEach((port,t)=>{
                          if (port==="") return;
                          const control=document.getElementById("move-"+t);
                          control.value=port;
                          if (control.value!==port) throw Error("Missing port "+port);
                          control.dispatchEvent(new Event("change",{bubbles:true}));
                        });
                      }
                      for (let i=0;i<entry.deliveryTick;i++) document.getElementById("step").click();
                    }""",e)
                    expect(page.locator("#result")).to_have_class(re.compile(r"(?:^|\s)win(?:\s|$)"))
                    expect(page.locator("#clock")).to_contain_text(f"Такт {e['deliveryTick']} ·")
                    assert page.locator("#levels option:checked").inner_text().endswith("✓")
                expect(page.locator("#result")).to_contain_text("Все контракты этой партии отмечены штампами")
                if width in (390,1440):
                    expect(page.locator("#boats button").filter(has_text="Стриж")).to_be_visible()
                    expect(page.locator("#series-footer")).to_contain_text("№ 125 · Последняя доставка")
                    page.screenshot(path=CAPTURES/f"campaign-1000-{width}.png",full_page=True)
                expect(page.locator("#tide-period")).to_have_text("Цикл: 6 фаз")
                for cid, expected_chapter, expected_tide in [
                    ("TP-0025","04 · Узкие окна","4 фазы"),
                    ("TP-0033","05 · Перекрёстки","4 фазы"),
                    ("TP-0040","05 · Перекрёстки","6 фаз"),
                    ("TP-0041","06 · Ночные пересадки","4 фазы"),
                    ("TP-0026","04 · Узкие окна","3 фазы"),
                    ("TP-0048","06 · Ночные пересадки","5 фаз"),
                    ("TP-0049","07 · Сигналы у бакенов","4 фазы"),
                    ("TP-0056","07 · Сигналы у бакенов","4 фазы"),
                    ("TP-0057","08 · Чужие расписания","3 фазы"),
                    ("TP-0064","08 · Чужие расписания","6 фаз"),
                    ("TP-0065","09 · Дальняя смена","6 фаз"),
                    ("TP-0072","09 · Дальняя смена","5 фаз"),
                    ("TP-0073","10 · Дежурные окна","6 фаз"),
                    ("TP-0080","10 · Дежурные окна","4 фазы"),
                    ("TP-0081","11 · Пересадки на пределе","4 фазы"),
                    ("TP-0088","11 · Пересадки на пределе","4 фазы"),
                    ("TP-0089","12 · Последний прилив","6 фаз"),
                    ("TP-0096","12 · Последний прилив","6 фаз"),
                    ("TP-0097","13 · Очереди у шлюза","5 фаз"),
                    ("TP-0104","13 · Очереди у шлюза","4 фазы"),
                    ("TP-0105","14 · Развилки эстафеты","5 фаз"),
                    ("TP-0112","14 · Развилки эстафеты","5 фаз"),
                    ("TP-0113","15 · Большая смена","6 фаз"),
                    ("TP-0120","15 · Большая смена","6 фаз"),
                    ("TP-0121","16 · Почта через эстафету","5 фаз"),
                    ("TP-0128","16 · Почта через эстафету","6 фаз"),
                    ("TP-0129","17 · Встречные рейсы","5 фаз"),
                    ("TP-0136","17 · Встречные рейсы","5 фаз"),
                    ("TP-0137","18 · За вторым приливом","6 фаз"),
                    ("TP-0144","18 · За вторым приливом","6 фаз"),
                    ("TP-0145","19 · Малая смена","5 фаз"),
                    ("TP-0152","19 · Малая смена","6 фаз"),
                    ("TP-0153","20 · Ответные рейсы","5 фаз"),
                    ("TP-0160","20 · Ответные рейсы","6 фаз"),
                    ("TP-0161","21 · Последняя накладная","5 фаз"),
                    ("TP-0168","21 · Последняя накладная","6 фаз"),
                    ("TP-0169","22 · Тихие причалы","4 фазы"),
                    ("TP-0176","22 · Тихие причалы","4 фазы"),
                    ("TP-0177","23 · После пересадки","5 фаз"),
                    ("TP-0184","23 · После пересадки","6 фаз"),
                    ("TP-0185","24 · К последнему окну","5 фаз"),
                    ("TP-0192","24 · К последнему окну","6 фаз"),
                    ("TP-0193","25 · Короткие дороги","5 фаз"),
                    ("TP-0200","25 · Короткие дороги","5 фаз"),
                    ("TP-0201","26 · Письма и порты","5 фаз"),
                    ("TP-0208","26 · Письма и порты","6 фаз"),
                    ("TP-0209","27 · Смена у створа","5 фаз"),
                    ("TP-0216","27 · Смена у створа","6 фаз"),
                    ("TP-0217","28 · Линии на карте","4 фазы"),
                    ("TP-0224","28 · Линии на карте","5 фаз"),
                    ("TP-0225","29 · Запечатанные письма","5 фаз"),
                    ("TP-0232","29 · Запечатанные письма","6 фаз"),
                    ("TP-0233","30 · Возвращение с приливом","5 фаз"),
                    ("TP-0240","30 · Возвращение с приливом","6 фаз"),
                    ("TP-0241","31 · Разные берега","5 фаз"),
                    ("TP-0248","31 · Разные берега","4 фазы"),
                    ("TP-0249","32 · Проверка маршрута","5 фаз"),
                    ("TP-0256","32 · Проверка маршрута","5 фаз"),
                    ("TP-0257","33 · Адрес на конверте","5 фаз"),
                    ("TP-0264","33 · Адрес на конверте","6 фаз"),
                    ("TP-0265","34 · Пролив в обе стороны","5 фаз"),
                    ("TP-0272","34 · Пролив в обе стороны","5 фаз"),
                    ("TP-0273","35 · Ответные берега","5 фаз"),
                    ("TP-0280","35 · Ответные берега","5 фаз"),
                    ("TP-0281","36 · Время выдачи","6 фаз"),
                    ("TP-0288","36 · Время выдачи","6 фаз"),
                    ("TP-0289","37 · Запас по тактам","5 фаз"),
                    ("TP-0296","37 · Запас по тактам","5 фаз"),
                    ("TP-0297","38 · Соседние берега","5 фаз"),
                    ("TP-0304","38 · Соседние берега","5 фаз"),
                    ("TP-0305","39 · Имена на марках","6 фаз"),
                    ("TP-0312","39 · Имена на марках","6 фаз"),
                    ("TP-0313","40 · Время у берега","5 фаз"),
                    ("TP-0320","40 · Время у берега","6 фаз"),
                    ("TP-0321","41 · Пути и повороты","5 фаз"),
                    ("TP-0328","41 · Пути и повороты","6 фаз"),
                    ("TP-0329","42 · Два письма у причала","6 фаз"),
                    ("TP-0336","42 · Два письма у причала","6 фаз"),
                    ("TP-0337","43 · Разные пристани","4 фазы"),
                    ("TP-0344","43 · Разные пристани","6 фаз"),
                    ("TP-0345","44 · Встречные окна","6 фаз"),
                    ("TP-0352","44 · Встречные окна","6 фаз"),
                    ("TP-0353","45 · Печать отправителя","6 фаз"),
                    ("TP-0360","45 · Печать отправителя","6 фаз"),
                    ("TP-0361","46 · Разные сроки","6 фаз"),
                    ("TP-0368","46 · Разные сроки","6 фаз"),
                    ("TP-0369","47 · Запасной проход","6 фаз"),
                    ("TP-0376","47 · Запасной проход","6 фаз"),
                    ("TP-0377","48 · Точный получатель","6 фаз"),
                    ("TP-0384","48 · Точный получатель","6 фаз"),
                    ("TP-0385","49 · Чужой причал","5 фаз"),
                    ("TP-0392","49 · Чужой причал","6 фаз"),
                    ("TP-0393","50 · Право на ход","6 фаз"),
                    ("TP-0400","50 · Право на ход","6 фаз"),
                    ("TP-0401","51 · Сумка и обратный рейс","6 фаз"),
                    ("TP-0408","51 · Сумка и обратный рейс","6 фаз"),
                    ("TP-0409","52 · Первая развилка","6 фаз"),
                    ("TP-0416","52 · Первая развилка","6 фаз"),
                    ("TP-0417","53 · Расчёт на берегу","6 фаз"),
                    ("TP-0424","53 · Расчёт на берегу","6 фаз"),
                    ("TP-0425","54 · Эстафета и встреча","6 фаз"),
                    ("TP-0432","54 · Эстафета и встреча","6 фаз"),
                    ("TP-0433","55 · Свои окна","6 фаз"),
                    ("TP-0440","55 · Свои окна","6 фаз"),
                    ("TP-0441","56 · Полосы и развилки","6 фаз"),
                    ("TP-0448","56 · Полосы и развилки","6 фаз"),
                    ("TP-0449","57 · Выдача на границе","6 фаз"),
                    ("TP-0456","57 · Выдача на границе","6 фаз"),
                    ("TP-0457","58 · Срок зависит от берега","6 фаз"),
                    ("TP-0464","58 · Срок зависит от берега","6 фаз"),
                    ("TP-0465","59 · Окно общей полосы","6 фаз"),
                    ("TP-0472","59 · Окно общей полосы","6 фаз"),
                    ("TP-0473","60 · Право на выдачу","6 фаз"),
                    ("TP-0480","60 · Право на выдачу","6 фаз"),
                    ("TP-0481","61 · Обороты воды","3 фазы"),
                    ("TP-0488","61 · Обороты воды","4 фазы"),
                    ("TP-0489","62 · Цена общей полосы","5 фаз"),
                    ("TP-0496","62 · Цена общей полосы","5 фаз"),
                    ("TP-0497","63 · Чьи часы идут быстрее","4 фазы"),
                    ("TP-0504","63 · Чьи часы идут быстрее","4 фазы"),
                    ("TP-0505","64 · Где ждать прилива","3 фазы"),
                    ("TP-0512","64 · Где ждать прилива","3 фазы"),
                    ("TP-0513","65 · Свободная вода","5 фаз"),
                    ("TP-0520","65 · Свободная вода","5 фаз"),
                    ("TP-0521","66 · Срок чужого письма","6 фаз"),
                    ("TP-0528","66 · Срок чужого письма","3 фазы"),
                    ("TP-0529","67 · Проверка курса","3 фазы"),
                    ("TP-0536","67 · Проверка курса","4 фазы"),
                    ("TP-0537","68 · Свои берега","3 фазы"),
                    ("TP-0544","68 · Свои берега","3 фазы"),
                    ("TP-0545","69 · Пересадка по часам","3 фазы"),
                    ("TP-0552","69 · Пересадка по часам","3 фазы"),
                    ("TP-0553","70 · На чужом берегу","3 фазы"),
                    ("TP-0560","70 · На чужом берегу","4 фазы"),
                    ("TP-0561","71 · Выбор перед выходом","4 фазы"),
                    ("TP-0568","71 · Выбор перед выходом","5 фаз"),
                    ("TP-0569","72 · Цена раннего хода","5 фаз"),
                    ("TP-0576","72 · Цена раннего хода","6 фаз"),
                    ("TP-0577","73 · Короткие окна","4 фазы"),
                    ("TP-0584","73 · Короткие окна","3 фазы"),
                    ("TP-0585","74 · Рабочий порядок","4 фазы"),
                    ("TP-0592","74 · Рабочий порядок","5 фаз"),
                    ("TP-0593","75 · Последняя выдача","5 фаз"),
                    ("TP-0600","75 · Последняя выдача","6 фаз"),
                    ("TP-0601","76 · Простые разъезды","3 фазы"),
                    ("TP-0608","76 · Простые разъезды","4 фазы"),
                    ("TP-0609","77 · Общий Шлюз","5 фаз"),
                    ("TP-0616","77 · Общий Шлюз","4 фазы"),
                    ("TP-0617","78 · Поздний такт","6 фаз"),
                    ("TP-0624","78 · Поздний такт","6 фаз"),
                    ("TP-0625","79 · Короткий прогноз","3 фазы"),
                    ("TP-0632","79 · Короткий прогноз","3 фазы"),
                    ("TP-0633","80 · Раздельные воды","4 фазы"),
                    ("TP-0640","80 · Раздельные воды","5 фаз"),
                    ("TP-0641","81 · Общий ход","5 фаз"),
                    ("TP-0648","81 · Общий ход","6 фаз"),
                    ("TP-0649","82 · Срок у берега","4 фазы"),
                    ("TP-0656","82 · Срок у берега","4 фазы"),
                    ("TP-0657","83 · Сумка и проход","3 фазы"),
                    ("TP-0664","83 · Сумка и проход","5 фаз"),
                    ("TP-0665","84 · Соседние фарватеры","4 фазы"),
                    ("TP-0672","84 · Соседние фарватеры","4 фазы"),
                    ("TP-0673","85 · Короткий приказ","3 фазы"),
                    ("TP-0680","85 · Короткий приказ","3 фазы"),
                    ("TP-0681","86 · Письма навстречу","4 фазы"),
                    ("TP-0688","86 · Письма навстречу","6 фаз"),
                    ("TP-0689","87 · Точный разъезд","5 фаз"),
                    ("TP-0696","87 · Точный разъезд","6 фаз"),
                    ("TP-0697","88 · Выбор у берега","3 фазы"),
                    ("TP-0704","88 · Выбор у берега","3 фазы"),
                    ("TP-0705","89 · Очередь писем","3 фазы"),
                    ("TP-0712","89 · Очередь писем","3 фазы"),
                    ("TP-0713","90 · Кому принадлежит окно","3 фазы"),
                    ("TP-0720","90 · Кому принадлежит окно","4 фазы"),
                    ("TP-0721","91 · Свободная полоса","3 фазы"),
                    ("TP-0728","91 · Свободная полоса","3 фазы"),
                    ("TP-0729","92 · Сумка в пути","3 фазы"),
                    ("TP-0736","92 · Сумка в пути","6 фаз"),
                    ("TP-0737","93 · Последний разъезд","3 фазы"),
                    ("TP-0744","93 · Последний разъезд","4 фазы"),
                    ("TP-0745","94 · Берег и вода","3 фазы"),
                    ("TP-0752","94 · Берег и вода","3 фазы"),
                    ("TP-0753","95 · Часы выдачи","4 фазы"),
                    ("TP-0760","95 · Часы выдачи","3 фазы"),
                    ("TP-0761","96 · Острова на рассвете","5 фаз"),
                    ("TP-0768","96 · Острова на рассвете","4 фазы"),
                    ("TP-0769","97 · Часы в проливе","4 фазы"),
                    ("TP-0776","97 · Часы в проливе","4 фазы"),
                    ("TP-0777","98 · Разные письма","3 фазы"),
                    ("TP-0784","98 · Разные письма","3 фазы"),
                    ("TP-0785","99 · Последняя полоса","3 фазы"),
                    ("TP-0792","99 · Последняя полоса","4 фазы"),
                    ("TP-0793","100 · Новый берег","3 фазы"),
                    ("TP-0800","100 · Новый берег","3 фазы"),
                    ("TP-0801","101 · Часы в пути","3 фазы"),
                    ("TP-0808","101 · Часы в пути","4 фазы"),
                    ("TP-0809","102 · Общее расписание","3 фазы"),
                    ("TP-0816","102 · Общее расписание","5 фаз"),
                    ("TP-0817","103 · Ранний проход","4 фазы"),
                    ("TP-0824","103 · Ранний проход","3 фазы"),
                    ("TP-0825","104 · Встречные часы","3 фазы"),
                    ("TP-0832","104 · Встречные часы","3 фазы"),
                    ("TP-0833","105 · После выдачи","4 фазы"),
                    ("TP-0840","105 · После выдачи","3 фазы"),
                    ("TP-0841","106 · Три окна берега","3 фазы"),
                    ("TP-0848","106 · Три окна берега","4 фазы"),
                    ("TP-0849","107 · Общие полосы","4 фазы"),
                    ("TP-0856","107 · Общие полосы","4 фазы"),
                    ("TP-0857","108 · Сумка и прилив","4 фазы"),
                    ("TP-0864","108 · Сумка и прилив","4 фазы"),
                    ("TP-0865","109 · Первый разъезд","4 фазы"),
                    ("TP-0872","109 · Первый разъезд","4 фазы"),
                    ("TP-0873","110 · Окна у берегов","4 фазы"),
                    ("TP-0880","110 · Окна у берегов","4 фазы"),
                    ("TP-0881","111 · Выбор очереди","3 фазы"),
                    ("TP-0888","111 · Выбор очереди","5 фаз"),
                    ("TP-0889","112 · Такты у причала","5 фаз"),
                    ("TP-0896","112 · Такты у причала","3 фазы"),
                    ("TP-0897","113 · Письмо в пути","4 фазы"),
                    ("TP-0904","113 · Письмо в пути","4 фазы"),
                    ("TP-0905","114 · Очередь у берега","3 фазы"),
                    ("TP-0912","114 · Очередь у берега","6 фаз"),
                    ("TP-0913","115 · Выход после паузы","6 фаз"),
                    ("TP-0920","115 · Выход после паузы","5 фаз"),
                    ("TP-0921","116 · Сумки и сроки","3 фазы"),
                    ("TP-0928","116 · Сумки и сроки","5 фаз"),
                    ("TP-0929","117 · На краю цикла","6 фаз"),
                    ("TP-0936","117 · На краю цикла","6 фаз"),
                    ("TP-0937","118 · Повороты у Шлюза","4 фазы"),
                    ("TP-0944","118 · Повороты у Шлюза","5 фаз"),
                    ("TP-0945","119 · Выбор при встрече","6 фаз"),
                    ("TP-0952","119 · Выбор при встрече","4 фазы"),
                    ("TP-0953","120 · После передачи","3 фазы"),
                    ("TP-0960","120 · После передачи","6 фаз"),
                    ("TP-0961","121 · Когда лодка свободна","6 фаз"),
                    ("TP-0968","121 · Когда лодка свободна","4 фазы"),
                    ("TP-0969","122 · Разные сроки","4 фазы"),
                    ("TP-0976","122 · Разные сроки","3 фазы"),
                    ("TP-0977","123 · Сумка дальше","4 фазы"),
                    ("TP-0984","123 · Сумка дальше","6 фаз"),
                    ("TP-0985","124 · Письмо в пути","3 фазы"),
                    ("TP-0992","124 · Письмо в пути","4 фазы"),
                    ("TP-0993","125 · Последняя доставка","4 фазы"),
                    ("TP-1000","125 · Последняя доставка","6 фаз"),
                ]:
                    open_contract(page,cid)
                    expect(page.locator("#series-footer")).to_contain_text(expected_chapter)
                    expect(page.locator("#atlas")).to_have_text(f"ПОЛЕВОЙ АТЛАС · {expected_chapter.split()[0]}")
                    expect(page.locator("#tide-period")).to_contain_text(expected_tide)
                open_contract(page,"TP-0120")
                page.reload()
                assert page.locator("#levels").input_value()=="TP-0120"
                assert page.locator("#chapters").input_value()=="15"
                for chapter_id in [f"{n:02}" for n in range(1, expected_chapters+1)]:
                    page.select_option("#chapters",chapter_id)
                    group_options=page.locator("#levels option:not([value=''])")
                    assert group_options.count()==min(per_chapter,expected_count-per_chapter*(int(chapter_id)-1))
                    assert all(text.endswith("✓") for text in group_options.all_text_contents())
                    assert "0120" in page.locator("#kicker").inner_text()
                page.reload()
                assert page.locator("#levels").input_value()=="TP-0120"
                assert not errors, errors
                assert all(urlsplit(u).netloc==urlsplit(base).netloc for u in network)
                print(f"PASS {width}x{height}: {len(manifest)}/{len(manifest)} campaign schedules through actual UI, progress reloaded")
                ctx.close()
            browser.close()
        server.shutdown()

if __name__=="__main__": check()
