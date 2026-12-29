import base64
import re
import struct

from tests.helpers import PNG_BASE64


def _open_booth_with_photo(page, live_server, test_png):
    page.goto(live_server + "/?preview=photo")
    overlay = page.locator("[data-photo-overlay]")
    overlay.wait_for(state="visible")
    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")


def test_sticker_library_manifest_and_files_exist(page, live_server):
    page.goto(live_server + "/")
    summary = page.evaluate(
        """() => {
            const lib = window.STICKER_LIBRARY;
            if (!lib) return null;
            const types = {};
            lib.items.forEach((it) => { types[it.type] = (types[it.type] || 0) + 1; });
            return {
                total: lib.total,
                messages: lib.messages,
                count: lib.items.length,
                sumCounts: lib.items.reduce((acc, it) => acc + it.count, 0),
                types: types,
                urls: Array.from(new Set(lib.items.flatMap((it) => [it.src, it.preview])))
            };
        }"""
    )
    assert summary is not None
    assert summary["total"] == 74
    assert summary["count"] == 74
    assert summary["messages"] == 270
    assert summary["sumCounts"] == 270
    assert summary["types"] == {"image": 39, "video": 27, "lottie": 8}

    for url in summary["urls"]:
        response = page.context.request.get(live_server + "/" + url.lstrip("/"))
        assert response.status == 200, url
        assert len(response.body()) > 0, url


def test_polaroid_booth_requires_photo_and_renders_library(page, live_server, test_png):
    page.goto(live_server + "/?preview=photo")
    page.locator("[data-photo-overlay]").wait_for(state="visible")

    page.locator("[data-pe-open-booth]").click()
    assert page.locator("[data-pe-overlay]").is_hidden()
    assert "кадр" in page.locator("[data-photo-hint]").inner_text().lower()

    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")
    page.locator("[data-pe-open-booth]").click()

    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")
    assert editor.locator(".pe-pick").count() == 20
    assert editor.locator("[data-pe-count]").inner_text().strip() == "2 стикера"

    editor.locator('[data-pe-tab="yura"]').click()
    assert editor.locator(".pe-pick").count() > 0
    yura_flags = editor.locator(".pe-pick").evaluate_all(
        "(nodes) => nodes.every((n) => Number(n.getAttribute('data-pe-yura')) > 0)"
    )
    assert yura_flags

    editor.locator('[data-pe-tab="karina"]').click()
    karina_flags = editor.locator(".pe-pick").evaluate_all(
        "(nodes) => nodes.length > 0 && nodes.every((n) => Number(n.getAttribute('data-pe-karina')) > 0)"
    )
    assert karina_flags

    editor.locator('[data-pe-tab="all"]').click()
    for _ in range(4):
        more = editor.locator("[data-pe-more]")
        if more.is_visible():
            more.click()
    assert editor.locator(".pe-pick").count() == 74
    assert editor.locator("[data-pe-more]").is_hidden()


def test_polaroid_sticker_limits_animation_controls_and_escape(page, live_server, test_png):
    _open_booth_with_photo(page, live_server, test_png)
    page.locator("[data-pe-open-booth]").click()
    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")

    for _ in range(4):
        more = editor.locator("[data-pe-more]")
        if more.is_visible():
            more.click()

    editor.locator('.pe-pick[data-pe-type="lottie"]').first.click()
    editor.locator('.pe-sticker[data-type="lottie"] canvas').first.wait_for(state="attached")
    editor.locator('.pe-pick[data-pe-type="video"]').first.click()
    editor.locator('.pe-sticker[data-type="video"] video').first.wait_for(state="attached")
    assert editor.locator(".pe-sticker").count() == 4
    assert editor.locator(".pe-pick:not([disabled])").count() == 0

    editor.locator("[data-pe-caption]").fill("Наш тестовый кадр")
    editor.locator("[data-pe-note]").fill("26 декабря")
    assert editor.locator("[data-pe-caption-text]").inner_text() == "Наш тестовый кадр"
    assert editor.locator("[data-pe-note-text]").inner_text() == "26 декабря"

    editor.locator("[data-pe-bigger]").click()
    editor.locator("[data-pe-rotate-right]").click()
    editor.locator("[data-pe-remove-sticker]").click()
    assert editor.locator(".pe-sticker").count() == 3
    editor.locator("[data-pe-undo]").click()
    assert editor.locator(".pe-sticker").count() == 4

    page.keyboard.press("Escape")
    editor.wait_for(state="hidden")
    assert page.locator("[data-photo-overlay]").is_visible()


def test_polaroid_presets_and_added_stickers_do_not_cover_caption(page, live_server, test_png):
    _open_booth_with_photo(page, live_server, test_png)
    page.locator("[data-pe-open-booth]").click()
    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")

    for _ in range(4):
        more = editor.locator("[data-pe-more]")
        if more.is_visible():
            more.click()

    picks = editor.locator(".pe-pick")
    total_picks = picks.count()
    for i in range(0, total_picks, max(1, total_picks // 6)):
        if editor.locator(".pe-sticker").count() >= 4:
            editor.locator("[data-pe-remove-sticker]").click()
        editor.locator(".pe-pick").nth(i).click()
        overlap = page.evaluate(
            """() => {
                const cap = document.querySelector('[data-pe-caption-box]').getBoundingClientRect();
                const stickers = Array.from(document.querySelectorAll('.pe-sticker:not(.is-hidden)'));
                return stickers.filter((el) => {
                    const r = el.getBoundingClientRect();
                    return r.left < cap.right && r.right > cap.left && r.top < cap.bottom && r.bottom > cap.top;
                }).length;
            }"""
        )
        assert overlap == 0


def test_polaroid_download_png_1080x1350_and_save_copy_without_code(page, live_server, test_png):
    _open_booth_with_photo(page, live_server, test_png)
    page.locator("[data-pe-open-booth]").click()
    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")

    with page.expect_download(timeout=20000) as download_info:
        editor.locator("[data-pe-download]").click()
    download = download_info.value
    path = download.path()
    with open(path, "rb") as fh:
        header = fh.read(24)
    assert header[:8] == b"\x89PNG\r\n\x1a\n"
    assert struct.unpack(">II", header[16:24]) == (1080, 1350)

    editor.locator("[data-pe-save]").click()
    editor.locator("[data-pe-status]").filter(has_text="сохранена").wait_for(state="visible", timeout=15000)
    assert editor.locator("[data-pe-save]").is_enabled()

    photos = page.context.request.get(live_server + "/api/photos").json()["photos"]
    assert len(photos) == 1
    assert photos[0]["width"] == 1080
    assert photos[0]["height"] == 1350
    raw = page.context.request.get(live_server + photos[0]["url"])
    assert raw.status == 200
    assert raw.body()[:3] == b"\xff\xd8\xff"


def test_polaroid_tape_straddles_photo_top_in_preview_and_png(page, live_server, test_png):
    _open_booth_with_photo(page, live_server, test_png)
    page.locator("[data-pe-open-booth]").click()
    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")
    page.evaluate("() => document.fonts.ready")
    page.wait_for_timeout(300)

    dom = editor.evaluate(
        """(root) => {
            const card = root.querySelector('[data-pe-polaroid]');
            const tape = card.querySelector('[data-pe-tape]');
            const wrap = card.querySelector('.pe-photo-wrap');
            const layer = card.querySelector('[data-pe-sticker-layer]');
            const csTape = getComputedStyle(tape);
            const tapeTop = parseFloat(csTape.top);
            const tapeH = parseFloat(csTape.height);
            const photoTop = parseFloat(getComputedStyle(wrap).top);
            return {
                tapeCenter: tapeTop, tapeH, photoTop,
                tapeVisualTop: tapeTop - tapeH / 2,
                tapeVisualBottom: tapeTop + tapeH / 2,
                visible: csTape.display !== 'none' && !tape.classList.contains('is-hidden'),
                tapeZ: parseFloat(csTape.zIndex) || 0,
                wrapZ: parseFloat(getComputedStyle(wrap).zIndex) || 0,
                layerZ: parseFloat(getComputedStyle(layer).zIndex) || 0
            };
        }"""
    )
    assert dom["visible"]
    assert abs(dom["tapeCenter"] - dom["photoTop"]) <= 1.5, dom
    assert dom["tapeH"] >= 8, dom
    assert dom["tapeVisualTop"] < dom["photoTop"] - dom["tapeH"] * 0.35, dom
    assert dom["tapeVisualBottom"] > dom["photoTop"] + dom["tapeH"] * 0.35, dom
    assert dom["wrapZ"] < dom["tapeZ"] < dom["layerZ"], dom

    with page.expect_download(timeout=20000) as download_info:
        editor.locator("[data-pe-download]").click()
    with open(download_info.value.path(), "rb") as fh:
        b64 = base64.b64encode(fh.read()).decode("ascii")

    samples = page.evaluate(
        """async (b64png) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + b64png;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            function px(x, y) {
                return Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
            }
            function dist(a, b) {
                return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
            }
            return {
                size: [c.width, c.height],
                paperTape: px(540, 76), paperBare: px(100, 76),
                photoTape: px(540, 104), photoBare: px(100, 104),
                paperDist: dist(px(540, 76), px(100, 76)),
                photoDist: dist(px(540, 104), px(100, 104))
            };
        }""",
        b64,
    )
    assert samples["size"] == [1080, 1350]
    assert samples["paperDist"] > 40, samples
    assert samples["photoDist"] > 40, samples


def test_polaroid_from_gallery_preserves_original_and_refreshes_grid(page, live_server):
    seed = page.context.request.post(
        live_server + "/api/photos",
        data={
            "image": "data:image/png;base64," + PNG_BASE64,
            "width": 1,
            "height": 1,
            "caption": "Первый кадр",
        },
    )
    assert seed.status == 201

    page.goto(live_server + "/?preview=gallery")
    gallery = page.locator("[data-gallery-overlay]")
    gallery.wait_for(state="visible")
    card = gallery.locator(".gallery-card").first
    card.wait_for(state="visible")
    card.locator("[data-pe-open]").click()

    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")
    page.wait_for_function(
        "() => { const img = document.querySelector('[data-pe-photo]'); return img && img.complete && img.naturalWidth > 0; }"
    )
    editor.locator("[data-pe-caption]").fill("Версия со стикерами")
    editor.locator("[data-pe-save]").click()
    editor.locator("[data-pe-status]").filter(has_text="сохранена").wait_for(state="visible", timeout=15000)

    page.wait_for_function("document.querySelectorAll('.gallery-card').length === 2")
    editor.locator("[data-pe-close]").click()
    editor.wait_for(state="hidden")
    assert gallery.is_visible()

    photos = page.context.request.get(live_server + "/api/photos").json()["photos"]
    assert len(photos) == 2
    originals = [p for p in photos if p["width"] == 1 and p["height"] == 1]
    copies = [p for p in photos if p["width"] == 1080 and p["height"] == 1350]
    assert len(originals) == 1
    assert len(copies) == 1
    assert copies[0]["caption"] == "Версия со стикерами"


def test_polaroid_drag_templates_and_undo(page, live_server, test_png):
    _open_booth_with_photo(page, live_server, test_png)
    page.locator("[data-pe-open-booth]").click()
    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")

    first = editor.locator(".pe-sticker").first
    before_left = first.evaluate("(el) => parseFloat(el.style.left)")
    box = first.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] / 2 + 40, box["y"] + box["height"] / 2 - 20, steps=6)
    page.mouse.up()
    after_left = first.evaluate("(el) => parseFloat(el.style.left)")
    assert after_left > before_left + 3

    editor.locator("[data-pe-undo]").click()
    reverted_left = editor.locator(".pe-sticker").first.evaluate("(el) => parseFloat(el.style.left)")
    assert abs(reverted_left - before_left) < 0.5

    editor.locator('[data-template="film"]').click()
    assert editor.locator(".pe-sticker").first.is_hidden()
    assert editor.locator("[data-pe-tape]").is_visible()

    editor.locator('[data-template="clean"]').click()
    assert editor.locator("[data-pe-tape]").is_hidden()

    editor.locator('[data-template="stickers"]').click()
    assert editor.locator(".pe-sticker").first.is_visible()

    editor.locator('[data-paper="#f9dfe7"]').click()
    page.wait_for_function(
        "() => getComputedStyle(document.querySelector('[data-pe-polaroid]')).backgroundColor === 'rgb(249, 223, 231)'"
    )

    editor.locator('[data-fit="contain"]').click()
    fit = editor.locator("[data-pe-photo]").evaluate("el => getComputedStyle(el).objectFit")
    assert fit == "contain"

    editor.locator('[data-light="warm"]').click()
    flt = editor.locator("[data-pe-photo]").evaluate("el => getComputedStyle(el).filter")
    assert "sepia" in flt


def test_polaroid_layout_both_themes_and_sizes(page, live_server, test_png):
    for theme in ("light", "dark"):
        page.add_init_script(
            "try { window.localStorage.setItem('countdownTheme', '" + theme + "'); } catch (e) {}"
        )
        for width, height in ((1440, 900), (390, 844)):
            page.set_viewport_size({"width": width, "height": height})
            _open_booth_with_photo(page, live_server, test_png)
            page.locator("[data-pe-open-booth]").click()
            editor = page.locator("[data-pe-overlay]")
            editor.wait_for(state="visible")
            page.locator("[data-pe-photo]").wait_for(state="visible")
            page.wait_for_function(
                "() => { const i = document.querySelector('[data-pe-photo]'); return i.complete && i.naturalWidth > 0; }"
            )

            metrics = page.evaluate(
                """() => {
                    const d = document.querySelector('[data-pe-dialog]').getBoundingClientRect();
                    const p = document.querySelector('[data-pe-polaroid]').getBoundingClientRect();
                    return { top: d.top, bottom: d.bottom, left: d.left, right: d.right,
                             dialogScrollW: document.querySelector('[data-pe-dialog]').scrollWidth,
                             polaroidW: p.width, polaroidH: p.height,
                             innerW: window.innerWidth, innerH: window.innerHeight };
                }"""
            )
            assert metrics["left"] >= -1
            assert metrics["right"] <= width + 1
            assert metrics["top"] >= -1
            assert metrics["bottom"] <= height + 1
            assert metrics["dialogScrollW"] <= width + 1
            assert abs(metrics["polaroidH"] / metrics["polaroidW"] - 1.25) < 0.02

            editor.locator('[data-pe-tab="karina"]').click()
            editor.locator(".pe-pick").nth(1).click()
            editor.locator("[data-pe-download]").scroll_into_view_if_needed()
            assert editor.locator("[data-pe-download]").is_visible()
            editor.locator("[data-pe-close]").click()
            editor.wait_for(state="hidden")


def test_polaroid_every_preview_matches_its_source(page, live_server):
    page.goto(live_server + "/")
    page.add_script_tag(url=live_server + "/assets/vendor/lottie.min.js")
    results = page.evaluate(
        """async () => {
            const items = window.STICKER_LIBRARY.items.filter((it) => it.type !== 'image');
            const tgsCache = {};
            const blobUrls = {};
            function alphaCount(src, w, h) {
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                const x = c.getContext('2d');
                x.drawImage(src, 0, 0, w, h);
                const d = x.getImageData(0, 0, w, h).data;
                let non = 0;
                for (let i = 3; i < d.length; i += 4) if (d[i] > 10) non++;
                return non;
            }
            function drawFitted(ctx, src, sw, sh, size) {
                ctx.fillStyle = '#808080';
                ctx.fillRect(0, 0, size, size);
                const scale = Math.min(size / sw, size / sh);
                const dw = sw * scale, dh = sh * scale;
                ctx.drawImage(src, (size - dw) / 2, (size - dh) / 2, dw, dh);
            }
            function mae(a, b) {
                const d1 = a.getContext('2d').getImageData(0, 0, 48, 48).data;
                const d2 = b.getContext('2d').getImageData(0, 0, 48, 48).data;
                let sum = 0;
                for (let i = 0; i < d1.length; i += 4) {
                    sum += Math.abs(d1[i] - d2[i]) + Math.abs(d1[i+1] - d2[i+1]) + Math.abs(d1[i+2] - d2[i+2]);
                }
                return sum / (48 * 48 * 3);
            }
            async function getBlobUrl(src) {
                if (!blobUrls[src]) {
                    const buf = await (await fetch('/' + src)).arrayBuffer();
                    blobUrls[src] = URL.createObjectURL(new Blob([buf], { type: 'video/webm' }));
                }
                return blobUrls[src];
            }
            async function lottieAtFractions(data, fractions, size) {
                const holder = document.createElement('div');
                holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:' + size + 'px;height:' + size + 'px';
                document.body.appendChild(holder);
                const anim = window.lottie.loadAnimation({
                    container: holder, renderer: 'canvas', loop: false, autoplay: false, animationData: data
                });
                await new Promise((res) => {
                    anim.addEventListener('DOMLoaded', res);
                    setTimeout(res, 1500);
                });
                const total = (data.op || 60) - (data.ip || 0);
                let chosen = Math.floor(total * fractions[0]);
                const nextPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                for (const frac of fractions) {
                    const f = Math.floor(total * frac);
                    anim.goToAndStop(f, true);
                    await nextPaint();
                    const lc = holder.querySelector('canvas');
                    if (alphaCount(lc, 64, 64) > 120) { chosen = f; break; }
                }
                anim.goToAndStop(chosen, true);
                await nextPaint();
                const lc = holder.querySelector('canvas');
                const c = document.createElement('canvas');
                c.width = size; c.height = size;
                c.getContext('2d').drawImage(lc, 0, 0, lc.width || size, lc.height || size, 0, 0, size, size);
                anim.destroy();
                holder.remove();
                return c;
            }
            async function sourceInfo(it) {
                if (it.type === 'video') {
                    const url = await getBlobUrl(it.src);
                    const v = document.createElement('video');
                    v.muted = true; v.playsInline = true; v.loop = false; v.preload = 'auto'; v.src = url;
                    document.body.appendChild(v);
                    await new Promise((res, rej) => {
                        v.onloadeddata = res;
                        v.onerror = () => rej(new Error('video_load'));
                        setTimeout(res, 2000);
                    });
                    const frameCanvas = await new Promise((resolve) => {
                        let settled = false;
                        function grab() {
                            if (settled) return;
                            const c = document.createElement('canvas');
                            c.width = 256; c.height = 256;
                            c.getContext('2d').drawImage(v, 0, 0, v.videoWidth || 512, v.videoHeight || 512, 0, 0, 256, 256);
                            settled = true;
                            v.pause(); v.remove();
                            resolve(c);
                        }
                        function cb(now, meta) {
                            if (settled) return;
                            if (meta.mediaTime >= 0.2) { grab(); return; }
                            v.requestVideoFrameCallback(cb);
                        }
                        v.addEventListener('ended', grab, { once: true });
                        setTimeout(grab, 3500);
                        v.requestVideoFrameCallback(cb);
                        v.play().catch(() => {});
                    });
                    const c = document.createElement('canvas');
                    c.width = 48; c.height = 48;
                    drawFitted(c.getContext('2d'), frameCanvas, 256, 256, 48);
                    return { canvas: c, non: alphaCount(frameCanvas, 64, 64) };
                }
                if (!tgsCache[it.src]) {
                    tgsCache[it.src] = fetch('/' + it.src).then((r) => r.arrayBuffer()).then((buf) => {
                        return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
                    });
                }
                const data = await tgsCache[it.src];
                const full = await lottieAtFractions(data, [0.3, 0.5, 0.15, 0.65], 256);
                const c = document.createElement('canvas');
                c.width = 48; c.height = 48;
                drawFitted(c.getContext('2d'), full, 256, 256, 48);
                return { canvas: c, non: alphaCount(full, 64, 64) };
            }
            async function previewCanvas(it) {
                const img = new Image();
                img.src = '/' + it.preview;
                await img.decode();
                const full = document.createElement('canvas');
                full.width = 256; full.height = 256;
                full.getContext('2d').drawImage(img, 0, 0, img.naturalWidth || 256, img.naturalHeight || 256, 0, 0, 256, 256);
                const c = document.createElement('canvas');
                c.width = 48; c.height = 48;
                drawFitted(c.getContext('2d'), full, 256, 256, 48);
                return c;
            }
            const out = [];
            for (const it of items) {
                const si = await sourceInfo(it);
                const pc = await previewCanvas(it);
                out.push({ id: it.id, type: it.type, mae: mae(si.canvas, pc), non: si.non });
            }
            Object.values(blobUrls).forEach((u) => URL.revokeObjectURL(u));
            return out;
        }"""
    )
    mismatches = [r for r in results if r["mae"] >= 8.0 or r["non"] < 60]
    assert not mismatches, "Превью не совпадает с содержимым src или источник пуст: %s" % sorted(mismatches, key=lambda r: -r["mae"])[:8]


def test_polaroid_rotate_clockwise_and_counterclockwise(page, live_server, test_png):
    _open_booth_with_photo(page, live_server, test_png)
    page.locator("[data-pe-open-booth]").click()
    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")

    first = editor.locator(".pe-sticker").first
    first.click()

    def rotation():
        transform = first.evaluate("(el) => el.style.transform")
        match = re.search(r"rotate\((-?[\d.]+)deg\)", transform)
        assert match, transform
        return float(match.group(1))

    initial = rotation()
    editor.locator("[data-pe-rotate-right]").click()
    assert rotation() == initial + 15

    editor.locator("[data-pe-rotate-left]").click()
    editor.locator("[data-pe-rotate-left]").click()
    assert rotation() == initial - 15

    editor.locator("[data-pe-undo]").click()
    assert rotation() == initial


def test_polaroid_caption_default_text_select_drag_scale_and_rotate(page, live_server, test_png):
    page.goto(live_server + "/?preview=photo")
    page.locator("[data-photo-overlay]").wait_for(state="visible")
    page.set_input_files("[data-photo-file]", str(test_png))
    page.locator("[data-photo-preview]").wait_for(state="visible")
    page.locator("[data-pe-open-booth]").click()

    editor = page.locator("[data-pe-overlay]")
    editor.wait_for(state="visible")
    caption_box = editor.locator("[data-pe-caption-box]")
    default_title = editor.locator("[data-pe-caption-text]").inner_text()
    assert default_title.startswith("Встретились в "), default_title

    caption_box.click(force=True)
    assert "is-selected" in (caption_box.get_attribute("class") or "")

    def caption_matrix_a():
        matrix = caption_box.evaluate("el => getComputedStyle(el).transform")
        m = re.search(r"matrix\(([^,]+)", matrix)
        assert m, matrix
        return float(m.group(1))

    def caption_box_xy():
        return caption_box.bounding_box()

    before_box = caption_box_xy()
    cx = before_box["x"] + before_box["width"] / 2
    cy = before_box["y"] + before_box["height"] / 2
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx - 35, cy - 30, steps=5)
    page.mouse.up()
    after_box = caption_box_xy()
    assert abs(after_box["x"] - before_box["x"]) > 15

    a0 = caption_matrix_a()
    editor.locator("[data-pe-bigger]").click()
    assert caption_matrix_a() > a0 + 0.05

    def caption_rotation():
        transform = caption_box.evaluate("(el) => el.style.transform")
        m = re.search(r"rotate\((-?[\d.]+)deg\)", transform)
        assert m, transform
        return float(m.group(1))

    r0 = caption_rotation()
    editor.locator("[data-pe-rotate-right]").click()
    assert caption_rotation() == r0 + 15
    editor.locator("[data-pe-rotate-left]").click()
    assert caption_rotation() == r0

    editor.locator("[data-pe-rotate-left]").click()
    assert caption_rotation() == r0 - 15
    editor.locator("[data-pe-undo]").click()
    assert caption_rotation() == r0
