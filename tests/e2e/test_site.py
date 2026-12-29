import json
import re
import struct
from datetime import datetime, timedelta, timezone

import pytest



def create_meeting(page, live_server):
    response = page.context.request.post(live_server + "/api/meeting")
    assert response.ok
    meeting = response.json()
    expected_time = datetime.fromtimestamp(
        meeting["epoch"], timezone(timedelta(hours=3))
    ).strftime("%H:%M")
    return meeting, expected_time


def route_time(page, iso_time):
    epoch = datetime.fromisoformat(iso_time).timestamp()

    def handler(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({"epoch": epoch}),
        )

    page.route("**/time", handler)


def test_home_meta_and_countdown(page, live_server):
    route_time(page, "2026-12-20T12:00:00+03:00")
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')

    start_text = page.locator("[data-config-start]").text_content()
    assert "16 февраля 2026" in start_text.lower()

    percent = page.locator("[data-progress-label]").inner_text().strip()
    assert re.fullmatch(r"\d+%", percent)
    assert 0 <= int(percent.rstrip("%")) <= 99

    assert page.locator(".meta__end").inner_text().strip().lower() == "встреча"
    assert page.locator("[data-calendar-open]").is_visible()

    units = page.locator("[data-unit]").all_inner_texts()
    assert len(units) == 4
    assert all(unit.strip() and unit.strip() != "--" for unit in units)


def test_origin_note_uses_current_shared_story(page, live_server):
    page.goto(live_server + "/")
    note = page.locator(".origin-note__body p")
    assert note.text_content() == "Пиво, клубника и брат Тейсти. Потом были долгие разговоры и увлекательные игры в Valorant."
    assert "123" not in note.text_content()
    assert "будильник" not in note.text_content().lower()
    assert "625" not in note.text_content()


def test_calendar_banner_route_progress_and_locked_button(page, live_server):
    route_time(page, "2026-12-20T12:00:00+03:00")
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')

    banner = page.locator(".calendar-banner")
    assert banner.is_visible()
    assert banner.get_attribute("data-calendar-open") is not None
    text = banner.inner_text()
    assert "календарь ожидания" in text.lower()
    assert "12 дней до встречи" in text
    assert banner.locator("[data-calendar-dots] i").count() == 12
    assert banner.locator("[data-calendar-dots] i.is-lit").count() == 0

    arrow_svg = page.locator(".calendar-banner__arrow svg")
    assert arrow_svg.is_visible()
    arrow_center = page.evaluate(
        """() => {
          const button = document.querySelector('.calendar-banner__arrow');
          const svg = button.querySelector('svg');
          const a = button.getBoundingClientRect();
          const s = svg.getBoundingClientRect();
          return {
            dx: Math.abs((a.left + a.width / 2) - (s.left + s.width / 2)),
            dy: Math.abs((a.top + a.height / 2) - (s.top + s.height / 2)),
          };
        }"""
    )
    assert arrow_center["dx"] < 1 and arrow_center["dy"] < 1

    assert page.locator(".progress__start").is_visible()
    assert page.locator(".progress__finish").is_visible()
    assert page.locator(".progress__bar [data-progress-label]").count() == 1
    assert re.fullmatch(r"\d+%", page.locator("[data-progress-label]").inner_text().strip())
    assert page.locator(".meta__progress").count() == 0
    assert page.locator(".meta__start").inner_text().strip().lower().startswith("16 февраля 2026")
    assert page.locator(".meta__end").inner_text().strip().lower() == "встреча"

    assert page.locator("[data-meeting-button]").is_hidden()
    assert page.locator("[data-meeting-hint]").is_hidden()

    banner.click()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert " ".join(overlay.locator("#calendar-title").inner_text().split()) == "12 дней до встречи"
    assert overlay.locator("[data-calendar-days]").inner_text().strip() == "12 дней"
    assert page.url.endswith("#calendar")


@pytest.mark.parametrize(
    "iso_time, expected_days",
    [
        ("2026-12-20T12:00:00+03:00", "12 дней"),
        ("2026-12-21T12:00:00+03:00", "11 дней"),
        ("2026-12-22T12:00:00+03:00", "10 дней"),
        ("2026-12-31T12:00:00+03:00", "1 день"),
        ("2027-01-01T03:00:00+03:00", "0 дней"),
    ],
)
def test_calendar_days_title_changes_with_server_date(page, live_server, iso_time, expected_days):
    route_time(page, iso_time)
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')
    expected = expected_days + " до встречи"
    page.wait_for_function(
        "(t) => { const el = document.querySelector('[data-calendar-title]'); return !!el && el.textContent.trim() === t; }",
        arg=expected,
    )

    banner = page.locator(".calendar-banner")
    assert expected in " ".join(banner.inner_text().split())

    banner.click()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert " ".join(overlay.locator("#calendar-title").inner_text().split()) == expected
    assert overlay.locator("[data-calendar-days]").inner_text().strip() == expected_days


def test_calendar_locked_and_unlocked(page, live_server):
    route_time(page, "2026-12-22T12:00:00+03:00")
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')

    page.locator("[data-calendar-open]").click()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")

    cards = overlay.locator("[data-calendar-card]")
    assert cards.count() == 12
    assert "is-locked" not in (cards.nth(0).get_attribute("class") or "")
    assert "is-locked" not in (cards.nth(1).get_attribute("class") or "")
    assert "is-locked" in (cards.nth(2).get_attribute("class") or "")

    cards.nth(2).click()
    page.wait_for_timeout(100)
    assert "is-open" not in (cards.nth(2).get_attribute("class") or "")
    assert "откроется" in overlay.locator("[data-calendar-hint]").inner_text().lower()

    cards.nth(0).click()
    page.wait_for_timeout(650)
    assert "is-open" in (cards.nth(0).get_attribute("class") or "")
    assert "До встречи 11 дней" in cards.nth(0).locator(".calendar-card__text").inner_text()

    overlay.locator("button[data-overlay-close]").click()
    overlay.wait_for(state="hidden")


def test_calendar_preview_all(page, live_server):
    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")

    cards = overlay.locator("[data-calendar-card]")
    assert cards.count() == 12
    for index in range(12):
        assert "is-locked" not in (cards.nth(index).get_attribute("class") or "")

    cards.nth(11).click()
    page.wait_for_timeout(650)
    assert "is-open" in (cards.nth(11).get_attribute("class") or "")
    assert cards.nth(11).locator(".calendar-card__text").inner_text().strip() == (
        "С Новым Годом!!!\nНадеюсь этот год будет ещё ярче предыдущего"
    )


def test_calendar_banner_progress_matches_opened_cards(page, live_server):
    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")

    dots = page.locator("[data-calendar-dots] i")
    assert dots.count() == 12
    assert page.locator("[data-calendar-dots] i.is-lit").count() == 0

    cards = overlay.locator("[data-calendar-card]")
    for index in range(3):
        cards.nth(index).click()
        page.wait_for_timeout(60)
        assert page.locator("[data-calendar-dots] i.is-lit").count() == index + 1
        assert "is-lit" in (dots.nth(index).get_attribute("class") or "")

    cards.nth(1).click()
    page.wait_for_timeout(60)
    assert "is-open" in (cards.nth(1).get_attribute("class") or "")
    assert page.locator("[data-calendar-dots] i.is-lit").count() == 3
    assert "is-lit" in (dots.nth(1).get_attribute("class") or "")

    page.reload()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert page.locator("[data-calendar-dots] i.is-lit").count() == 3
    assert "is-open" in (cards.nth(1).get_attribute("class") or "")


def test_calendar_quiz_questions_and_answers(page, live_server):
    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")

    card23 = overlay.locator('[data-calendar-card][data-date="2026-12-23"]')
    card25 = overlay.locator('[data-calendar-card][data-date="2026-12-25"]')
    card26 = overlay.locator('[data-calendar-card][data-date="2026-12-26"]')
    card27 = overlay.locator('[data-calendar-card][data-date="2026-12-27"]')
    card30 = overlay.locator('[data-calendar-card][data-date="2026-12-30"]')

    assert card23.locator(".calendar-card__text").text_content() == "Кто написал первое сообщение в нашем году?"
    assert card23.locator("[data-calendar-option]").all_text_contents() == ["Юра", "Карина"]
    assert card25.locator(".calendar-card__text").text_content() == "Сколько матчей мы сыграли вместе?"
    assert card25.locator("[data-calendar-option]").all_text_contents() == ["До 500", "500–700", "Больше 700"]
    assert card26.locator(".calendar-card__text").text_content() == "Кто чаще начинал новые разговоры?"
    assert card26.locator("[data-calendar-option]").all_text_contents() == ["Юра", "Карина", "Поровну"]
    assert card27.locator(".calendar-card__text").text_content() == "Обними кого-нибудь мысленно. Желательно меня)"
    assert card27.locator("[data-calendar-option]").count() == 0
    assert card30.locator(".calendar-card__text").text_content() == "Какой месяц был самым болтливым в Telegram?"
    assert card30.locator("[data-calendar-option]").all_text_contents() == ["Март", "Май", "Октябрь"]

    # Desktop tilt responds to the pointer.
    box = card25.bounding_box()
    page.mouse.move(box["x"] + box["width"] * 0.8, box["y"] + box["height"] * 0.2)
    page.wait_for_timeout(60)
    assert card25.evaluate("node => node.style.getPropertyValue('--tilt-x')") != ""

    # Correct answer: green highlight, persisted, no exact-answer text.
    card25.click()
    page.wait_for_timeout(600)
    assert card25.locator(".calendar-sparks").count() == 1
    assert "625" not in card25.text_content()
    correct25 = card25.locator('[data-calendar-option="500–700"]')
    correct25.click()
    assert "is-correct" in (correct25.get_attribute("class") or "")
    assert correct25.is_disabled()
    assert card25.locator(".calendar-option.is-wrong").count() == 0
    saved = json.loads(page.evaluate("localStorage.getItem('countdownCalendarAnswers')"))
    assert saved == {
        "2026-12-25": {
            "choice": "500–700",
            "question": "Сколько матчей мы сыграли вместе?",
        }
    }

    # Wrong answer: selected option is red, correct one is green, no explanation revealed.
    card23.click()
    page.wait_for_timeout(600)
    wrong23 = card23.locator('[data-calendar-option="Юра"]')
    correct23 = card23.locator('[data-calendar-option="Карина"]')
    wrong23.click()
    assert "is-wrong" in (wrong23.get_attribute("class") or "")
    assert "is-correct" in (correct23.get_attribute("class") or "")
    assert wrong23.is_disabled() and correct23.is_disabled()
    assert "16 февраля" not in card23.text_content()
    saved = json.loads(page.evaluate("localStorage.getItem('countdownCalendarAnswers')"))
    assert saved == {
        "2026-12-25": {
            "choice": "500–700",
            "question": "Сколько матчей мы сыграли вместе?",
        },
        "2026-12-23": {
            "choice": "Юра",
            "question": "Кто написал первое сообщение в нашем году?",
        },
    }

    page.reload()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    card25 = overlay.locator('[data-calendar-card][data-date="2026-12-25"]')
    card23 = overlay.locator('[data-calendar-card][data-date="2026-12-23"]')
    assert "is-open" in (card25.get_attribute("class") or "")
    assert "is-correct" in (card25.locator('[data-calendar-option="500–700"]').get_attribute("class") or "")
    assert "is-wrong" in (card23.locator('[data-calendar-option="Юра"]').get_attribute("class") or "")
    assert "is-correct" in (card23.locator('[data-calendar-option="Карина"]').get_attribute("class") or "")


@pytest.mark.parametrize("width", [360, 373, 412])
def test_calendar_dec29_dec31_and_jan01_cards(page, live_server, width):
    page.set_viewport_size({"width": width, "height": 846})
    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")

    card29 = overlay.locator('[data-calendar-card][data-date="2026-12-29"]')
    card31 = overlay.locator('[data-calendar-card][data-date="2026-12-31"]')
    cardJan1 = overlay.locator('[data-calendar-card][data-date="2027-01-01"]')

    assert card29.locator(".calendar-card__text").text_content() == "Кто чаще звал играть?"
    assert card29.locator("[data-calendar-option]").all_text_contents() == ["Юра", "Карина"]
    assert card31.locator(".calendar-card__text").text_content() == (
        "Последний день года. Завтра встретимся. Сильно ждешь?"
    )
    assert card31.locator("[data-calendar-option]").all_text_contents() == ["Да", "Да"]
    assert cardJan1.locator(".calendar-card__text").inner_text().strip() == (
        "С Новым Годом!!!\nНадеюсь этот год будет ещё ярче предыдущего"
    )

    card29.locator("[data-calendar-flip]").click()
    page.wait_for_timeout(650)
    card29.locator('[data-calendar-option="Карина"]').click()
    assert card29.locator('[data-calendar-option="Карина"]').get_attribute("class").endswith("is-wrong")
    assert card29.locator('[data-calendar-option="Юра"]').get_attribute("class").endswith("is-correct")

    card31.locator("[data-calendar-flip]").click()
    cardJan1.locator("[data-calendar-flip]").click()
    page.wait_for_timeout(650)
    yes_buttons = card31.locator("[data-calendar-option]")
    yes_buttons.nth(1).click()
    assert card31.locator(".calendar-option.is-correct").count() == 2
    assert card31.locator(".calendar-option.is-wrong").count() == 0
    assert yes_buttons.nth(0).is_disabled() and yes_buttons.nth(1).is_disabled()

    for card in (card29, card31, cardJan1):
        fit = card.evaluate(
            """(el) => {
                const back = el.querySelector('.calendar-card__back').getBoundingClientRect();
                const opts = el.querySelector('.calendar-options');
                const target = opts || el.querySelector('.calendar-card__text');
                const r = target.getBoundingClientRect();
                return { bottom: r.bottom, backBottom: back.bottom, top: r.top, backTop: back.top };
            }"""
        )
        assert fit["top"] >= fit["backTop"] - 1 and fit["bottom"] <= fit["backBottom"] - 6, (width, fit)

    page.reload()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    card31 = overlay.locator('[data-calendar-card][data-date="2026-12-31"]')
    assert "is-open" in (card31.get_attribute("class") or "")
    assert card31.locator(".calendar-option.is-correct").count() == 2
    assert card31.locator(".calendar-option.is-wrong").count() == 0


def test_calendar_ignores_old_answers_but_keeps_progress(page, live_server):
    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    page.evaluate(
        """() => {
            localStorage.setItem('countdownCalendarOpened', JSON.stringify({'2026-12-25': true, '2026-12-21': true}));
            localStorage.setItem('countdownCalendarAnswers', JSON.stringify({
                '2026-12-25': { choice: 'Больше 700', question: 'Старый вопрос' },
                '2026-12-23': 'Ты',
            }));
            localStorage.setItem('countdownPhotoSaved', '1');
        }"""
    )
    page.reload()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")

    # Opened progress survives, while answers incompatible with new questions/options are dropped.
    assert "is-open" in (
        overlay.locator('[data-calendar-card][data-date="2026-12-21"]').get_attribute("class") or ""
    )
    card25 = overlay.locator('[data-calendar-card][data-date="2026-12-25"]')
    assert "is-open" in (card25.get_attribute("class") or "")
    correct25 = card25.locator('[data-calendar-option="500–700"]')
    assert card25.locator(".calendar-option.is-correct, .calendar-option.is-wrong").count() == 0
    assert not correct25.is_disabled()
    correct25.click()
    assert "is-correct" in (correct25.get_attribute("class") or "")
    assert page.evaluate("localStorage.getItem('countdownPhotoSaved')") == "1"

    card23 = overlay.locator('[data-calendar-card][data-date="2026-12-23"]')
    assert card23.locator(".calendar-option.is-correct, .calendar-option.is-wrong").count() == 0
    card23.click()
    page.wait_for_timeout(600)
    card23.locator('[data-calendar-option="Карина"]').click()
    assert "is-correct" in (
        card23.locator('[data-calendar-option="Карина"]').get_attribute("class") or ""
    )


def test_calendar_completion_and_midnight_unlock(page, live_server):
    route_time(page, "2027-01-01T00:30:00+03:00")
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')
    page.locator("[data-calendar-open]").click()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    last_card = overlay.locator('[data-calendar-card][data-date="2027-01-01"]')
    assert "is-locked" not in (last_card.get_attribute("class") or "")

    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    cards = overlay.locator("[data-calendar-card]")
    final = overlay.locator("[data-calendar-final]")

    assert overlay.locator("[data-calendar-constellation]").count() == 0
    assert final.count() == 0

    for index in range(12):
        cards.nth(index).click()
        page.wait_for_timeout(40)

    last_card = overlay.locator('[data-calendar-card][data-date="2027-01-01"]')
    assert "is-finale" in (last_card.get_attribute("class") or "")
    assert page.locator("[data-calendar-dots] i.is-lit").count() == 12
    assert overlay.locator("[data-calendar-final]").count() == 0
    assert "Все 12 окошек открыты" not in overlay.inner_text()

    page.reload()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert overlay.locator("[data-calendar-constellation]").count() == 0
    assert overlay.locator("[data-calendar-final]").count() == 0
    assert "Все 12 окошек открыты" not in overlay.inner_text()
    assert "is-finale" in (
        overlay.locator('[data-calendar-card][data-date="2027-01-01"]').get_attribute("class") or ""
    )


def test_final_results_plan_and_photo_open(page, live_server):
    page.goto(live_server + "/?preview=final")
    final = page.locator("[data-arrived]")
    final.wait_for(state="visible")
    assert "УРА!" in final.locator(".final__title").inner_text()
    assert final.locator("[data-photo-open]").is_visible()
    assert final.locator("[data-results-open]").is_visible()
    assert "итоги года" in final.locator("[data-results-open]").inner_text().lower()
    assert final.locator("[data-plan-open]").count() == 0

    final.locator("[data-results-open]").click()
    chance = page.locator("[data-results-chance]")
    chance.wait_for(state="visible")
    assert page.url.endswith("#results/chance")
    assert "вероятность начала такого нашего общения" in chance.inner_text().replace("\u00a0", " ")
    assert chance.locator(".chance-card__exact").count() == 0
    assert chance.locator(".chance-card__number").inner_text().replace("\u00a0", " ").strip() == "1 к 175 млн"
    chance.locator("[data-chance-open-results]").click()
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert chance.is_hidden()
    assert picker.locator('[data-results-chapter="valorant"]').is_visible()
    assert picker.locator('[data-results-chapter="communication"]').is_visible()
    assert picker.locator(".yr-picker-choice__desc").count() == 0
    assert picker.locator(".yr-picker-choice__meta").count() == 0
    assert picker.locator(".yr-picker-choice__num").count() == 2
    picker_text = picker.text_content()
    assert "Глава 01" in picker_text
    assert "Глава 02" in picker_text
    assert "Выбери главу" in picker_text
    assert "Можно смотреть по отдельности" not in picker_text
    assert picker.locator("[data-results-picker-plan]").is_hidden()

    picker.locator('[data-results-chapter="valorant"]').click()
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    assert page.url.endswith("#results/valorant")
    dot_count = results.locator("[data-results-dot]").count()
    assert dot_count == 8
    assert f"1 / {dot_count}" in results.locator("[data-results-counter]").inner_text()
    valorant_text = results.text_content().replace("\u00a0", " ")
    assert "625 матчей вместе. Даже пинг не разлучит нас 😉" not in valorant_text
    assert "Твой хайлайт года 🔥" in valorant_text
    assert "Юра" in valorant_text
    assert "Карина" in valorant_text
    assert "мизулина" not in valorant_text.lower()
    assert "YUR0KY" not in valorant_text
    assert results.locator(".yr-badge--valorant").count() >= 1
    assert results.locator(".yr-agent-icon--top").count() == 6
    assert results.locator(".yr-agent-icon--table").count() >= 29

    results.locator("[data-results-next]").click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('2 /')"
    )
    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "(total) => document.querySelector('[data-results-counter]').textContent.trim().startsWith(total + ' /')",
        arg=str(dot_count),
    )

    results.locator("[data-results-close]").click()
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert picker.locator("[data-results-picker-plan]").is_hidden()

    picker.locator('[data-results-chapter="communication"]').click()
    results.wait_for(state="visible")
    assert page.url.endswith("#results/communication")
    dot_count = results.locator("[data-results-dot]").count()
    assert dot_count == 11
    assert f"1 / {dot_count}" in results.locator("[data-results-counter]").inner_text()
    results_text = results.text_content().replace("\u00a0", " ")
    assert "Наш словарь года" in results_text
    assert "Фразы, которые мы придумали за год и, надеюсь, придумаем еще" in results_text
    assert "Мои рофло фразы" in results_text
    assert "Твои рофло фразы" in results_text
    assert "наториальная карта" in results_text
    assert "баб и детка" in results_text
    assert "финальный босс любого обсуждения" not in results_text
    assert "20 482" in results_text
    assert "93 880" in results_text
    assert "суток в голосовом чате" in results_text
    assert "305" in results_text
    assert "Время, проведённое вместе в Discord" in results_text
    assert "Рекорды и привычки" in results_text
    assert "сообщение подряд у тебя. У меня 21" in results_text
    assert "Первое сообщение года тоже твоё" in results_text
    assert "В среднем 76 сообщений в день" in results_text
    assert "166" not in results_text
    assert results.locator(".yr-badge--telegram").count() >= 1
    assert results.locator(".yr-badge--discord").count() >= 1
    stickers_meta = results.locator(".yr-sticker").evaluate_all(
        """nodes => nodes.map(node => ({
            label: node.querySelector('span').textContent,
            count: node.querySelector('small').textContent,
            type: node.getAttribute('data-sticker-type')
        }))"""
    )
    assert stickers_meta == [
        {"label": "Мой топ-1 стикер", "count": "18 раз", "type": "image"},
        {"label": "Твой топ-1 стикер", "count": "43 раза", "type": "video"},
        {"label": "Мой топ-2 стикер", "count": "9 раз", "type": "image"},
        {"label": "Твой топ-2 стикер", "count": "20 раз", "type": "image"},
        {"label": "Мой топ-3 стикер", "count": "9 раз", "type": "video"},
        {"label": "Твой топ-3 стикер", "count": "11 раз", "type": "lottie"},
    ]
    static_imgs = results.locator(".yr-sticker img")
    assert static_imgs.count() == 3
    expected_static_sha = [
        "9aedc5f1896b88de3700cf988604aa2340b5980ddc1649f8e806616cbc06f012",
        "5709ac5d8592ed33248338867295f11844cf0e7c977cefe16cef116dd5fb949c",
        "562fedf6690c560bc7e51180f20fad47c19defe9f0554e066f607dcdaa5f99ae",
    ]
    import hashlib as _hashlib
    for idx, sha in enumerate(expected_static_sha):
        img = static_imgs.nth(idx)
        img.scroll_into_view_if_needed()
        img.evaluate("i => i.decode()")
        src = img.get_attribute("src")
        assert src.startswith("assets/stickers/library/")
        body = page.context.request.get(live_server + "/" + src).body()
        assert _hashlib.sha256(body).hexdigest() == sha
    assert results.locator(".yr-sticker__video").count() == 2
    assert results.locator(".yr-sticker__lottie").count() == 1

    results.locator("[data-results-close]").click()
    picker.wait_for(state="visible")
    assert picker.locator("[data-results-picker-plan]").is_visible()
    picker.locator("[data-results-picker-plan]").click()
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")
    assert "Москва, у нас есть план" in plan.locator(".plan__title").inner_text()
    assert page.url.endswith("#plan")

    plan.locator("[data-plan-back]").click()
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")

    picker.locator("[data-results-picker-close]").click()
    final.wait_for(state="visible")
    assert page.url.endswith("#final")

    final.locator("[data-photo-open]").click()
    page.locator("[data-photo-overlay]").wait_for(state="visible")
    assert page.locator("[data-photo-capture]").is_visible()


def test_valorant_slides_copy_updates(page, live_server):
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    slides = results.locator(".yr-slide")
    assert slides.count() == 8

    cover = slides.nth(0)
    cover_text = cover.text_content().replace("\u00a0", " ")
    assert "625 матчей вместе. Даже пинг не разлучит нас 😉" not in cover_text
    assert "данные на" not in cover_text.lower()
    assert cover.locator(".yr-sub").count() == 0

    totals = slides.nth(2)
    totals_text = totals.text_content().replace("\u00a0", " ")
    assert totals.locator(".yr-big").text_content().strip() == "625"
    assert totals.locator(".yr-label").text_content().strip() == "матчей вместе за 2026 год"
    assert "матчей в одной команде" not in totals_text.lower()
    assert "Юра + Карина" not in totals_text
    assert totals.locator(".yr-sub").count() == 0
    hero_img = totals.locator(".yr-matches-hero img")
    assert hero_img.count() == 1
    hero_img.evaluate("i => i.decode()")
    assert hero_img.get_attribute("src").endswith("assets/valorant-625.jpg")
    assert hero_img.evaluate("i => [i.naturalWidth, i.naturalHeight]") == [736, 992]

    acts = slides.nth(4)
    acts_text = acts.text_content().replace("\u00a0", " ")
    assert acts.locator(".yr-kicker").text_content().strip() == "Количество игр вместе по каждому акту"
    assert "По актам" not in acts_text
    assert "От A1 до A6" in acts_text
    assert acts.locator(".yr-act").count() == 6
    assert "матчей вместе в каждом акте" not in acts_text.lower()
    assert acts.locator(".yr-sub").count() == 0


def test_valorant_winrate_slide(page, live_server):
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    slide = results.locator(".yr-slide").nth(3)

    assert slide.get_attribute("aria-label") == "Наш винрейт"
    assert slide.locator(".yr-kicker").text_content().strip() == "Наш винрейт"
    assert "Счёт совместных игр" not in slide.text_content()

    card = slide.locator(".yr-winrate")
    assert card.is_visible()
    card_style = card.evaluate(
        "node => { const s = getComputedStyle(node); return { radius: s.borderTopLeftRadius, border: parseFloat(s.borderTopWidth) }; }"
    )
    assert card_style["radius"] == "18px"
    assert card_style["border"] >= 1
    assert card.locator(".yr-winrate__layout").count() == 1
    assert card.locator(".yr-winrate__layout").evaluate(
        "node => getComputedStyle(node).gridTemplateColumns.split(' ').length"
    ) == 2

    score = slide.locator(".yr-winrate__score")
    assert score.text_content().strip() == "56%"
    assert score.evaluate("node => getComputedStyle(node).color") == "rgb(112, 83, 132)"

    bar = slide.locator(".yr-scorebar")
    assert bar.locator("span").count() == 3
    classes = bar.locator("span").evaluate_all("nodes => nodes.map(n => n.className)")
    assert classes == ["yr-scorebar__w", "yr-scorebar__d", "yr-scorebar__l"]
    boxes = bar.locator("span").evaluate_all(
        "nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; })"
    )
    assert boxes[0]["left"] < boxes[1]["left"] < boxes[2]["left"]
    assert boxes[0]["right"] <= boxes[1]["right"] <= boxes[2]["right"]
    assert boxes[0]["width"] > boxes[2]["width"] > boxes[1]["width"] > 0
    assert bar.locator(".yr-scorebar__d").evaluate("node => getComputedStyle(node).backgroundColor") == "rgb(241, 215, 136)"
    assert bar.locator(".yr-scorebar__w").evaluate("node => getComputedStyle(node).backgroundColor") == "rgb(185, 162, 220)"
    assert bar.locator(".yr-scorebar__l").evaluate("node => getComputedStyle(node).backgroundColor") == "rgb(239, 173, 194)"

    pills = slide.locator(".yr-scorepill")
    assert pills.count() == 3
    assert pills.nth(0).evaluate("node => getComputedStyle(node).borderTopLeftRadius") == "0px"
    assert [pills.nth(i).text_content().strip() for i in range(3)] == [
        "344 побед",
        "14 ничьих",
        "267 поражений",
    ]
    assert pills.nth(0).locator("strong").evaluate("node => getComputedStyle(node).color") == "rgb(112, 83, 132)"
    assert pills.nth(1).locator("strong").evaluate("node => getComputedStyle(node).color") == "rgb(53, 42, 58)"
    assert pills.nth(2).locator("strong").evaluate("node => getComputedStyle(node).color") == "rgb(152, 76, 92)"


def test_results_summary_unlock_and_navigation(page, live_server):
    page.goto(live_server + "/?preview=results")
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    assert picker.locator("[data-results-picker-summary]").is_hidden()
    assert picker.locator("[data-results-picker-plan]").is_hidden()

    # Direct summary route before both chapters are seen falls back to the picker.
    page.goto(live_server + "/?preview=results#results/summary")
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    page.wait_for_function("() => window.location.hash === '#results'")
    assert page.locator("[data-results-summary]").is_hidden()

    picker.locator('[data-results-chapter="valorant"]').click()
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('8 /')"
    )
    assert results.locator("[data-results-summary-cta]").is_hidden()

    results.locator("[data-results-close]").click()
    picker.wait_for(state="visible")
    picker.locator('[data-results-chapter="communication"]').click()
    results.wait_for(state="visible")
    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('9 /')"
    )
    cta = results.locator("[data-results-summary-cta]")
    cta.wait_for(state="visible")
    cta.locator("[data-results-summary-open]").click()
    thanks = page.locator("[data-results-thanks]")
    thanks.wait_for(state="visible")
    assert page.url.endswith("#results/thanks")
    assert "Ты точно ярче звёзд — с тобой я год прошёл, сияя." in thanks.inner_text()
    assert "Я верю — встреча наша станет новою главой." in thanks.inner_text()
    assert "Спасибо, что сделала этот год" not in thanks.inner_text()
    thanks.locator("[data-thanks-open-summary]").click()

    summary = page.locator("[data-results-summary]")
    summary.wait_for(state="visible")
    assert page.url.endswith("#results/summary")
    preview = summary.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    assert preview.evaluate("img => [img.naturalWidth, img.naturalHeight]") == [1080, 1920]
    assert summary.locator(".yr-summary__title").text_content().strip() == "Сводка года"
    assert summary.locator("[data-summary-share]").count() == 0
    assert summary.locator("[data-summary-download]").text_content().strip() == "Скачать PNG"
    assert summary.locator("[data-summary-error]").is_hidden()

    summary.locator("[data-summary-back]").click()
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert summary.is_hidden()
    assert picker.locator("[data-results-picker-summary]").is_visible()
    assert picker.locator("[data-results-picker-plan]").is_visible()

    picker.locator("[data-results-picker-summary]").click()
    thanks = page.locator("[data-results-thanks]")
    thanks.wait_for(state="visible")
    thanks.locator("[data-thanks-open-summary]").click()
    summary.wait_for(state="visible")
    assert page.url.endswith("#results/summary")

    page.reload()
    summary = page.locator("[data-results-summary]")
    summary.wait_for(state="visible")
    assert page.url.endswith("#results/summary")
    summary.locator("[data-summary-preview]").wait_for(state="visible")

    page.keyboard.press("Escape")
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert summary.is_hidden()


def test_results_summary_poster_palette_and_illustration(page, live_server):
    page.add_init_script(
        """{
            window.__summaryText = [];
            window.__summaryImages = [];
            const fillText = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
                window.__summaryText.push({text: String(text), color: this.fillStyle});
                return fillText.call(this, text, ...args);
            };
            const drawImage = CanvasRenderingContext2D.prototype.drawImage;
            CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
                window.__summaryImages.push(image.currentSrc || image.src || '');
                return drawImage.call(this, image, ...args);
            };
        }"""
    )
    page.goto(live_server + "/?preview=results-summary")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    page.wait_for_function("() => document.querySelector('[data-summary-preview]').naturalWidth === 1080")

    drawn_text = page.evaluate("window.__summaryText")
    assert "у меня Jett · у тебя Sage" in {item["text"] for item in drawn_text}
    winrate = next(item for item in drawn_text if item["text"] == "56%")
    assert winrate["color"] == "#c2a4d8"
    matches = next(item for item in drawn_text if item["text"] == "625")
    assert matches["color"] == "#fffaf7"
    year = next(item for item in drawn_text if item["text"] == "2026")
    assert year["color"] == "#705384"
    assert all(item["color"] != "#386c50" for item in drawn_text)
    assert any(src.endswith("assets/agents-duo.jpg") for src in page.evaluate("window.__summaryImages"))


def _install_summary_observer(page):
    page.add_init_script(
        """{
            window.__summaryRects = [];
            window.__summaryTextOps = [];
            window.__summaryImageOps = [];
            const fillRect = CanvasRenderingContext2D.prototype.fillRect;
            CanvasRenderingContext2D.prototype.fillRect = function (...args) {
                window.__summaryRects.push({color: this.fillStyle, args: args});
                return fillRect.apply(this, args);
            };
            const fillText = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
                window.__summaryTextOps.push({text: String(text), color: this.fillStyle});
                return fillText.call(this, text, ...args);
            };
            const drawImage = CanvasRenderingContext2D.prototype.drawImage;
            CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
                window.__summaryImageOps.push(image.currentSrc || image.src || '');
                return drawImage.call(this, image, ...args);
            };
        }"""
    )


def test_summary_dark_palette_draws_real_canvas(page, live_server):
    page.add_init_script("localStorage.setItem('countdownTheme', 'dark');")
    _install_summary_observer(page)
    page.goto(live_server + "/?preview=results-summary")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    page.wait_for_function("() => document.querySelector('[data-summary-preview]').naturalWidth === 1080")

    backgrounds = page.evaluate(
        "window.__summaryRects.filter(op => op.args[0] === 0 && op.args[1] === 0 && op.args[2] === 1080 && op.args[3] === 1920)"
    )
    assert backgrounds[-1]["color"] == "#17131d"
    text = page.evaluate("window.__summaryTextOps")
    assert next(item for item in text if item["text"] == "Наши итоги")["color"] == "#f2eaf4"
    assert next(item for item in text if item["text"] == "56%")["color"] == "#c2a4d8"
    assert any(src.endswith("assets/agents-duo.jpg") for src in page.evaluate("window.__summaryImageOps"))


def test_summary_regenerates_when_theme_changes(page, live_server):
    page.set_default_timeout(5000)
    _install_summary_observer(page)
    page.goto(live_server + "/?preview=results-summary")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    first_url = preview.get_attribute("src")
    assert page.evaluate("window.__summaryRects[0].color") == "#eee6f2"

    page.keyboard.press("Escape")
    page.locator("[data-results-picker]").wait_for(state="visible")
    page.keyboard.press("Escape")
    page.locator("[data-arrived]").wait_for(state="visible")
    page.get_by_role("button", name="Включить тёмную тему").click()
    page.evaluate("window.location.hash = '#results/summary'")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    page.wait_for_function(
        "oldUrl => document.querySelector('[data-summary-preview]').src !== oldUrl",
        arg=first_url,
    )
    assert preview.get_attribute("src") != first_url
    assert page.evaluate(
        "window.__summaryRects.filter(op => op.args[0] === 0 && op.args[1] === 0 && op.args[2] === 1080 && op.args[3] === 1920).at(-1).color"
    ) == "#17131d"


def test_results_summary_download_only(page, live_server):
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(live_server + "/?preview=results-summary")
    summary = page.locator("[data-results-summary]")
    summary.wait_for(state="visible")
    preview = summary.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    assert page.url.endswith("#results/summary")

    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1
    box = preview.bounding_box()
    assert box is not None and box["width"] > 0 and box["height"] > 0
    assert box["x"] >= 0 and box["x"] + box["width"] <= 391
    assert box["y"] >= 0 and box["y"] + box["height"] <= 845
    assert summary.locator("[data-summary-share]").count() == 0
    assert summary.locator(".yr-summary__actions button").count() == 1
    assert summary.locator("[data-summary-download]").is_visible()

    with page.expect_download() as download_info:
        summary.locator("[data-summary-download]").click()
    download = download_info.value
    assert download.suggested_filename == "nashi-itogi-2026.png"
    with open(download.path(), "rb") as handle:
        data = handle.read()
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    assert struct.unpack(">II", data[16:24]) == (1080, 1920)


def test_results_summary_error_state(page, live_server):
    page.add_init_script("HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };")
    page.goto(live_server + "/?preview=results-summary")
    summary = page.locator("[data-results-summary]")
    summary.wait_for(state="visible")
    error = summary.locator("[data-summary-error]")
    error.wait_for(state="visible")
    assert "Не получилось собрать картинку" in error.text_content()
    assert summary.locator("[data-summary-preview]").is_hidden()
    assert not summary.locator("[data-summary-download]").is_disabled()
    summary.locator("[data-summary-download]").click()
    page.wait_for_timeout(200)
    assert error.is_visible()
    assert not summary.locator("[data-summary-download]").is_disabled()


def test_photo_retake(page, live_server, test_png):
    page.goto(live_server + "/?preview=photo")
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")

    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")
    assert page.locator("[data-photo-retake]").is_visible()
    assert page.locator("[data-photo-save]").is_visible()
    assert page.locator("[data-photo-capture]").is_hidden()

    page.locator("[data-photo-retake]").click()
    page.locator("[data-photo-preview]").wait_for(state="hidden")
    assert page.locator("[data-photo-capture]").is_visible()


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_photo_booth_tape_straddles_frame_top(page, live_server, test_png, theme):
    page.set_viewport_size({"width": 373, "height": 846})
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    page.goto(live_server + "/?preview=photo")
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")
    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")
    page.evaluate("() => document.fonts.ready")

    m = overlay.locator(".polaroid").evaluate(
        """(card) => {
            const tape = card.querySelector('.tape');
            const frame = card.querySelector('.polaroid__frame');
            const tapeH = tape.offsetHeight;
            const center = tape.offsetTop;
            const tr = tape.getBoundingClientRect();
            const fr = frame.getBoundingClientRect();
            return {
                tapeOffsetTop: tape.offsetTop,
                frameOffsetTop: frame.offsetTop,
                sameParent: tape.offsetParent === card && frame.offsetParent === card,
                center, tapeH,
                visualTop: center - tapeH / 2,
                visualBottom: center + tapeH / 2,
                zTape: parseFloat(getComputedStyle(tape).zIndex) || 0,
                zFrame: parseFloat(getComputedStyle(frame).zIndex) || 0,
                transform: getComputedStyle(tape).transform,
                visible: getComputedStyle(tape).display !== 'none'
            };
        }"""
    )
    assert m["visible"] and m["sameParent"], m
    assert m["frameOffsetTop"] == pytest.approx(11, abs=0.5), m
    assert abs(m["center"] - m["frameOffsetTop"]) <= 1, m
    assert m["visualTop"] >= 0, m
    assert m["visualTop"] < m["frameOffsetTop"] - 8, m
    assert m["visualBottom"] > m["frameOffsetTop"] + 8, m
    assert m["zTape"] > m["zFrame"], m
    assert "matrix" in m["transform"]


def test_photo_save_meeting_time_and_gallery(page, live_server, test_png):
    _, expected_time = create_meeting(page, live_server)
    page.goto(live_server + "/?preview=photo")
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")
    page.wait_for_function(
        "(t) => { const el = document.querySelector('[data-photo-time]'); return !!el && el.textContent.includes(t); }",
        arg=expected_time,
    )

    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")
    assert page.locator("[data-photo-time]").inner_text().strip() == "Встретились в " + expected_time
    page.locator("[data-photo-save]").click()
    assert page.locator("[data-photo-code-wrap]").count() == 0
    page.wait_for_function(
        "document.querySelector('[data-photo-hint]').textContent.includes('Сохранено в галерею')"
    )

    caption = page.locator("[data-photo-time]").inner_text().strip()
    assert caption == "Встретились в " + expected_time
    assert page.locator("[data-photo-save]").is_disabled()
    assert "сохранено" in page.locator("[data-photo-save]").inner_text().lower()

    page.locator("[data-gallery-open]").click()
    gallery = page.locator("[data-gallery-overlay]")
    gallery.wait_for(state="visible")
    card = gallery.locator(".gallery-card")
    card.wait_for(state="visible")
    assert gallery.locator(".gallery-card").count() == 1
    assert (
        gallery.locator("[data-gallery-first]").inner_text().strip()
        == "Встретились в " + expected_time + " МСК"
    )
    assert card.locator("strong").inner_text().strip() == "Встретились в " + expected_time
    dims = page.wait_for_function(
        "() => { const img = document.querySelector('.gallery-card__media img'); return img && img.src.startsWith('blob:') && img.naturalWidth ? {w: img.naturalWidth, h: img.naturalHeight} : null; }"
    ).json_value()
    assert dims == {"w": 1080, "h": 1440}

    page.once("dialog", lambda dialog: dialog.accept())
    card.locator(".gallery-card__delete").click()
    page.wait_for_function("document.querySelectorAll('.gallery-card').length === 0")
    gallery.locator("[data-gallery-empty]").wait_for(state="visible")


def test_photo_persists_after_close_reopen_and_reload(page, live_server, test_png):
    create_meeting(page, live_server)
    page.goto(live_server + "/?preview=photo")
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")

    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")
    page.locator("[data-photo-save]").click()
    page.wait_for_function(
        "document.querySelector('[data-photo-hint]').textContent.includes('Сохранено в галерею')"
    )

    overlay.locator("button[data-overlay-close]").click()
    overlay.wait_for(state="hidden")
    page.locator("[data-photo-open]").click()
    overlay.wait_for(state="visible")
    page.locator("[data-photo-preview]").wait_for(state="visible")
    assert page.locator("[data-photo-save]").is_disabled()

    page.reload()
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")
    page.locator("[data-photo-preview]").wait_for(state="visible")
    assert page.locator("[data-photo-save]").is_disabled()
    assert "сохранено" in page.locator("[data-photo-save]").inner_text().lower()


def test_theme_follows_system_and_persists_manual_choice(page, live_server):
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/")
    html = page.locator("html")
    assert html.get_attribute("data-theme") == "dark"
    assert page.locator('meta[name="theme-color"]').get_attribute("content") == "#17131d"

    page.get_by_role("button", name="Включить светлую тему").click()
    assert html.get_attribute("data-theme") == "light"
    assert page.locator('meta[name="theme-color"]').get_attribute("content") == "#eee6f2"
    assert page.evaluate("localStorage.getItem('countdownTheme')") == "light"
    page.reload()
    assert page.locator("html").get_attribute("data-theme") == "light"

    page.get_by_role("button", name="Включить тёмную тему").click()
    assert page.locator("html").get_attribute("data-theme") == "dark"
    assert page.evaluate("localStorage.getItem('countdownTheme')") == "dark"
    page.reload()
    assert page.locator("html").get_attribute("data-theme") == "dark"


def test_theme_system_changes_stop_after_manual_choice(page, live_server):
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/")
    assert page.locator("html").get_attribute("data-theme") == "dark"

    page.emulate_media(color_scheme="light")
    page.wait_for_function("() => document.documentElement.dataset.theme === 'light'")
    page.emulate_media(color_scheme="dark")
    page.wait_for_function("() => document.documentElement.dataset.theme === 'dark'")

    page.get_by_role("button", name="Включить светлую тему").click()
    assert page.locator("html").get_attribute("data-theme") == "light"
    page.emulate_media(color_scheme="light")
    page.emulate_media(color_scheme="dark")
    page.wait_for_timeout(100)
    assert page.locator("html").get_attribute("data-theme") == "light"


def test_theme_recovers_from_invalid_saved_value(page, live_server):
    page.add_init_script("localStorage.setItem('countdownTheme', 'blue');")
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/")
    assert page.locator("html").get_attribute("data-theme") == "dark"

    page.get_by_role("button", name="Включить светлую тему").click()
    assert page.locator("html").get_attribute("data-theme") == "light"
    assert page.evaluate("localStorage.getItem('countdownTheme')") == "light"


def test_theme_storage_failure_does_not_break_toggle(page, live_server):
    page.add_init_script(
        """{
            const originalGet = Storage.prototype.getItem;
            const originalSet = Storage.prototype.setItem;
            Storage.prototype.getItem = function (key) {
                if (key === 'countdownTheme') throw new DOMException('Unavailable', 'SecurityError');
                return originalGet.call(this, key);
            };
            Storage.prototype.setItem = function (key, value) {
                if (key === 'countdownTheme') throw new DOMException('Unavailable', 'SecurityError');
                return originalSet.call(this, key, value);
            };
        }"""
    )
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/")
    assert page.locator("html").get_attribute("data-theme") == "dark"
    page.get_by_role("button", name="Включить светлую тему").click()
    assert page.locator("html").get_attribute("data-theme") == "light"
    page.get_by_role("button", name="Включить тёмную тему").click()
    assert page.locator("html").get_attribute("data-theme") == "dark"


def _css(locator, property_name="backgroundColor"):
    return locator.first.evaluate(
        "(element, property) => getComputedStyle(element)[property]", property_name
    )


def _luminance(color):
    values = [float(value) / 255 for value in re.findall(r"[\d.]+", color)[:3]]
    linear = [value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in values]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def _contrast(first, second):
    high, low = sorted((_luminance(first), _luminance(second)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def test_dark_theme_surfaces_across_application(page, live_server):
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/")
    assert _css(page.locator("html")) == "rgb(23, 19, 29)"
    assert _css(page.locator("body")) == "rgb(23, 19, 29)"
    assert _css(page.locator(".panel")) == "rgb(36, 31, 43)"
    assert _css(page.locator(".today-card")) == "rgb(67, 44, 59)"
    assert _css(page.locator(".home-note")) == "rgb(48, 59, 55)"
    assert _css(page.locator(".home-note"), "color") == "rgb(209, 227, 215)"
    assert _css(page.locator(".button--green")) == "rgb(48, 59, 55)"
    assert _css(page.locator(".button--green"), "color") == "rgb(209, 227, 215)"

    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert _css(overlay.locator(".sheet")) == "rgb(36, 31, 43)"
    card25 = overlay.locator('[data-date="2026-12-25"]')
    card25.click()
    assert _css(card25.locator(".calendar-card__back")) == "rgb(67, 44, 59)"
    card25.locator('[data-calendar-option="500–700"]').click()
    assert _css(card25.locator(".calendar-option.is-correct")) == "rgb(38, 57, 46)"
    assert _css(card25.locator(".calendar-option.is-correct"), "color") == "rgb(139, 198, 164)"
    card23 = overlay.locator('[data-date="2026-12-23"]')
    card23.click()
    card23.locator('[data-calendar-option="Юра"]').click()
    assert _css(card23.locator(".calendar-option.is-wrong")) == "rgb(69, 43, 52)"

    page.goto(live_server + "/#plan")
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")
    plan.locator('[data-plan-favorite="dacquoise"]').click()
    favorite = plan.locator('[data-plan-item="dacquoise"]')
    page.wait_for_function(
        "() => getComputedStyle(document.querySelector('[data-plan-item=\"dacquoise\"] [data-plan-favorite]')).backgroundColor === 'rgb(48, 59, 55)'"
    )
    assert _css(favorite.locator("[data-plan-favorite]")) == "rgb(48, 59, 55)"
    assert _css(plan.locator(".spb-plan__head > strong")) == "rgb(48, 59, 55)"
    assert _css(plan.locator(".spb-plan__head > strong"), "color") == "rgb(209, 227, 215)"

    page.goto(live_server + "/?preview=final")
    primary = page.locator(".final [data-photo-open]")
    primary.wait_for(state="visible")
    assert _css(primary) == "rgb(194, 164, 216)"
    assert _css(primary, "color") == "rgb(36, 26, 43)"

    page.goto(live_server + "/?preview=results-valorant")
    page.locator("[data-results]").wait_for(state="visible")
    assert _css(page.locator(".yr-winrate__layout")) == "rgb(52, 42, 65)"
    page.goto(live_server + "/?preview=results-thanks")
    page.locator("[data-results-thanks]").wait_for(state="visible")
    assert _css(page.locator(".thanks-card")) == "rgb(36, 31, 43)"
    page.goto(live_server + "/?preview=results-summary")
    page.locator("[data-results-summary]").wait_for(state="visible")
    assert _css(page.locator("[data-results-summary]")) == "rgb(23, 19, 29)"

    page.goto(live_server + "/?preview=photo")
    photo = page.locator("[data-photo-overlay]")
    photo.wait_for(state="visible")
    assert _css(photo.locator(".photo-sheet")) == "rgb(36, 31, 43)"
    assert _css(photo.locator(".polaroid")) == "rgb(43, 36, 51)"
    assert photo.locator("[data-photo-code-wrap]").count() == 0
    assert photo.locator("[data-gallery-code-wrap]").count() == 0

    page.goto(live_server + "/?preview=photo")
    page.locator("[data-photo-overlay]").wait_for(state="visible")
    page.locator("[data-gallery-open]").click()
    gallery = page.locator("[data-gallery-overlay]")
    gallery.wait_for(state="visible")
    assert _css(gallery.locator(".gallery-sheet")) == "rgb(36, 31, 43)"


def test_dark_theme_contrast_on_core_controls(page, live_server):
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/")
    assert _css(page.locator(".panel")) == "rgb(36, 31, 43)"
    pairs = [
        (page.locator(".live-title"), page.locator(".panel"), 4.5),
        (page.locator(".live__date"), page.locator(".panel"), 4.5),
        (page.locator(".button--green"), page.locator(".button--green"), 4.5),
        (page.locator(".today-card"), page.locator(".today-card"), 4.5),
        (page.locator(".today-card__date"), page.locator(".today-card"), 4.5),
        (page.locator("[data-theme-toggle]"), page.locator("[data-theme-toggle]"), 3),
    ]
    for foreground, background, minimum in pairs:
        assert _contrast(_css(foreground, "color"), _css(background)) >= minimum

    toggle = page.locator("[data-theme-toggle]")
    toggle.focus()
    assert _contrast(_css(toggle, "outlineColor"), _css(page.locator("html"))) >= 3

    page.goto(live_server + "/?preview=final")
    primary = page.locator(".final [data-photo-open]")
    primary.wait_for(state="visible")
    assert _contrast(_css(primary, "color"), _css(primary)) >= 4.5


@pytest.mark.parametrize("width", [390, 414])
def test_dark_theme_mobile_routes_have_no_horizontal_overflow(page, live_server, width):
    page.set_viewport_size({"width": width, "height": 896})
    page.emulate_media(color_scheme="dark")
    for route in ("/", "/#plan", "/?preview=results", "/?preview=calendar&calendar=all"):
        page.goto(live_server + route)
        assert page.locator("html").get_attribute("data-theme") == "dark"
        assert _css(page.locator("body")) == "rgb(23, 19, 29)"
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), route


def test_stage_tools_reset_and_restore(page, live_server):
    page.goto(live_server + "/")
    page.locator("[data-stage-tools]").wait_for(state="visible")
    assert page.locator("[data-meeting-button]").is_disabled()

    page.locator("[data-stage-reset]").click()
    page.wait_for_function(
        "() => { const b = document.querySelector('[data-meeting-button]'); return !!b && !b.disabled; }"
    )
    assert page.locator('[data-unit="seconds"]').inner_text().strip() == "00"

    page.locator("[data-meeting-button]").click()
    page.locator("[data-arrived]").wait_for(state="visible")
    page.locator("[data-meeting-actual]").wait_for(state="visible")

    page.locator("[data-stage-restore]").click()
    page.wait_for_function(
        "() => { const s = document.querySelector('[data-stage-status]'); const b = document.querySelector('[data-meeting-button]'); return !!s && s.innerText.toLowerCase().includes('обычный') && !!b && b.disabled; }"
    )
    assert "обычный" in page.locator("[data-stage-status]").inner_text().lower()


def test_meeting_final_persists_on_reload_and_root(page, live_server):
    page.goto(live_server + "/")
    page.locator("[data-stage-reset]").click()
    page.wait_for_function(
        "() => { const b = document.querySelector('[data-meeting-button]'); return !!b && !b.disabled; }"
    )
    page.locator("[data-meeting-button]").click()
    page.locator("[data-arrived]").wait_for(state="visible")
    assert page.url.endswith("#final")

    page.reload()
    page.locator("[data-arrived]").wait_for(state="visible")
    page.locator("[data-countdown]").wait_for(state="hidden")
    assert page.url.endswith("#final")

    page.goto(live_server + "/")
    page.locator("[data-arrived]").wait_for(state="visible")
    page.locator("[data-countdown]").wait_for(state="hidden")
    assert page.url.endswith("#final")


@pytest.mark.parametrize("width", [360, 373, 390, 1440])
def test_final_path_duration_until_meeting_click(page, live_server, width):
    meeting_iso = "2027-01-01T06:05:42+03:00"
    meeting_epoch = datetime.fromisoformat(meeting_iso).timestamp()

    saved = {"epoch": None}

    def meeting_handler(route):
        if route.request.method == "POST":
            saved["epoch"] = meeting_epoch
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({"epoch": saved["epoch"]}),
        )

    route_time(page, meeting_iso)
    page.route("**/api/meeting", meeting_handler)
    page.set_viewport_size({"width": width, "height": 900 if width == 1440 else 846})
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')
    page.wait_for_function(
        "() => { const b = document.querySelector('[data-meeting-button]'); return !!b && !b.disabled; }"
    )
    page.locator("[data-meeting-button]").click()
    page.locator("[data-arrived]").wait_for(state="visible")
    page.wait_for_timeout(120)

    path = page.locator(".final__path")
    expected = "10 мес 15 дн 6 ч 10 мин 42 с"
    assert path.locator("[data-path-label]").inner_text().strip() == "Весь путь занял"
    got = path.locator("[data-path-duration]").inner_text().replace("\u00a0", " ").strip()
    assert got == expected, got
    assert "100%" not in path.locator(".expectation__top").inner_text()
    pct = path.locator("[data-path-percent]")
    assert pct.inner_text().strip() == "100%"
    assert pct.is_visible()
    assert "Весь путь занял" in (path.get_attribute("aria-label") or "")
    assert path.locator(".expectation__fill").is_visible()

    center_check = path.evaluate(
        """(el) => {
            const tr = el.querySelector('.expectation__track').getBoundingClientRect();
            const pr = el.querySelector('[data-path-percent]').getBoundingClientRect();
            return { pctCenter: (pr.left + pr.right) / 2, barCenter: (tr.left + tr.right) / 2, pctTop: pr.top, barBottom: tr.bottom };
        }"""
    )
    assert abs(center_check["pctCenter"] - center_check["barCenter"]) <= 1.5, center_check
    assert center_check["pctTop"] >= center_check["barBottom"] + 2, center_check

    page.wait_for_timeout(1200)
    assert path.locator("[data-path-duration]").inner_text().replace("\u00a0", " ").strip() == expected

    fit = path.evaluate(
        """(el) => {
            const er = el.getBoundingClientRect();
            const label = el.querySelector('[data-path-label]').getBoundingClientRect();
            const val = el.querySelector('[data-path-duration]').getBoundingClientRect();
            const overlapX = Math.min(label.right, val.right) - Math.max(label.left, val.left);
            const overlapY = Math.min(label.bottom, val.bottom) - Math.max(label.top, val.top);
            return {
                elL: er.left, elR: er.right, valL: val.left, valR: val.right,
                overlap: overlapX > 1 && overlapY > 1,
                docOverflow: document.documentElement.scrollWidth - window.innerWidth
            };
        }"""
    )
    assert fit["valL"] >= fit["elL"] - 2 and fit["valR"] <= fit["elR"] + 2, fit
    assert not fit["overlap"], fit
    assert fit["docOverflow"] <= 1, fit

    page.reload()
    page.locator("[data-arrived]").wait_for(state="visible")
    page.wait_for_function(
        "() => document.querySelector('[data-path-duration]').textContent.includes('10')"
    )
    reloaded = page.locator("[data-path-duration]").inner_text().replace("\u00a0", " ").strip()
    assert reloaded == expected, reloaded


def test_plan_route_persists_on_reload(page, live_server):
    create_meeting(page, live_server)
    page.goto(live_server + "/#plan")
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")
    assert page.locator("[data-arrived]").is_hidden()
    assert page.url.endswith("#plan")

    page.reload()
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")
    assert page.locator("[data-arrived]").is_hidden()
    assert page.url.endswith("#plan")

    plan.locator("[data-plan-back]").click()
    page.locator("[data-arrived]").wait_for(state="visible")
    assert page.url.endswith("#final")


def test_results_route_persists_on_reload(page, live_server):
    create_meeting(page, live_server)
    page.goto(live_server + "/")
    final = page.locator("[data-arrived]")
    final.wait_for(state="visible")

    final.locator("[data-results-open]").click()
    chance = page.locator("[data-results-chance]")
    chance.wait_for(state="visible")
    assert page.url.endswith("#results/chance")

    page.reload()
    chance = page.locator("[data-results-chance]")
    chance.wait_for(state="visible")
    assert page.locator("[data-arrived]").is_hidden()
    assert page.url.endswith("#results/chance")

    chance.locator("[data-chance-open-results]").click()
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")

    page.reload()
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    assert page.locator("[data-arrived]").is_hidden()
    assert page.url.endswith("#results")

    picker.locator('[data-results-chapter="valorant"]').click()
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    assert page.url.endswith("#results/valorant")
    assert "625" in results.inner_text()

    page.reload()
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    assert page.locator("[data-arrived]").is_hidden()
    assert page.url.endswith("#results/valorant")
    assert page.locator("[data-results-dot]").count() == 8

    page.keyboard.press("Escape")
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert results.is_hidden()

    page.keyboard.press("Escape")
    page.locator("[data-arrived]").wait_for(state="visible")
    assert page.url.endswith("#final")


def test_photo_and_gallery_routes_persist_on_reload(page, live_server):
    create_meeting(page, live_server)
    page.goto(live_server + "/")
    final = page.locator("[data-arrived]")
    final.wait_for(state="visible")

    final.locator("[data-photo-open]").click()
    photo = page.locator("[data-photo-overlay]")
    photo.wait_for(state="visible")
    assert page.url.endswith("#photo")

    page.reload()
    photo = page.locator("[data-photo-overlay]")
    photo.wait_for(state="visible")
    assert page.locator("[data-photo-capture]").is_visible()
    assert page.url.endswith("#photo")

    page.locator("[data-gallery-open]").click()
    gallery = page.locator("[data-gallery-overlay]")
    gallery.wait_for(state="visible")
    assert page.url.endswith("#gallery")

    page.reload()
    gallery = page.locator("[data-gallery-overlay]")
    gallery.wait_for(state="visible")
    assert page.url.endswith("#gallery")

    gallery.locator("button[data-overlay-close]").click()
    photo = page.locator("[data-photo-overlay]")
    photo.wait_for(state="visible")
    assert page.url.endswith("#photo")

    photo.locator("button[data-overlay-close]").click()
    page.locator("[data-arrived]").wait_for(state="visible")
    assert page.url.endswith("#final")
    page.reload()
    page.locator("[data-arrived]").wait_for(state="visible")
    assert page.locator("[data-photo-overlay]").is_hidden()


def test_calendar_route_persists_on_reload(page, live_server):
    route_time(page, "2026-12-22T12:00:00+03:00")
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')

    page.locator("[data-calendar-open]").click()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert page.url.endswith("#calendar")

    page.reload()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    assert page.url.endswith("#calendar")

    overlay.locator("button[data-overlay-close]").click()
    overlay.wait_for(state="hidden")
    assert page.url == live_server + "/"


def test_photo_route_before_meeting_is_ignored(page, live_server):
    route_time(page, "2026-12-22T12:00:00+03:00")
    page.goto(live_server + "/#photo")
    page.wait_for_selector('html[data-time-source="server"]')
    page.wait_for_function(
        "() => !document.querySelector('[data-photo-overlay]') || document.querySelector('[data-photo-overlay]').hidden"
    )
    page.locator(".calendar-banner").wait_for(state="visible")
    page.locator("[data-meeting-button]").wait_for(state="hidden")
    page.wait_for_function("() => window.location.hash === ''")


def test_results_route_before_meeting_is_ignored(page, live_server):
    route_time(page, "2026-12-22T12:00:00+03:00")
    for hash_value in ("#results", "#results/chance", "#results/valorant", "#results/communication", "#results/thanks", "#results/summary"):
        page.goto(live_server + "/" + hash_value)
        page.wait_for_selector('html[data-time-source="server"]')
        page.locator(".calendar-banner").wait_for(state="visible")
        page.locator("[data-meeting-button]").wait_for(state="hidden")
        assert page.locator("[data-results]").is_hidden()
        assert page.locator("[data-results-chance]").is_hidden()
        assert page.locator("[data-results-picker]").is_hidden()
        page.wait_for_function("() => window.location.hash === ''")


def _jump_highlight_slide(results, page, index):
    results.locator("[data-results-dot]").nth(index).click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('" + str(index + 1) + " /')"
    )
    page.wait_for_function(
        "target => { const track = document.querySelector('[data-results-track]'); return Math.abs(track.scrollLeft - target * track.clientWidth) < 2; }",
        arg=index,
    )
    page.wait_for_function(
        "() => ['first', 'choice'].includes(document.querySelector('[data-results] [data-highlight-root]').getAttribute('data-highlight-mode'))"
    )


def test_valorant_highlight_flow(page, live_server):
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    assert results.locator("[data-results-dot]").count() == 8

    _jump_highlight_slide(results, page, 7)
    joke_item = results.locator('[data-highlight-item="joke"]')
    real_item = results.locator('[data-highlight-item="real"]')
    transition = results.locator("[data-highlight-transition]")
    skip = results.locator("[data-highlight-skip]")
    joke_item.wait_for(state="visible")
    assert real_item.is_hidden()
    assert transition.is_hidden()
    assert skip.is_visible()

    # Skip the joke video, watch only the real one: both are not considered watched.
    skip.click()
    transition.wait_for(state="visible")
    real_item.wait_for(state="visible")
    assert joke_item.is_hidden()
    assert skip.is_hidden()
    page.evaluate(
        "document.querySelector('[data-highlight-video=\"real\"]').dispatchEvent(new Event('ended'))"
    )
    assert page.evaluate("localStorage.getItem('countdownValorantHighlightWatched')") is None

    # Leaving before both videos ended resets the slide to the first stage.
    _jump_highlight_slide(results, page, 0)
    _jump_highlight_slide(results, page, 7)
    joke_item.wait_for(state="visible")
    assert real_item.is_hidden()

    # Both videos watched: remember it, and on return show both players.
    page.evaluate(
        "document.querySelector('[data-highlight-video=\"joke\"]').dispatchEvent(new Event('ended'))"
    )
    transition.wait_for(state="visible")
    real_item.wait_for(state="visible")
    assert joke_item.is_hidden()
    page.evaluate(
        "document.querySelector('[data-highlight-video=\"real\"]').dispatchEvent(new Event('ended'))"
    )
    assert page.evaluate("localStorage.getItem('countdownValorantHighlightWatched')") == "1"

    _jump_highlight_slide(results, page, 0)
    _jump_highlight_slide(results, page, 7)
    assert joke_item.is_visible()
    assert real_item.is_visible()
    assert transition.is_hidden()
    assert skip.is_hidden()


def test_results_picker_cards_content(page, live_server):
    page.goto(live_server + "/?preview=results")
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")

    assert picker.locator(".yr-picker__title").text_content().replace("\u00a0", " ").strip() == "Выбери главу"
    assert picker.locator(".yr-picker__lede").count() == 0
    assert picker.locator(".yr-picker__foot-note").count() == 0
    assert picker.locator(".yr-picker-choice").count() == 2

    valorant = picker.locator('[data-results-chapter="valorant"]')
    communication = picker.locator('[data-results-chapter="communication"]')
    assert valorant.locator(".yr-picker-choice__num").text_content().strip() == "Глава 01"
    assert valorant.locator(".yr-picker-choice__title").text_content().strip() == "Valorant"
    assert valorant.locator(".yr-badge--valorant").count() == 1
    assert communication.locator(".yr-picker-choice__num").text_content().strip() == "Глава 02"
    assert communication.locator(".yr-picker-choice__title").text_content().strip() == "Общение"
    assert communication.locator(".yr-badge--telegram").count() == 1
    assert communication.locator(".yr-badge--discord").count() == 1

    picker_text = picker.text_content()
    assert picker.locator(".yr-picker-choice__desc").count() == 0
    assert picker.locator(".yr-picker-choice__meta").count() == 0
    assert "слайд" not in picker_text.lower()
    assert "Можно смотреть по отдельности" not in picker_text


def test_communication_dictionary_slide(page, live_server):
    page.goto(live_server + "/?preview=results-communication")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    assert results.locator("[data-results-dot]").count() == 11

    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('11 /')"
    )
    slides = results.locator(".yr-slide")
    assert slides.count() == 11
    discord_slide = slides.nth(9)
    assert "минут в голосовом чате" in discord_slide.text_content()
    assert slides.nth(6).get_attribute("aria-label") == "93 дня подряд"
    assert slides.nth(7).get_attribute("aria-label") == "Самая длинная пауза"
    assert slides.nth(8).get_attribute("aria-label") == "Огонёк TikTok — 303 дня"
    dictionary = slides.last

    kicker = dictionary.locator(".yr-kicker").text_content()
    assert "Глава 02 · Общение · Discord" in kicker
    assert dictionary.locator(".yr-badge--discord").count() == 1
    assert dictionary.locator(".yr-badge--telegram").count() == 0
    assert dictionary.locator(".yr-title").text_content().strip() == "Наш словарь года"
    assert dictionary.locator(".yr-dict__lede").text_content().strip() == (
        "Фразы, которые мы придумали за год и, надеюсь, придумаем еще"
    )

    sections = dictionary.locator(".yr-dict__section")
    assert sections.count() == 2
    titles = [sections.nth(i).locator(".yr-dict__section-title").text_content().strip() for i in range(2)]
    assert titles == ["Мои рофло фразы", "Твои рофло фразы"]

    first_words = [node.text_content().strip() for node in sections.nth(0).locator(".yr-dict__word").all()]
    assert first_words == [
        "наториальная карта",
        "яна бэнэна",
        "ласт негр",
        "я бургер",
        "ортодонт сказала у меня привкус в целом норм",
        "дай мне мохито",
        "щас на гитхаб загружу, там будет обнова чуть получше, но пока также хуево",
        "фебрарь",
    ]
    second_words = [node.text_content().strip() for node in sections.nth(1).locator(".yr-dict__word").all()]
    assert second_words == ["баб и детка"]

    assert dictionary.locator(".yr-dict__note").count() == 0
    dictionary_text = dictionary.text_content()
    assert "Мои рофло слова" not in dictionary_text
    assert "Карина" not in dictionary_text


def test_valorant_highlight_players_and_pause(page, live_server):
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('8 /')"
    )

    slide = results.locator(".yr-slide").last
    assert slide.locator(".yr-caption").count() == 0
    assert results.locator("[data-highlight-transition]").text_content().strip() == (
        "Ладно, посмеялись и хватит. Теперь к серьёзным движениям"
    )

    joke_video = results.locator('[data-highlight-video="joke"]')
    real_video = results.locator('[data-highlight-video="real"]')
    for video, src, poster in (
        (joke_video, "assets/valorant/highlight-joke.mp4", "assets/valorant/highlight-joke.jpg"),
        (real_video, "assets/valorant/highlight-real.mp4", "assets/valorant/highlight-real.jpg"),
    ):
        assert video.get_attribute("controls") is not None
        assert video.get_attribute("autoplay") is None
        assert video.locator("source").get_attribute("src") == src
        assert video.get_attribute("poster") == poster
        assert video.evaluate("video => video.muted") is False

    # Both videos ended -> watched state persists across reload and shows both players.
    page.evaluate(
        "document.querySelector('[data-highlight-video=\"joke\"]').dispatchEvent(new Event('ended'))"
    )
    page.evaluate(
        "document.querySelector('[data-highlight-video=\"real\"]').dispatchEvent(new Event('ended'))"
    )
    assert page.evaluate("localStorage.getItem('countdownValorantHighlightWatched')") == "1"

    page.reload()
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('8 /')"
    )
    assert results.locator('[data-highlight-item="joke"]').is_visible()
    assert results.locator('[data-highlight-item="real"]').is_visible()
    assert results.locator("[data-highlight-transition]").is_hidden()

    # Playing one video in the choice state pauses the other.
    paused = page.evaluate(
        """() => {
            const joke = document.querySelector('[data-highlight-video="joke"]');
            const real = document.querySelector('[data-highlight-video="real"]');
            const counts = { joke: 0, real: 0 };
            for (const [name, video] of [['joke', joke], ['real', real]]) {
                Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
                const originalPause = video.pause.bind(video);
                video.pause = function () {
                    counts[name] += 1;
                    originalPause();
                };
            }
            joke.dispatchEvent(new Event('play'));
            real.dispatchEvent(new Event('play'));
            return counts;
        }"""
    )
    assert paused == {"joke": 1, "real": 1}


@pytest.mark.parametrize("width,height", [(414, 896), (412, 915)])
def test_results_agent_slides_on_mobile(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    for index, expected_name in [(5, "Jett"), (6, "Sage")]:
        metrics = page.evaluate(
            """(index) => {
                const track = document.querySelector('[data-results-track]');
                track.style.scrollBehavior = 'auto';
                track.scrollLeft = index * track.clientWidth;
                const slide = track.querySelectorAll('.yr-slide')[index];
                slide.scrollTop = 0;
                const sr = slide.getBoundingClientRect();
                const first = slide.querySelector('.yr-top-agent');
                const fr = first.getBoundingClientRect();
                return {
                    name: first.querySelector('.yr-top-agent__name').textContent.trim(),
                    top: fr.top,
                    bottom: fr.bottom,
                    slideTop: sr.top,
                    slideBottom: sr.bottom,
                    scrollWidth: document.documentElement.scrollWidth,
                    innerWidth: window.innerWidth,
                };
            }""",
            index,
        )
        assert metrics["name"] == expected_name
        assert metrics["top"] >= metrics["slideTop"] - 1
        assert metrics["bottom"] <= metrics["slideBottom"] + 1
        assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1


def test_results_swipe_is_one_slide(page, live_server):
    page.set_viewport_size({"width": 414, "height": 896})
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    total = results.locator("[data-results-dot]").count()
    page.evaluate(
        """() => {
            const track = document.querySelector('[data-results-track]');
            track.style.scrollBehavior = 'auto';
            track.scrollLeft = 0;
            window.__protoSwipe = function(dx) {
                const startX = 280;
                const startY = 420;
                const makeTouch = (x) => new Touch({
                    identifier: 1,
                    target: track,
                    clientX: x,
                    clientY: startY,
                });
                track.dispatchEvent(new TouchEvent('touchstart', {
                    bubbles: true,
                    cancelable: true,
                    touches: [makeTouch(startX)],
                    changedTouches: [makeTouch(startX)],
                }));
                track.dispatchEvent(new TouchEvent('touchmove', {
                    bubbles: true,
                    cancelable: true,
                    touches: [makeTouch(startX + dx)],
                    changedTouches: [makeTouch(startX + dx)],
                }));
                track.dispatchEvent(new TouchEvent('touchend', {
                    bubbles: true,
                    cancelable: true,
                    touches: [],
                    changedTouches: [makeTouch(startX + dx)],
                }));
            };
        }"""
    )
    page.evaluate("window.__protoSwipe(-360)")
    page.wait_for_function(
        "(total) => document.querySelector('[data-results-counter]').textContent.trim().startsWith('2 / ' + total)",
        arg=str(total),
    )
    page.evaluate("window.__protoSwipe(360)")
    page.wait_for_function(
        "(total) => document.querySelector('[data-results-counter]').textContent.trim().startsWith('1 / ' + total)",
        arg=str(total),
    )
    page.evaluate("window.__protoSwipe(-10)")
    page.wait_for_timeout(100)
    assert page.locator("[data-results-counter]").inner_text().strip().startswith(f"1 / {total}")


@pytest.mark.parametrize("width,height", [(390, 844), (412, 915), (414, 896)])
def test_results_mobile_layout(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/?preview=results")
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1
    box = picker.bounding_box()
    assert box is not None and box["width"] <= width + 1
    picker.locator('[data-results-chapter="communication"]').click()
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1
    box = results.bounding_box()
    assert box is not None and box["width"] <= width + 1
    results.locator("[data-results-next]").click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('2 /')"
    )
    dot_count = results.locator("[data-results-dot]").count()
    assert dot_count == 11
    results.locator("[data-results-dot]").last.click()
    page.wait_for_function(
        "(total) => document.querySelector('[data-results-counter]').textContent.trim().startsWith(total + ' /')",
        arg=str(dot_count),
    )
    results.locator("[data-results-close]").click()
    picker.wait_for(state="visible")
    assert picker.locator("[data-results-picker-plan]").is_hidden()


@pytest.mark.parametrize("width,height", [(390, 844), (412, 915), (414, 896)])
def test_mobile_layout(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/")
    page.locator(".calendar-banner").wait_for(state="visible")

    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1
    assert page.locator("[data-calendar-open]").is_visible()
    assert page.locator("[data-calendar-dots]").is_visible()
    assert page.locator("[data-calendar-dots] i").count() == 12
    assert page.locator("[data-calendar-dots] i").first.is_visible()
    arrow_center = page.evaluate(
        """() => {
          const button = document.querySelector('.calendar-banner__arrow');
          const svg = button.querySelector('svg');
          const a = button.getBoundingClientRect();
          const s = svg.getBoundingClientRect();
          return {
            dx: Math.abs((a.left + a.width / 2) - (s.left + s.width / 2)),
            dy: Math.abs((a.top + a.height / 2) - (s.top + s.height / 2)),
          };
        }"""
    )
    assert arrow_center["dx"] < 1 and arrow_center["dy"] < 1
    assert page.locator(".progress__finish").is_visible()
    assert page.locator("[data-meeting-button]").is_hidden()

    page.locator("[data-calendar-open]").click()
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    box = overlay.locator(".sheet").bounding_box()
    assert box is not None
    assert box["width"] <= width + 1

    overlay.locator("button[data-overlay-close]").click()
    overlay.wait_for(state="hidden")


def test_plan_available_before_meeting_and_favorites_persist(page, live_server):
    route_time(page, "2026-12-24T12:00:00+03:00")
    page.goto(live_server + "/")
    page.wait_for_selector('html[data-time-source="server"]')

    page.locator("[data-plan-open-home]").first.click()
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")
    assert page.locator("[data-countdown]").is_hidden()
    assert page.url.endswith("#plan")
    assert plan.locator(".spb-plan__head strong").text_content() == "Жилье уже есть"

    page.locator('[data-plan-favorite="dacquoise"]').click()
    page.locator('[data-plan-favorite="meerkats"]').click()
    assert page.locator('[data-plan-favorite="dacquoise"]').get_attribute("aria-pressed") == "true"
    assert page.locator("[data-plan-saved-count]").inner_text() == "2"

    page.reload()
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")
    assert page.locator('[data-plan-favorite="dacquoise"]').get_attribute("aria-pressed") == "true"
    assert page.locator('[data-plan-favorite="meerkats"]').get_attribute("aria-pressed") == "true"

    page.locator('[data-plan-filter="favorites"]').click()
    assert page.locator("[data-plan-item]:visible").count() == 2
    page.locator("[data-plan-shuffle]").click()
    assert page.locator("[data-plan-random-food]").inner_text() == "Даккуазы"
    assert page.locator("[data-plan-random-fun]").inner_text() == "Сурикаты, антикафе"

    page.locator("[data-plan-back]").click()
    page.locator("[data-countdown]").wait_for(state="visible")
    assert page.locator("[data-plan]").is_hidden()
    assert page.url == live_server + "/"


@pytest.mark.parametrize("width,height", [(390, 844), (412, 915), (414, 896)])
def test_plan_mobile_layout_and_empty_favorites(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/#plan")
    plan = page.locator("[data-plan]")
    plan.wait_for(state="visible")

    page.locator('[data-plan-filter="favorites"]').click()
    assert page.locator("[data-plan-empty]").is_visible()
    assert page.locator(".plan__grid").is_hidden()
    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1


@pytest.mark.parametrize("width,height", [(412, 915), (414, 896)])
def test_summary_mobile_layout_on_target_devices(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/?preview=results-summary")
    summary = page.locator("[data-results-summary]")
    summary.wait_for(state="visible")
    preview = summary.locator("[data-summary-preview]")
    preview.wait_for(state="visible")

    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1
    box = preview.bounding_box()
    assert box is not None
    assert box["x"] >= 0 and box["x"] + box["width"] <= width + 1
    assert box["y"] >= 0 and box["y"] + box["height"] <= height + 1
    actions = summary.locator(".yr-summary__actions").bounding_box()
    assert actions is not None
    assert actions["y"] + actions["height"] <= height + 1
    assert summary.locator("[data-summary-share]").count() == 0
    assert summary.locator("[data-summary-download]").is_visible()


@pytest.mark.parametrize("width,height", [(412, 915), (414, 896)])
def test_final_and_photo_mobile_layout_on_target_devices(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/?preview=final")
    page.locator("[data-arrived]").wait_for(state="visible")
    metrics = page.evaluate(
        "({scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth})"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1

    page.locator("[data-photo-open]").click()
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")
    page.wait_for_timeout(350)
    sheet = overlay.locator(".sheet").bounding_box()
    assert sheet is not None and sheet["width"] <= width + 1
    polaroid = overlay.locator(".polaroid").bounding_box()
    assert polaroid is not None
    assert polaroid["x"] >= 0 and polaroid["x"] + polaroid["width"] <= width + 1
    capture = overlay.locator("[data-photo-capture]")
    assert capture.is_visible()
    assert capture.bounding_box()["height"] >= 44


@pytest.mark.parametrize("width,height", [(412, 915), (414, 896)])
def test_calendar_quiz_mobile_layout_on_target_devices(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/?preview=calendar&calendar=all")
    overlay = page.locator("[data-calendar-overlay]")
    overlay.wait_for(state="visible")
    card = overlay.locator('[data-calendar-card][data-date="2026-12-25"]')
    card.click()
    page.wait_for_timeout(650)

    card_box = card.bounding_box()
    back_box = card.locator(".calendar-card__back").bounding_box()
    assert card_box is not None and back_box is not None
    assert abs(card_box["x"] - back_box["x"]) <= 1
    assert abs(card_box["y"] - back_box["y"]) <= 1
    assert abs(card_box["width"] - back_box["width"]) <= 1
    assert abs(card_box["height"] - back_box["height"]) <= 1

    options = card.locator("[data-calendar-option]")
    assert options.count() == 3
    for option in options.all():
        assert option.is_visible()
        box = option.bounding_box()
        assert box["x"] >= back_box["x"] - 1
        assert box["x"] + box["width"] <= back_box["x"] + back_box["width"] + 1
        assert box["y"] >= back_box["y"] - 1
        assert box["y"] + box["height"] <= back_box["y"] + back_box["height"] + 1


def test_side_plans_rotate_and_pause_on_hover(page, live_server):
    page.goto(live_server + "/")
    container = page.locator("[data-side-plans]")
    container.wait_for(state="visible")
    assert page.locator("[data-plan-item]").count() == 20
    container.scroll_into_view_if_needed()
    page.wait_for_timeout(150)

    buttons = container.locator("[data-side-plan]")
    assert buttons.count() == 2
    assert buttons.evaluate_all("nodes => nodes.map(n => n.dataset.sidePlanIndex)") == ["0", "1"]
    initial_height = container.bounding_box()["height"]

    page.wait_for_timeout(4300)
    assert buttons.evaluate_all("nodes => nodes.map(n => n.dataset.sidePlanIndex)") == ["2", "3"]
    assert container.bounding_box()["height"] == initial_height
    assert "Ильпатио" in buttons.nth(0).inner_text()
    assert "Мидийное место" in buttons.nth(1).inner_text()

    container.hover()
    page.wait_for_timeout(4300)
    assert buttons.evaluate_all("nodes => nodes.map(n => n.dataset.sidePlanIndex)") == ["2", "3"]

    page.locator(".home-note").hover()
    page.wait_for_timeout(4300)
    assert buttons.evaluate_all("nodes => nodes.map(n => n.dataset.sidePlanIndex)") == ["4", "5"]
    assert "Краснодарский парень" in buttons.nth(0).inner_text()
    assert "Дринкит" in buttons.nth(1).inner_text()


def test_side_plans_reduced_motion_stays_static(page, live_server):
    page.emulate_media(reduced_motion="reduce")
    page.goto(live_server + "/")
    container = page.locator("[data-side-plans]")
    container.wait_for(state="visible")
    container.scroll_into_view_if_needed()
    page.wait_for_timeout(4300)
    buttons = container.locator("[data-side-plan]")
    assert buttons.evaluate_all("nodes => nodes.map(n => n.dataset.sidePlanIndex)") == ["0", "1"]
    assert "Даккуазы" in buttons.nth(0).inner_text()
    assert "Суши" in buttons.nth(1).inner_text()


def test_custom_plan_add_favorite_delete_undo_and_reload(page, live_server):
    page.set_viewport_size({"width": 414, "height": 896})
    page.goto(live_server + "/#plan")
    page.locator("[data-plan]").wait_for(state="visible")
    page.locator("[data-plan-add] summary").click()
    page.locator("[data-plan-new-name]").fill("Каток")
    page.locator("[data-plan-new-type]").select_option("fun")
    page.locator("[data-plan-new-note]").fill("На ВДНХ")
    page.locator("[data-plan-add-form] button[type=submit]").click()

    item = page.locator('[data-plan-item][data-plan-custom="true"]')
    item.wait_for(state="visible")
    assert "Каток" in item.inner_text()
    assert "На ВДНХ" in item.inner_text()
    plan_id = item.get_attribute("data-plan-item")
    assert plan_id.startswith("custom-")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

    item.locator("[data-plan-favorite]").click()
    assert item.locator("[data-plan-favorite]").get_attribute("aria-pressed") == "true"
    page.locator('[data-plan-filter="favorites"]').click()
    assert page.locator("[data-plan-item]:visible").count() == 1

    page.reload()
    item = page.locator('[data-plan-item][data-plan-custom="true"]')
    item.wait_for(state="visible")
    assert item.locator("[data-plan-favorite]").get_attribute("aria-pressed") == "true"

    item.locator("[data-plan-delete]").click()
    assert page.locator('[data-plan-item][data-plan-custom="true"]').count() == 0
    page.locator("[data-plan-undo]").click()
    item = page.locator('[data-plan-item][data-plan-custom="true"]')
    item.wait_for(state="visible")
    assert item.locator("[data-plan-favorite]").get_attribute("aria-pressed") == "true"

    item.locator("[data-plan-delete]").click()
    page.reload()
    assert page.locator('[data-plan-item][data-plan-custom="true"]').count() == 0
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownPlanCustom') || '[]')") == []


def test_builtin_plan_delete_undo_persist_and_side_rotation(page, live_server):
    page.goto(live_server + "/#plan")
    item = page.locator('[data-plan-item="dacquoise"]')
    item.locator("[data-plan-delete]").click()
    page.wait_for_function("document.querySelector('[data-plan-sync]').dataset.state === 'saved'")
    assert item.is_hidden()
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownPlanDeleted'))") == ["dacquoise"]

    page.locator("[data-plan-undo]").click()
    page.wait_for_function("document.querySelector('[data-plan-sync]').dataset.state === 'saved'")
    assert item.is_visible()
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownPlanDeleted'))") == []

    item.locator("[data-plan-delete]").click()
    page.wait_for_function("document.querySelector('[data-plan-sync]').dataset.state === 'saved'")
    page.reload()
    item = page.locator('[data-plan-item="dacquoise"]')
    assert item.is_hidden()

    page.goto(live_server + "/")
    side = page.locator("[data-side-plan]")
    assert side.nth(0).get_attribute("data-side-plan-index") == "1"
    assert "Суши" in side.nth(0).inner_text()
    assert side.nth(1).get_attribute("data-side-plan-index") == "2"


def test_custom_plan_rejects_duplicate_name(page, live_server):
    page.goto(live_server + "/#plan")
    page.locator("[data-plan-add] summary").click()
    page.locator("[data-plan-new-name]").fill("Даккуазы")
    page.locator("[data-plan-add-form] button[type=submit]").click()
    error = page.locator("[data-plan-add-error]")
    error.wait_for(state="visible")
    assert "уже есть" in error.inner_text()
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownPlanCustom') || '[]')") == []


def test_side_plans_empty_state_when_all_plans_deleted(page, live_server):
    plan_ids = [
        "dacquoise", "sushi", "ilpatiyo", "mussels", "krasnodar", "drinkit",
        "skuratov", "tea", "khachapuri", "karting", "gum", "arcade",
        "shooting", "photobooth", "wheel", "sadovod", "meerkats", "vdnh", "vr", "perfume",
    ]
    page.set_default_timeout(3000)
    page.add_init_script(
        "localStorage.setItem('countdownPlanDeleted', JSON.stringify(" + json.dumps(plan_ids) + "));"
    )
    page.goto(live_server + "/")
    empty = page.locator("[data-side-plans-empty]")
    empty.wait_for(state="visible")
    assert empty.inner_text() == "Нет планов? Нужно исправить!"
    assert page.locator("[data-side-plan]:visible").count() == 0


def test_side_plans_single_remaining_plan_hides_second_row(page, live_server):
    plan_ids = [
        "sushi", "ilpatiyo", "mussels", "krasnodar", "drinkit", "skuratov",
        "tea", "khachapuri", "karting", "gum", "arcade", "shooting",
        "photobooth", "wheel", "sadovod", "meerkats", "vdnh", "vr", "perfume",
    ]
    page.set_default_timeout(3000)
    page.add_init_script(
        "localStorage.setItem('countdownPlanDeleted', JSON.stringify(" + json.dumps(plan_ids) + "));"
    )
    page.goto(live_server + "/")
    visible = page.locator("[data-side-plan]:visible")
    assert visible.count() == 1
    assert "Даккуазы" in visible.nth(0).inner_text()
    assert page.locator("[data-side-plans-empty]").is_hidden()


def test_spb_custom_plan_add_delete_undo_and_reload(page, live_server):
    page.set_default_timeout(3000)
    page.goto(live_server + "/#plan")
    page.locator("[data-spb-add-form]").wait_for(state="attached")
    page.locator("[data-spb-add] summary").click()
    page.locator("[data-spb-new-name]").fill("Планетарий")
    page.locator("[data-spb-new-type]").select_option("fun")
    page.locator("[data-spb-new-note]").fill("Вечерний сеанс")
    page.locator("[data-spb-add-form] button[type=submit]").click()

    item = page.locator('[data-spb-item][data-spb-custom="true"]')
    item.wait_for(state="visible")
    assert "Планетарий" in item.inner_text()
    assert "Вечерний сеанс" in item.inner_text()
    assert page.locator("[data-plan-item]").count() == 20

    page.reload()
    item = page.locator('[data-spb-item][data-spb-custom="true"]')
    item.wait_for(state="visible")
    item.locator("[data-spb-delete]").click()
    assert page.locator('[data-spb-item][data-spb-custom="true"]').count() == 0
    page.locator("[data-plan-undo]").click()
    item = page.locator('[data-spb-item][data-spb-custom="true"]')
    item.wait_for(state="visible")

    item.locator("[data-spb-delete]").click()
    page.reload()
    assert page.locator('[data-spb-item][data-spb-custom="true"]').count() == 0
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownSpbCustom') || '[]')") == []


def test_spb_builtin_delete_undo_and_persist(page, live_server):
    page.set_default_timeout(8000)
    page.goto(live_server + "/#plan")
    item = page.locator('[data-spb-item="spb-console"]')
    item.locator("[data-spb-delete]").wait_for(state="visible")
    page.wait_for_function("() => document.querySelector('[data-plan-sync]')?.dataset.state !== 'saving'")

    def wait_saved():
        page.wait_for_function("() => document.querySelector('[data-plan-sync]')?.dataset.state === 'saved'")
        page.wait_for_timeout(60)

    item.locator("[data-spb-delete]").click()
    assert item.is_hidden()
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownSpbDeleted'))") == ["spb-console"]
    wait_saved()

    page.locator("[data-plan-undo]").click()
    assert item.is_visible()
    wait_saved()

    item.locator("[data-spb-delete]").click()
    item.wait_for(state="hidden")
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownSpbDeleted'))") == ["spb-console"]
    wait_saved()

    page.reload()
    page.locator('[data-spb-item="spb-snowboard"]').wait_for(state="visible", timeout=10000)
    page.wait_for_function("() => document.querySelector('[data-plan-sync]')?.dataset.state !== 'saving'")
    assert page.locator('[data-spb-item="spb-console"]').is_hidden()
    assert page.locator('[data-spb-item="spb-snowboard"]').is_visible()


def test_spb_plan_rejects_duplicate_name(page, live_server):
    page.set_default_timeout(3000)
    page.goto(live_server + "/#plan")
    page.locator("[data-spb-add] summary").click()
    page.locator("[data-spb-new-name]").fill("Приставка дома")
    page.locator("[data-spb-add-form] button[type=submit]").click()
    error = page.locator("[data-spb-add-error]")
    error.wait_for(state="visible")
    assert "уже есть" in error.inner_text()
    assert page.evaluate("JSON.parse(localStorage.getItem('countdownSpbCustom') || '[]')") == []


def test_plan_grid_empty_after_reload_when_all_plans_deleted(page, live_server):
    plan_ids = [
        "dacquoise", "sushi", "ilpatiyo", "mussels", "krasnodar", "drinkit",
        "skuratov", "tea", "khachapuri", "karting", "gum", "arcade",
        "shooting", "photobooth", "wheel", "sadovod", "meerkats", "vdnh", "vr", "perfume",
    ]
    page.set_default_timeout(3000)
    page.add_init_script(
        "localStorage.setItem('countdownPlanDeleted', JSON.stringify(" + json.dumps(plan_ids) + "));"
    )
    page.goto(live_server + "/#plan")
    empty = page.locator("[data-plan-empty]")
    empty.wait_for(state="visible")
    assert empty.inner_text() == "Список пуст. Добавьте новое место."
    assert page.locator(".plan__grid").is_hidden()


def test_valorant_fresh_agent_counts_without_metric_dates(page, live_server):
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    slides = results.locator(".yr-slide")

    assert slides.nth(4).locator(".yr-act__value").last.inner_text() == "159"
    yura_top = slides.nth(5).locator(".yr-top-agent").first
    assert yura_top.locator(".yr-top-agent__name").inner_text() == "Jett"
    assert "428" in yura_top.locator(".yr-top-agent__games").inner_text()
    karina_top = slides.nth(6).locator(".yr-top-agent").first
    assert karina_top.locator(".yr-top-agent__name").inner_text() == "Sage"
    assert "230" in karina_top.locator(".yr-top-agent__games").inner_text()

    for index in (5, 6):
        assert slides.nth(index).locator(".yr-sub").count() == 0


def test_valorant_winrate_mobile_redesign(page, live_server):
    page.set_viewport_size({"width": 414, "height": 896})
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    card = results.locator(".yr-slide").nth(3).locator(".yr-winrate")
    layout = card.locator(".yr-winrate__layout")
    hero = card.locator(".yr-winrate__hero").bounding_box()
    legend = card.locator(".yr-scorelegend").bounding_box()
    assert hero is not None and legend is not None
    assert layout.evaluate("node => getComputedStyle(node).gridTemplateColumns.split(' ').length") == 1
    assert card.locator(".yr-scorelegend").evaluate(
        "node => getComputedStyle(node).gridTemplateColumns.split(' ').length"
    ) == 3
    assert hero["y"] + hero["height"] <= legend["y"] + 1
    score_bounds = card.locator(".yr-winrate__score").evaluate(
        "node => { const range = document.createRange(); range.selectNodeContents(node); const rect = range.getBoundingClientRect(); return {left: rect.x, right: rect.x + rect.width}; }"
    )
    assert score_bounds["left"] >= hero["x"] - 1
    assert score_bounds["right"] <= hero["x"] + hero["width"] + 1
    assert card.locator(".yr-scorebar").is_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")


def test_highlight_video_stays_centered_after_skip(page, live_server):
    page.set_viewport_size({"width": 414, "height": 896})
    page.add_init_script(
        "localStorage.setItem('countdownResultsSeen', JSON.stringify({valorant:true,communication:true}));"
    )
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator("[data-results-dot]").last.click()
    joke = results.locator('[data-highlight-video="joke"]')
    joke.wait_for(state="visible")
    page.wait_for_timeout(500)
    joke_box = joke.bounding_box()
    joke_center_y = joke_box["y"] + joke_box["height"] / 2

    results.locator("[data-highlight-skip]").click()
    real = results.locator('[data-highlight-video="real"]')
    real.wait_for(state="visible")
    page.wait_for_timeout(350)
    real_box = real.bounding_box()
    real_center_y = real_box["y"] + real_box["height"] / 2
    assert abs(real_center_y - joke_center_y) <= 2


@pytest.mark.parametrize("width,height", [(1440, 900), (2525, 1280)])
def test_highlight_desktop_layout_stays_centered(page, live_server, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator("[data-results-dot]").last.click()
    joke = results.locator('[data-highlight-video="joke"]')
    joke.wait_for(state="visible")
    page.wait_for_function(
        "() => Math.abs(document.querySelector('.yr-track').scrollLeft - document.querySelector('.yr-slide--highlight').offsetLeft) < 2"
    )

    def assert_centered(locator):
        box = locator.bounding_box()
        assert box is not None
        assert abs(box["x"] + box["width"] / 2 - width / 2) <= 2
        return box

    assert_centered(results.locator(".yr-slide--highlight .yr-title"))
    joke_box = assert_centered(joke)
    assert 500 <= joke_box["width"] <= 651
    assert joke_box["height"] <= joke_box["width"] * 9 / 16 + 1
    assert_centered(results.locator("[data-highlight-skip]"))

    joke_center_y = joke_box["y"] + joke_box["height"] / 2
    results.locator("[data-highlight-skip]").click()
    real = results.locator('[data-highlight-video="real"]')
    real.wait_for(state="visible")
    real_box = assert_centered(real)
    assert abs(real_box["y"] + real_box["height"] / 2 - joke_center_y) <= 2


def test_results_button_animated_without_arrow(page, live_server):
    page.goto(live_server + "/?preview=final")
    button = page.locator("[data-results-open]")
    button.wait_for(state="visible")
    assert "button--results" in (button.get_attribute("class") or "")
    assert button.locator("svg").count() == 0
    assert button.evaluate("node => getComputedStyle(node, '::before').animationName") == "results-button-sheen"

    page.emulate_media(reduced_motion="reduce")
    page.reload()
    button = page.locator("[data-results-open]")
    button.wait_for(state="visible")
    assert button.evaluate("node => getComputedStyle(node, '::before').animationName") == "none"


def test_final_media_note_removed(page, live_server):
    page.goto(live_server + "/?preview=final")
    media = page.locator(".final__media")
    media.wait_for(state="visible")
    assert page.locator(".final__media-note").count() == 0
    assert "наш январь" not in page.locator("[data-arrived]").inner_text()
    video = media.locator("video")
    assert video.is_visible()
    pad_bottom = media.evaluate("el => getComputedStyle(el).paddingBottom")
    assert pad_bottom == "12px", pad_bottom


def test_shared_plans_sync_between_two_devices(page, browser, live_server):
    second_context = browser.new_context()
    second = second_context.new_page()
    try:
        for device in (page, second):
            device.set_default_timeout(12000)
            device.goto(live_server + "/#plan")
            device.locator("[data-plan]").wait_for(state="visible")
            device.wait_for_function(
                "() => document.querySelector('[data-plan-sync]')?.dataset.state === 'ready'"
            )

        page.locator('[data-plan-favorite="dacquoise"]').click()
        page.wait_for_function(
            "() => document.querySelector('[data-plan-sync]')?.dataset.state === 'saved'"
        )
        second.wait_for_function(
            "() => document.querySelector('[data-plan-favorite=\"dacquoise\"]')?.getAttribute('aria-pressed') === 'true'"
        )

        second.locator("[data-plan-add] summary").click()
        second.locator("[data-plan-new-name]").fill("Каток")
        second.locator("[data-plan-new-type]").select_option("fun")
        second.locator("[data-plan-add-form] button[type=submit]").click()
        second.wait_for_function(
            "() => document.querySelector('[data-plan-sync]')?.dataset.state === 'saved'"
        )
        page.wait_for_function(
            "() => [...document.querySelectorAll('[data-plan-item] .plan__name')].some(node => node.textContent.includes('Каток'))"
        )

        page.locator('[data-plan-item^="custom-"] [data-plan-delete]').click()
        page.wait_for_function(
            "() => document.querySelector('[data-plan-sync]')?.dataset.state === 'saved'"
        )
        second.wait_for_function(
            "() => ![...document.querySelectorAll('[data-plan-item] .plan__name')].some(node => node.textContent.includes('Каток'))"
        )

        for device in (page, second):
            device.reload()
            device.wait_for_function(
                "() => document.querySelector('[data-plan-favorite=\"dacquoise\"]')?.getAttribute('aria-pressed') === 'true'"
            )
            assert "Каток" not in device.locator("[data-plan]").inner_text()
    finally:
        second_context.close()


def test_favorite_plan_does_not_overlap_delete(page, live_server):
    page.set_viewport_size({"width": 414, "height": 896})
    page.emulate_media(color_scheme="dark")
    page.goto(live_server + "/#plan")
    page.locator('[data-plan-favorite="dacquoise"]').click()
    page.wait_for_timeout(250)
    favorite = page.locator('[data-plan-favorite="dacquoise"]').bounding_box()
    delete = page.locator('[data-plan-delete="dacquoise"]').bounding_box()
    assert favorite is not None and delete is not None
    marker = page.locator('[data-plan-favorite="dacquoise"] .plan__favorite').bounding_box()
    assert marker is not None
    assert marker["x"] + marker["width"] <= delete["x"] + 1
    assert page.locator('[data-plan-delete="dacquoise"]').evaluate(
        "node => getComputedStyle(node).backgroundColor"
    ) == "rgba(0, 0, 0, 0)"