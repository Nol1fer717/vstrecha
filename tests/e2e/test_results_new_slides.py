import pytest


def _contrast_to_surface(page, selector):
    return page.evaluate(
        """(sel) => {
            function lum(rgb) {
                const m = rgb.match(/[\\d.]+/g).map(Number);
                const c = m.slice(0, 3).map((v) => {
                    const x = v / 255;
                    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
                });
                return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            }
            function bgOf(el) {
                let node = el;
                while (node && node !== document.documentElement) {
                    const bg = getComputedStyle(node).backgroundColor;
                    const parts = (bg.match(/[\\d.]+/g) || []).map(Number);
                    if (parts.length === 3 || (parts.length === 4 && parts[3] > 0.95)) return bg;
                    node = node.parentElement;
                }
                return getComputedStyle(document.body).backgroundColor;
            }
            const el = document.querySelector(sel);
            const fg = getComputedStyle(el).color;
            const bg = bgOf(el);
            const l1 = lum(fg), l2 = lum(bg);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        }""",
        selector,
    )


def test_valorant_invites_slide_content_and_order(page, live_server):
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")

    slides = results.locator(".yr-slide")
    assert slides.count() == 8
    assert results.locator("[data-results-dot]").count() == 8

    slide = slides.nth(1)
    assert slides.nth(0).get_attribute("aria-label") == "Итоги года"
    assert slides.nth(2).locator(".yr-big").inner_text().strip() == "625"
    assert slide.get_attribute("aria-label") == "Кто кого звал в валик?"
    assert slide.locator(".yr-badge--valorant").count() >= 1
    assert slide.locator(".yr-badge--telegram").count() == 0
    assert "данные на" not in slide.text_content().lower()
    assert slide.locator(".yr-sub").count() == 0

    assert slide.locator("[data-invite-yura]").inner_text().strip() == "63"
    assert slide.locator("[data-invite-karina]").inner_text().strip() == "48"
    assert "два раза" not in slide.text_content()

    segs = slide.locator(".yr-invite__bar > span")
    assert segs.count() == 2
    b0 = segs.nth(0).bounding_box()
    b1 = segs.nth(1).bounding_box()
    assert b0["width"] > b1["width"]
    assert abs((b0["width"] / b1["width"]) - (63 / 48)) < 0.04
    assert segs.nth(0).evaluate("el => getComputedStyle(el).backgroundColor") != segs.nth(1).evaluate(
        "el => getComputedStyle(el).backgroundColor"
    )

    quotes = slide.locator(".yr-invite__quote-line").all_inner_texts()
    assert [q.strip() for q in quotes] == [
        "«Призыв валорант?»",
        "«Валик через 20 мин газ?»",
        "«вал?»",
        "«вал вал вал го»",
    ]
    assert slide.locator(".yr-invite__dialog").count() == 0
    assert slide.locator(".yr-invite__bubble").count() == 0
    assert slide.locator(".yr-invite__note").count() == 0

    bd_cards = slide.locator(".yr-invite__bd-card")
    assert bd_cards.count() == 2
    bd_texts = [txt.replace(" ", "") for txt in bd_cards.all_inner_texts()]
    assert "54:26" in bd_texts[0] and "Юра" in bd_cards.nth(0).inner_text()
    assert "9:22" in bd_texts[1] and "22" in bd_texts[1]
    assert "54" in bd_cards.nth(0).inner_text() and "9" in bd_cards.nth(1).inner_text()

    assert slides.nth(7).locator("[data-highlight-root]").count() == 1

    results.locator('[data-results-dot="1"]').click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('2 / 8')"
    )


def test_communication_streak_slide_content_and_order(page, live_server):
    page.goto(live_server + "/?preview=results-communication")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")

    slides = results.locator(".yr-slide")
    assert slides.count() == 11
    assert results.locator("[data-results-dot]").count() == 11
    assert slides.nth(5).get_attribute("aria-label") == "Рекорды и привычки"

    slide = slides.nth(6)
    assert slide.get_attribute("aria-label") == "93 дня подряд"
    assert slide.locator(".yr-big").inner_text().strip() == "93"
    assert slide.locator(".yr-label").inner_text().strip() == "дня подряд"
    assert slide.locator(".yr-badge--telegram").count() == 1
    assert slide.locator(".yr-badge--discord").count() == 0
    text = slide.text_content().replace("\u00a0", " ")
    assert "11 марта" in text and "11 июня" in text
    assert "274 из 314" in text

    assert slides.nth(7).get_attribute("aria-label") == "Самая длинная пауза"
    assert slides.nth(8).get_attribute("aria-label") == "Огонёк TikTok — 303 дня"
    assert "минут в голосовом чате" in slides.nth(9).text_content()
    assert slides.nth(9).get_attribute("aria-label") == "Discord"
    assert slides.last.locator(".yr-dict").count() == 1
    assert slides.nth(10).get_attribute("aria-label") == "Наш словарь года"

    results.locator('[data-results-dot="6"]').click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('7 / 11')"
    )


@pytest.mark.parametrize(
    "width,height,theme",
    [(390, 844, "light"), (390, 844, "dark"), (414, 896, "dark"), (1440, 900, "light")],
)
def test_new_results_slides_fit_without_inner_scroll_and_contrast(page, live_server, width, height, theme):
    page.set_viewport_size({"width": width, "height": height})
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )

    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator('[data-results-dot="1"]').click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('2 / 8')"
    )
    page.wait_for_timeout(350)
    fit_val = page.evaluate(
        """() => {
            const s = document.querySelectorAll('.yr-slide')[1];
            return { sh: s.scrollHeight, ch: s.clientHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
        }"""
    )
    assert fit_val["sh"] <= fit_val["ch"] + 2, fit_val
    assert fit_val["sw"] <= fit_val["iw"] + 1
    assert _contrast_to_surface(page, ".yr-invite__quote-author") >= 4.5
    assert _contrast_to_surface(page, ".yr-invite__quote-line") >= 4.5
    assert _contrast_to_surface(page, ".yr-invite__bd-label") >= 4.5
    assert _contrast_to_surface(page, ".yr-invite__bd-sub") >= 4.5

    page.goto(live_server + "/?preview=results-communication")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator('[data-results-dot="6"]').click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('7 / 11')"
    )
    page.wait_for_timeout(350)
    fit_comm = page.evaluate(
        """() => {
            const s = document.querySelectorAll('.yr-slide')[6];
            return { sh: s.scrollHeight, ch: s.clientHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
        }"""
    )
    assert fit_comm["sh"] <= fit_comm["ch"] + 2, fit_comm
    assert fit_comm["sw"] <= fit_comm["iw"] + 1

THANKS_HEADING = "Помнится, ты говорила, что тебе никто не посвящал стихи. Пусть это четверостишье будет началом 😊"

POEM_LINES = [
    "Ты точно ярче звёзд — с тобой я год прошёл, сияя.",
    "Судьбе спасибо, что свела меня с тобой.",
    "И каждый раз вдвоём общаясь, времени не замечая,",
    "Я верю — встреча наша станет новою главой.",
]


@pytest.mark.parametrize("theme", ["light", "dark"])
@pytest.mark.parametrize("width", [390, 411, 1440])
def test_thanks_card_poem_four_lines_fit(page, live_server, width, theme):
    height = 900 if width == 1440 else (844 if width == 390 else 846)
    page.set_viewport_size({"width": width, "height": height})
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    page.goto(live_server + "/?preview=results-thanks")
    thanks = page.locator("[data-results-thanks]")
    thanks.wait_for(state="visible")
    page.evaluate("() => document.fonts.ready")
    page.wait_for_timeout(250)

    card = thanks.locator(".thanks-card")
    lines = card.locator(".thanks-card__line")
    assert lines.count() == 4
    assert [l.inner_text().strip() for l in lines.all()] == POEM_LINES
    assert card.locator("#thanks-title").inner_text().strip() == THANKS_HEADING
    card_text = card.inner_text()
    assert "Спасибо, что сделала этот год" not in card_text
    assert "Перед цифрами" not in card_text

    metrics = card.evaluate(
        """(el) => {
            const cs = getComputedStyle(el);
            const cr = el.getBoundingClientRect();
            const left = cr.left + parseFloat(cs.paddingLeft);
            const right = cr.right - parseFloat(cs.paddingRight);
            const verse = el.querySelector('p');
            const vr = verse.getBoundingClientRect();
            const btn = el.querySelector('button').getBoundingClientRect();
            const lineChecks = Array.from(el.querySelectorAll('.thanks-card__line')).map((n) => {
                const range = document.createRange();
                range.selectNodeContents(n);
                const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1);
                return {
                    lineCount: rects.length,
                    l: rects.length ? Math.min(...rects.map((r) => r.left)) : 0,
                    r: rects.length ? Math.max(...rects.map((r) => r.right)) : 0
                };
            });
            return { cr: { t: cr.top, b: cr.bottom, l: cr.left, r: cr.right }, left, right, verseB: vr.bottom, verseT: vr.top, h2b: el.querySelector("h2").getBoundingClientRect().bottom,
                     btnT: btn.top, lineChecks, innerH: window.innerHeight, innerW: window.innerWidth };
        }"""
    )
    assert metrics["cr"]["t"] >= 0 and metrics["cr"]["b"] <= metrics["innerH"] + 1
    assert metrics["btnT"] >= metrics["verseB"] + 10
    assert metrics["verseT"] >= metrics["h2b"] + 8
    for lc in metrics["lineChecks"]:
        assert lc["lineCount"] == 1, f"Строка стиха перенеслась: {lc}"
        assert lc["l"] >= metrics["left"] - 2 and lc["r"] <= metrics["right"] + 2, (lc, metrics["left"], metrics["right"])


CHANCE_HEADING = "Самое главное, подсчитав шансы, выяснилось, что вероятность начала такого нашего общения примерно"


@pytest.mark.parametrize("theme", ["light", "dark"])
@pytest.mark.parametrize("width", [360, 390, 1440])
def test_chance_card_fit_and_contrast(page, live_server, width, theme):
    height = 900 if width == 1440 else (844 if width == 390 else 740)
    page.set_viewport_size({"width": width, "height": height})
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    page.goto(live_server + "/?preview=results-chance")
    chance = page.locator("[data-results-chance]")
    chance.wait_for(state="visible")
    page.evaluate("() => document.fonts.ready")
    page.wait_for_timeout(250)

    card = chance.locator(".chance-card")
    assert card.locator("#chance-title").inner_text().strip() == CHANCE_HEADING
    assert card.locator(".chance-card__number").inner_text().replace("\u00a0", " ").strip() == "1 к 175 млн"
    assert card.locator(".chance-card__exact").count() == 0
    assert card.locator(".chance-card__note").inner_text().strip() == (
        "Как угадать наугад одну нужную секунду из пяти с половиной лет. И мы всё равно встретились. Судьба?"
    )
    assert "—" not in card.inner_text()
    assert card.locator("[data-chance-open-results]").inner_text().strip() == "К итогам года"

    expected_bg = "rgb(36, 31, 43)" if theme == "dark" else "rgb(255, 250, 247)"
    assert card.evaluate("el => getComputedStyle(el).backgroundColor") == expected_bg

    metrics = card.evaluate(
        """(el) => {
            const cs = getComputedStyle(el);
            const cr = el.getBoundingClientRect();
            const left = cr.left + parseFloat(cs.paddingLeft);
            const right = cr.right - parseFloat(cs.paddingRight);
            const num = el.querySelector('.chance-card__number');
            const range = document.createRange();
            range.selectNodeContents(num);
            const lineRects = Array.from(range.getClientRects()).filter((r) => r.width > 1);
            const h2b = el.querySelector('h2').getBoundingClientRect().bottom;
            const nr = num.getBoundingClientRect();
            const noteB = el.querySelector('.chance-card__note').getBoundingClientRect().bottom;
            const btn = el.querySelector('button').getBoundingClientRect();
            return {
                cr: { t: cr.top, b: cr.bottom, l: cr.left, r: cr.right },
                left, right, h2b,
                num: { t: nr.top, b: nr.bottom, l: nr.left, r: nr.right },
                lineCount: lineRects.length,
                noteB, btnT: btn.top, btnB: btn.bottom,
                innerH: window.innerHeight, innerW: window.innerWidth
            };
        }"""
    )
    assert metrics["cr"]["t"] >= 0 and metrics["cr"]["b"] <= metrics["innerH"] + 1, metrics
    assert metrics["cr"]["l"] >= 0 and metrics["cr"]["r"] <= metrics["innerW"] + 1, metrics
    assert metrics["lineCount"] == 1, metrics
    assert metrics["num"]["l"] >= metrics["left"] - 1 and metrics["num"]["r"] <= metrics["right"] + 1, metrics
    assert metrics["num"]["t"] >= metrics["h2b"] + 4, metrics
    assert metrics["btnT"] >= metrics["noteB"] + 8, metrics
    assert metrics["btnB"] <= metrics["cr"]["b"] - 10, metrics

    for selector in (
        "[data-results-chance] .chance-card h2",
        "[data-results-chance] .chance-card__number",
        "[data-results-chance] .chance-card__note",
    ):
        ratio = _contrast_to_surface(page, selector)
        assert ratio >= 4.5, f"{selector} contrast {ratio:.2f} in {theme}"


def test_chance_card_navigation_and_browser_history(page, live_server):
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(live_server + "/?preview=final")
    final = page.locator("[data-arrived]")
    final.wait_for(state="visible")

    final.locator("[data-results-open]").click()
    chance = page.locator("[data-results-chance]")
    chance.wait_for(state="visible")
    assert page.url.endswith("#results/chance")
    assert page.locator("#chance-title").evaluate("el => document.activeElement === el")

    chance.locator("[data-chance-back]").click()
    final.wait_for(state="visible")
    assert page.url.endswith("#final")
    assert chance.is_hidden()

    final.locator("[data-results-open]").click()
    chance.wait_for(state="visible")
    page.keyboard.press("Escape")
    final.wait_for(state="visible")
    assert page.url.endswith("#final")

    final.locator("[data-results-open]").click()
    chance.wait_for(state="visible")
    chance.locator("[data-chance-open-results]").click()
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert chance.is_hidden()

    page.go_back()
    chance.wait_for(state="visible")
    assert page.url.endswith("#results/chance")
    assert picker.is_hidden()

    page.go_forward()
    picker.wait_for(state="visible")
    assert page.url.endswith("#results")
    assert chance.is_hidden()


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_summary_png_winrate_clear_no_invites_and_no_text_overlap(page, live_server, theme):
    import re

    script = (
        "window.localStorage.setItem('countdownTheme', '" + theme + "');"
        "window.__canvasOps = [];"
        "const measure = CanvasRenderingContext2D.prototype.measureText;"
        "const fillText = CanvasRenderingContext2D.prototype.fillText;"
        "CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {"
        "  if (this.canvas.width === 1080 && this.canvas.height === 1920) {"
        "    const w = measure.call(this, String(text)).width;"
        "    window.__canvasOps.push({ text: String(text), x, y, width: w, font: this.font, align: this.textAlign, baseline: this.textBaseline, color: this.fillStyle });"
        "  }"
        "  return fillText.call(this, text, x, y, ...rest);"
        "};"
    )
    page.add_init_script(script)
    page.goto(live_server + "/?preview=results-summary")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    page.wait_for_function("() => document.querySelector('[data-summary-preview]').naturalWidth === 1080")

    raw_ops = page.evaluate("window.__canvasOps")
    boxes = []
    for op in raw_ops:
        if not op["text"].strip():
            continue
        m = re.search(r"(\d+(?:\.\d+)?)px", op["font"])
        size = float(m.group(1)) if m else 20.0
        align = op["align"]
        if align == "center":
            left = op["x"] - op["width"] / 2
        elif align == "right":
            left = op["x"] - op["width"]
        else:
            left = op["x"]
        right = left + op["width"]
        if op["baseline"] == "middle":
            top, bottom = op["y"] - size * 0.6, op["y"] + size * 0.6
        else:
            top, bottom = op["y"] - size * 0.82, op["y"] + size * 0.22
        boxes.append({**op, "left": left, "right": right, "top": top, "bottom": bottom, "size": size})

    for i in range(len(boxes)):
        a = boxes[i]
        assert a["left"] >= 20 and a["right"] <= 1060, a
        for j in range(i + 1, len(boxes)):
            b = boxes[j]
            ix = min(a["right"], b["right"]) - max(a["left"], b["left"])
            iy = min(a["bottom"], b["bottom"]) - max(a["top"], b["top"])
            assert not (ix > 1.5 and iy > 1.5), f"Тексты перекрываются: {a['text']!r} и {b['text']!r} ({ix:.1f}x{iy:.1f})"

    num625 = next(b for b in boxes if b["text"] == "625")
    winrate = next(b for b in boxes if b["text"] == "56%")
    caption = next(b for b in boxes if b["text"] == "матчей вместе")

    assert abs(caption["left"] - num625["left"]) <= 2
    assert caption["top"] > num625["bottom"] - 2
    assert winrate["left"] > caption["right"] + 20
    assert winrate["size"] >= 76
    assert abs(winrate["y"] - num625["y"]) <= 2

    comm_big = next(b for b in boxes if b["text"].replace(" ", " ") == "20 482")
    inv_score = next((b for b in boxes if b["text"] == "63 : 48"), None)
    assert inv_score is None, "Плашка позывов должна быть убрана"
    inv_text = next((b for b in boxes if "Юра зовёт играть чаще" in b["text"] or "позывы" in b["text"]), None)
    assert inv_text is None, "Подписи позывов не должно быть на сводке"

    alt = preview.get_attribute("alt") or ""
    assert "позывы" not in alt and "Юра зовёт" not in alt


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_communication_media_real_counts_and_sender_split(page, live_server, theme):
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    page.goto(live_server + "/?preview=results-communication")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    slide = results.locator(".yr-slide").nth(4)
    assert slide.get_attribute("aria-label") == "Telegram: ритм и медиа"

    values = [v.replace(" ", " ").strip() for v in slide.locator(".yr-cards .yr-card strong").all_inner_texts()]
    assert values == ["3 744", "9 191", "274", "51", "64"], values

    lines = [l.strip() for l in slide.locator(".yr-media-split__line").all_inner_texts()]
    assert lines == [
        "Юра: 151 стикер, 32 голосовых, 27 кружочков",
        "Карина: 123 стикера, 19 голосовых, 37 кружочков",
    ], lines

    for sticker in slide.locator(".yr-sticker").all():
        sticker.scroll_into_view_if_needed()
    page.wait_for_function(
        "() => Array.from(document.querySelectorAll('.yr-slide')[4].querySelectorAll('.yr-sticker img')).every((i) => i.complete && i.naturalWidth > 0)"
    )

    # Make slide visible for contrast measurement
    page.evaluate("""() => {
        const track = document.querySelector('[data-results-track]');
        track.style.scrollBehavior = 'auto';
        track.scrollLeft = 4 * track.clientWidth;
    }""")
    page.wait_for_timeout(200)
    assert _contrast_to_surface(page, ".yr-media-split") >= 4.5

def test_home_note_stickers_keep_original_shiba(page, live_server):
    page.goto(live_server + "/")
    imgs = page.locator(".home-note__stickers img")
    assert imgs.count() == 2
    expected = [
        "fe0bf476c61712783f21ce5078060fee9deacb57889564e8d83faefe699471dd",
        "124dae42106444e2a2845f9868cb02b16dac2181417fe006b628354d7bd96203",
    ]
    import hashlib

    for idx, sha in enumerate(expected):
        src = imgs.nth(idx).get_attribute("src")
        resp = page.context.request.get(live_server + "/" + src)
        assert resp.status == 200
        assert hashlib.sha256(resp.body()).hexdigest() == sha
        page.wait_for_function(
            "(i) => document.querySelectorAll('.home-note__stickers img')[i].naturalWidth > 0",
            arg=idx,
        )


def test_top_animated_stickers_play_and_cleanup_on_exit(page, live_server):
    page.goto(live_server + "/?preview=results-communication")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    page.evaluate("""() => {
        const track = document.querySelector('[data-results-track]');
        track.style.scrollBehavior = 'auto';
        track.scrollLeft = 4 * track.clientWidth;
        track.dispatchEvent(new Event('scroll'));
    }""")
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('5 / 11')"
    )

    videos = page.locator(".yr-sticker__video")
    assert videos.count() == 2
    page.locator(".yr-sticker__lottie canvas").first.wait_for(state="attached", timeout=10000)
    assert page.locator(".yr-sticker__lottie canvas").count() == 1

    page.wait_for_function(
        "() => Array.from(document.querySelectorAll('.yr-sticker__video')).every((v) => v.readyState >= 2 && !v.paused)",
        timeout=10000,
    )

    playback = page.evaluate(
        """() => new Promise((resolve) => {
            const vs = Array.from(document.querySelectorAll('.yr-sticker__video'));
            const t0 = vs.map((v) => v.currentTime);
            setTimeout(() => {
                const t1 = vs.map((v) => v.currentTime);
                resolve({ advanced: t0.map((t, i) => t1[i] !== t), paused: vs.map((v) => v.paused) });
            }, 450);
        })"""
    )
    assert playback["advanced"] == [True, True], playback
    assert playback["paused"] == [False, False], playback

    lottie_moved = page.evaluate(
        """() => new Promise((resolve) => {
            const canvas = document.querySelector('.yr-sticker__lottie canvas');
            const sample = () => {
                const c = document.createElement('canvas');
                c.width = 64; c.height = 64;
                const ctx = c.getContext('2d');
                ctx.drawImage(canvas, 0, 0, 64, 64);
                return c.toDataURL();
            };
            const snap = sample();
            setTimeout(() => resolve(sample() !== snap), 450);
        })"""
    )
    assert lottie_moved, "Lottie-стикер не меняет кадры во время проигрывания"

    results.locator("[data-results-close]").click()
    page.locator("[data-results-picker]").wait_for(state="visible")
    stopped = page.evaluate(
        """() => ({
            videosPaused: Array.from(document.querySelectorAll('.yr-sticker__video')).every((v) => v.paused),
            lottieCleared: Array.from(document.querySelectorAll('.yr-sticker__lottie')).every((n) => !n.querySelector('canvas'))
        })"""
    )
    assert stopped == {"videosPaused": True, "lottieCleared": True}, stopped


def test_starters_slide_has_no_pause_subtitle(page, live_server):
    page.goto(live_server + "/?preview=results-communication")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    slide = results.locator(".yr-slide").nth(2)
    assert slide.get_attribute("aria-label") == "Telegram: новые разговоры"
    assert "новые разговоры после паузы больше 6 часов" not in slide.inner_text()
    text = slide.inner_text().replace("\u00a0", " ")
    assert "217" in text and "76" in text and "Карина" in text and "Юра" in text


def test_summary_draws_first_meeting_photo_from_gallery(page, live_server, tmp_path):
    import base64
    import json
    import struct
    import time
    import zlib
    from tests.helpers import PHOTO_CODE

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    def make_png_data_url(w, h, color):
        row = b"\x00" + bytes(color) * w
        raw = row * h
        ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
        png = (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(raw, 6))
            + chunk(b"IEND", b"")
        )
        return "data:image/png;base64," + base64.b64encode(png).decode("ascii")

    first_color = (214, 48, 72)
    second_color = (36, 96, 210)
    headers = {"Content-Type": "application/json", "X-Photo-Code": PHOTO_CODE}

    r1 = page.context.request.post(
        live_server + "/api/photos",
        data=json.dumps({"image": make_png_data_url(1080, 1440, first_color)}),
        headers=headers,
    )
    assert r1.ok, r1.text()
    time.sleep(0.05)
    r2 = page.context.request.post(
        live_server + "/api/photos",
        data=json.dumps({"image": make_png_data_url(1080, 1440, second_color)}),
        headers=headers,
    )
    assert r2.ok, r2.text()
    id1 = r1.json()["photo"]["id"]
    id2 = r2.json()["photo"]["id"]
    assert id1 != id2

    page.add_init_script(
        """{
            window.__summaryDrawn = [];
            const drawImage = CanvasRenderingContext2D.prototype.drawImage;
            CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
                if (this.canvas.width === 1080 && this.canvas.height === 1920) {
                    window.__summaryDrawn.push({src: image.currentSrc || image.src || '', args: args});
                }
                return drawImage.call(this, image, ...args);
            };
        }"""
    )
    page.goto(live_server + "/?preview=results-summary")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    page.wait_for_function("() => document.querySelector('[data-summary-preview]').naturalWidth === 1080")

    drawn = page.evaluate("window.__summaryDrawn")
    srcs = [d["src"] for d in drawn]
    photo_draws = [d for d in drawn if d["src"].endswith(f"/api/photos/{id1}")]
    assert photo_draws, srcs
    assert not any(s.endswith(f"/api/photos/{id2}") for s in srcs), srcs
    assert not any("agents-duo.jpg" in s for s in srcs), srcs
    args = photo_draws[-1]["args"]
    assert len(args) == 8, args
    assert abs(args[6] - 184.52) < 1.5 and abs(args[7] - 246.02) < 1.5, args

    with page.expect_download() as download_info:
        page.locator("[data-summary-download]").click()
    dl_path = tmp_path / "summary.png"
    download_info.value.save_as(str(dl_path))
    b64 = base64.b64encode(dl_path.read_bytes()).decode("ascii")
    pixels = page.evaluate(
        """async (b64) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + b64;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const read = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
            return { size: [img.naturalWidth, img.naturalHeight], center: read(835, 213), top: read(835, 95) };
        }""",
        b64,
    )
    assert pixels["size"] == [1080, 1920]
    frame_px = page.evaluate(
        """async (b64) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + b64;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            return Array.from(ctx.getImageData(834, 336, 1, 1).data).slice(0, 3);
        }""",
        b64,
    )
    assert all(v >= 245 for v in frame_px), frame_px
    for key in ("center", "top"):
        for got, exp in zip(pixels[key], first_color):
            assert abs(got - exp) <= 3, (key, pixels[key], first_color)


@pytest.mark.parametrize("width,height,theme", [(387, 846, "light"), (390, 844, "dark"), (1440, 900, "light")])
def test_matches_slide_photo_fits_without_inner_scroll(page, live_server, width, height, theme):
    page.set_viewport_size({"width": width, "height": height})
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    page.goto(live_server + "/?preview=results-valorant")
    results = page.locator("[data-results]")
    results.wait_for(state="visible")
    results.locator('[data-results-dot="2"]').click()
    page.wait_for_function(
        "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('3 / 8')"
    )
    page.locator(".yr-matches-hero img").evaluate("i => i.decode()")
    page.wait_for_timeout(300)
    m = page.evaluate("""() => {
        const s = document.querySelectorAll('.yr-slide')[2];
        const fig = s.querySelector('.yr-matches-hero').getBoundingClientRect();
        const big = s.querySelector('.yr-big').getBoundingClientRect();
        const label = s.querySelector('.yr-label').getBoundingClientRect();
        const nav = document.querySelector('.yr-nav').getBoundingClientRect();
        return {
            sh: s.scrollHeight, ch: s.clientHeight,
            sw: document.documentElement.scrollWidth, iw: window.innerWidth,
            figB: fig.bottom, bigT: big.top, bigB: big.bottom, labelT: label.top,
            labelB: label.bottom, navT: nav.top, figT: fig.top, srTop: s.getBoundingClientRect().top
        };
    }""")
    assert m["sh"] <= m["ch"] + 2, m
    assert m["sw"] <= m["iw"] + 1, m
    assert m["figB"] <= m["bigT"] + 1, m
    assert m["bigB"] <= m["labelT"] + 1, m
    assert m["labelB"] <= m["navT"] - 4, m
    assert m["figT"] >= m["srTop"], m


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_communication_pause_slide_after_streak_and_fit(page, live_server, theme):
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    for width, height in [(387, 846), (390, 844), (1440, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        page.goto(live_server + "/?preview=results-communication")
        results = page.locator("[data-results]")
        results.wait_for(state="visible")
        slides = results.locator(".yr-slide")
        assert slides.count() == 11
        assert slides.nth(6).get_attribute("aria-label") == "93 дня подряд"

        slide = slides.nth(7)
        assert slide.get_attribute("aria-label") == "Самая длинная пауза"
        assert slide.locator(".yr-big").inner_text().strip() == "5"
        assert slide.locator(".yr-label").inner_text().strip() == "дней без сообщений подряд"
        text = slide.inner_text().replace("\u00a0", " ")
        assert "19 по 23 февраля" in text
        assert "122 часа" in text and "5 суток и 2 часа" in text
        assert "40 из 314" in text
        assert "Прервала паузу" not in text and "Карина" not in text
        assert slide.locator(".yr-humor").count() == 0
        assert slide.locator(".yr-badge--telegram").count() == 1
        assert slide.locator(".yr-badge--discord").count() == 0

        assert slides.nth(8).get_attribute("aria-label") == "Огонёк TikTok — 303 дня"
        assert slides.nth(9).get_attribute("aria-label") == "Discord"
        assert slides.nth(10).get_attribute("aria-label") == "Наш словарь года"

        results.locator('[data-results-dot="7"]').click()
        page.wait_for_function(
            "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('8 / 11')"
        )
        page.wait_for_timeout(300)

        fit = page.evaluate("""() => {
            const s = document.querySelectorAll('.yr-slide')[7];
            const cards = s.querySelector('.yr-cards').getBoundingClientRect();
            const nav = document.querySelector('.yr-nav').getBoundingClientRect();
            return {
                sh: s.scrollHeight, ch: s.clientHeight,
                sw: document.documentElement.scrollWidth, iw: window.innerWidth,
                cardsB: cards.bottom, navT: nav.top
            };
        }""")
        assert fit["sh"] <= fit["ch"] + 2, fit
        assert fit["sw"] <= fit["iw"] + 1, fit
        assert fit["cardsB"] <= fit["navT"] - 4, fit

        assert _contrast_to_surface(page, ".yr-slide--pause .yr-caption") >= 4.5
        assert _contrast_to_surface(page, ".yr-slide--pause .yr-card span") >= 4.5


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_tiktok_streak_slide_content_order_and_fit(page, live_server, theme):
    page.add_init_script(
        "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
    )
    for width, height in [(373, 846), (387, 846), (390, 844), (1440, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        page.goto(live_server + "/?preview=results-communication")
        results = page.locator("[data-results]")
        results.wait_for(state="visible")
        slides = results.locator(".yr-slide")
        assert slides.count() == 11
        assert results.locator("[data-results-dot]").count() == 11
        assert slides.nth(6).get_attribute("aria-label") == "93 дня подряд"
        assert slides.nth(7).get_attribute("aria-label") == "Самая длинная пауза"

        slide = slides.nth(8)
        assert slide.get_attribute("aria-label") == "Огонёк TikTok — 303 дня"
        assert slide.locator(".yr-big").inner_text().strip() == "303"
        assert slide.locator(".yr-label").inner_text().strip() == "дня подряд горит наш огонёк"
        assert "дней подряд" not in slide.inner_text()
        text = slide.inner_text().replace(" ", " ")
        assert slide.locator(".yr-card").count() == 1
        assert slide.locator(".yr-card strong").inner_text().strip() == "1 раз"
        assert "потеряли мы его за всё время" in text
        assert "вот это — рекорд среди всех остальных" in text
        assert "среди всех остальных — это рекорд" not in text
        assert "1 раз скинули один и тот же тикток одновременно" in text
        assert "один видос попался в разные рекомендации" not in text
        assert slide.locator(".yr-tiktok__match-note").count() == 0
        assert "шанс на такое событие — около 0,03%" in text and "3 200" in text
        assert "шанс за день" not in text
        assert "1 к 310" not in text
        assert "ниже, чем выбить нож из одного кейса в CS" in text
        assert "в лотерее" not in text
        assert slide.locator(".yr-humor").count() == 0
        assert slide.locator(".yr-badge--tiktok").count() == 1
        assert slide.locator(".yr-badge--discord").count() == 0
        assert slide.locator(".yr-badge--telegram").count() == 0

        tt_img = slide.locator(".yr-badge--tiktok img")
        fl_img = slide.locator(".yr-flame img")
        assert tt_img.get_attribute("src") == "assets/icons/tiktok.svg"
        assert fl_img.get_attribute("src") == "assets/icons/flame.svg"
        tt_img.evaluate("i => i.decode()")
        fl_img.evaluate("i => i.decode()")
        assert tt_img.evaluate("i => i.naturalWidth") > 0
        assert fl_img.evaluate("i => i.naturalWidth") > 0

        assert slides.nth(9).get_attribute("aria-label") == "Discord"
        assert slides.nth(10).get_attribute("aria-label") == "Наш словарь года"

        results.locator('[data-results-dot="8"]').click()
        page.wait_for_function(
            "() => document.querySelector('[data-results-counter]').textContent.trim().startsWith('9 / 11')"
        )
        page.wait_for_timeout(300)

        fit = page.evaluate("""() => {
            const s = document.querySelectorAll('.yr-slide')[8];
            const cards = s.querySelector('.yr-cards').getBoundingClientRect();
            const cardW = s.querySelector('.yr-card').getBoundingClientRect().width;
            const matchRect = s.querySelector('.yr-tiktok__match').getBoundingClientRect();
            const chanceB = s.querySelector('.yr-tiktok__match-chance').getBoundingClientRect().bottom;
            const compareT = s.querySelector('.yr-tiktok__match-compare').getBoundingClientRect().top;
            const row = s.querySelector('.yr-tiktok__row').getBoundingClientRect();
            const kicker = s.querySelector('.yr-kicker').getBoundingClientRect();
            const nav = document.querySelector('.yr-nav').getBoundingClientRect();
            return {
                sh: s.scrollHeight, ch: s.clientHeight,
                sw: document.documentElement.scrollWidth, iw: window.innerWidth,
                cardsB: cards.bottom, cardW, gridW: cards.width, matchT: matchRect.top, matchB: matchRect.bottom, chanceB, compareT, rowB: row.bottom, kickerB: kicker.bottom, navT: nav.top
            };
        }""")
        assert fit["sh"] <= fit["ch"] + 2, fit
        assert fit["sw"] <= fit["iw"] + 1, fit
        assert fit["kickerB"] <= fit["rowB"], fit
        assert fit["cardsB"] <= fit["navT"] - 4, fit
        assert abs(fit["cardW"] - fit["gridW"]) < 2, fit
        assert fit["matchT"] >= fit["cardsB"] - 1, fit
        assert fit["matchB"] <= fit["navT"] - 6, fit
        assert fit["compareT"] >= fit["chanceB"] - 1, fit
        chance_lines = page.evaluate("""() => {
            const el = document.querySelector('.yr-tiktok__match-chance');
            const r = document.createRange();
            r.selectNodeContents(el);
            return Array.from(r.getClientRects()).filter(x => x.width > 1).length;
        }""")
        assert 1 <= chance_lines <= 2, f"Chance text wrapped into {chance_lines} lines at {width}x{height} {theme}"

        assert _contrast_to_surface(page, ".yr-tiktok .yr-label") >= 4.5
        assert _contrast_to_surface(page, ".yr-tiktok .yr-card span") >= 4.5
        assert _contrast_to_surface(page, ".yr-tiktok .yr-kicker") >= 4.5
        assert _contrast_to_surface(page, ".yr-tiktok__match-fact") >= 4.5
        assert _contrast_to_surface(page, ".yr-tiktok__match-chance") >= 4.5
        assert _contrast_to_surface(page, ".yr-tiktok__match-compare") >= 4.5


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_summary_includes_tiktok_streak_and_badges(page, live_server, theme):
    page.add_init_script(
        "window.localStorage.setItem('countdownTheme', '" + theme + "');"
        "window.__sumTexts = [];"
        "window.__sumImgs = [];"
        "window.__sumImgsFull = [];"
        "window.__sumTextsFull = [];"
        "const ft = CanvasRenderingContext2D.prototype.fillText;"
        "const di = CanvasRenderingContext2D.prototype.drawImage;"
        "CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {"
        "  if (this.canvas.width === 1080 && this.canvas.height === 1920) { window.__sumTexts.push(String(text)); window.__sumTextsFull.push({text: String(text), args: args}); }"
        "  return ft.call(this, text, ...args);"
        "};"
        "CanvasRenderingContext2D.prototype.drawImage = function (img, ...args) {"
        "  if (this.canvas.width === 1080 && this.canvas.height === 1920) { window.__sumImgs.push(img.currentSrc || img.src || ''); window.__sumImgsFull.push({src: img.currentSrc || img.src || '', args: args}); }"
        "  return di.call(this, img, ...args);"
        "};"
    )
    page.goto(live_server + "/?preview=results-summary")
    preview = page.locator("[data-summary-preview]")
    preview.wait_for(state="visible")
    page.wait_for_function("() => document.querySelector('[data-summary-preview]').naturalWidth === 1080")

    texts = page.evaluate("window.__sumTexts")
    imgs = page.evaluate("window.__sumImgs")
    assert "303" in texts, texts
    assert "93 880" in [t.replace("\u00a0", " ") for t in texts]
    assert "305" in texts
    assert "в TikTok" in texts
    assert "дня подряд" in texts
    assert "дней подряд" not in texts
    assert "огонёк в TikTok" not in texts
    assert any(s.endswith("assets/icons/tiktok.svg") for s in imgs), imgs
    assert any(s.endswith("assets/icons/flame.svg") for s in imgs), imgs
    assert "63 : 48" not in texts
    assert "Почти год были на расстоянии," in texts and "а теперь уже рядом." in texts
    assert all("наш 2026" not in t for t in texts)

    alt = preview.get_attribute("alt") or ""
    assert "303" in alt and "TikTok" in alt

    texts_full = page.evaluate("window.__sumTextsFull")
    imgs_full = page.evaluate("window.__sumImgsFull")
    num303_x = [op["args"][0] for op in texts_full if op["text"] == "303"][0]
    flame_draws = [op for op in imgs_full if op["src"].endswith("assets/icons/flame.svg")]
    assert flame_draws, imgs_full
    flame_x = flame_draws[0]["args"][0]
    assert flame_x < num303_x, (flame_x, num303_x)


def test_communication_picker_and_cover_include_tiktok_icon(page, live_server):
    page.set_viewport_size({"width": 373, "height": 846})
    page.goto(live_server + "/?preview=results")
    picker = page.locator("[data-results-picker]")
    picker.wait_for(state="visible")
    card = picker.locator('[data-results-chapter="communication"]')
    badges = card.locator(".yr-picker-choice__icons .yr-badge")
    assert badges.count() == 3
    assert card.locator(".yr-badge--telegram").count() == 1
    assert card.locator(".yr-badge--discord").count() == 1
    assert card.locator(".yr-badge--tiktok").count() == 1
    tt_img = card.locator(".yr-badge--tiktok img")
    assert tt_img.get_attribute("src") == "assets/icons/tiktok.svg"
    tt_img.evaluate("i => i.decode()")
    assert tt_img.evaluate("i => i.naturalWidth") > 0

    fit = card.evaluate("""(el) => {
        const icons = el.querySelector('.yr-picker-choice__icons').getBoundingClientRect();
        const arrow = el.querySelector('.yr-picker-choice__arrow').getBoundingClientRect();
        return { sw: el.scrollWidth, cw: el.clientWidth, iconsR: icons.right, arrowL: arrow.left, iconsL: icons.left, cardL: el.getBoundingClientRect().left };
    }""")
    assert fit["sw"] <= fit["cw"] + 1, fit
    assert fit["iconsR"] <= fit["arrowL"], fit

    page.goto(live_server + "/?preview=results-communication")
    page.locator("[data-results]").wait_for(state="visible")
    cover = page.locator(".yr-slide").first
    assert cover.locator(".yr-kicker .yr-badge--telegram").count() == 1
    assert cover.locator(".yr-kicker .yr-badge--discord").count() == 1
    assert cover.locator(".yr-kicker .yr-badge--tiktok").count() == 1
