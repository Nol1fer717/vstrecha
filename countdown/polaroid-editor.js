(function () {
  "use strict";

  var MAX_STICKERS = 4;
  var PAGE_SIZE = 20;
  var HISTORY_LIMIT = 30;
  var EXPORT_W = 1080;
  var EXPORT_H = 1350;

  var library = (window.STICKER_LIBRARY && Array.isArray(window.STICKER_LIBRARY.items))
    ? window.STICKER_LIBRARY.items.slice()
    : [];

  var overlay = document.querySelector("[data-pe-overlay]");
  if (!overlay) return;

  var polaroid = overlay.querySelector("[data-pe-polaroid]");
  var photoImg = overlay.querySelector("[data-pe-photo]");
  var tape = overlay.querySelector("[data-pe-tape]");
  var captionBox = overlay.querySelector("[data-pe-caption-box]");
  var captionText = overlay.querySelector("[data-pe-caption-text]");
  var noteText = overlay.querySelector("[data-pe-note-text]");
  var layer = overlay.querySelector("[data-pe-sticker-layer]");
  var countLabel = overlay.querySelector("[data-pe-count]");
  var selectedHint = overlay.querySelector("[data-pe-selected-hint]");
  var limitHint = overlay.querySelector("[data-pe-limit-hint]");
  var libraryGrid = overlay.querySelector("[data-pe-library]");
  var moreBtn = overlay.querySelector("[data-pe-more]");
  var captionInput = overlay.querySelector("[data-pe-caption]");
  var noteInput = overlay.querySelector("[data-pe-note]");
  var showCaptionInput = overlay.querySelector("[data-pe-show-caption]");
  var saveBtn = overlay.querySelector("[data-pe-save]");
  var downloadBtn = overlay.querySelector("[data-pe-download]");
  var statusNode = overlay.querySelector("[data-pe-status]");
  var toastNode = document.querySelector("[data-pe-toast]");
  var closeBtn = overlay.querySelector("[data-pe-close]");

  var state = null;
  var source = { src: "", caption: "", note: "" };
  var history = [];
  var selectedIndex = -1;
  var selectedKind = null;
  var activeTab = "all";
  var shownCount = PAGE_SIZE;
  var nextUid = 1;
  var domMap = {};
  var lottieScriptPromise = null;
  var tgsCache = {};
  var toastTimer = null;
  var saving = false;
  var lastFocused = null;
  var drag = null;

  var LIGHT_FILTERS = {
    original: "none",
    warm: "sepia(0.18) saturate(1.08)",
    soft: "contrast(0.94) saturate(0.86) brightness(1.05)"
  };

  var TEMPLATE_ROTATIONS = {
    stickers: -1.2,
    film: -2.2,
    clean: 0
  };

  function toAbs(rel) {
    try {
      return new URL(rel, window.location.href).href;
    } catch (e) {
      return rel;
    }
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function snapshot() {
    if (!state) return;
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function toast(text) {
    if (!toastNode) return;
    toastNode.textContent = text;
    toastNode.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastNode.classList.remove("is-visible");
    }, 2600);
  }

  function setStatus(text) {
    if (statusNode) statusNode.textContent = text || "";
  }

  function defaultState() {
    var imagePicks = library.filter(function (it) { return it.type === "image"; }).slice(0, 2);
    var stickers = imagePicks.map(function (it, index) {
      return {
        uid: nextUid++,
        id: it.id,
        src: it.src,
        preview: it.preview,
        type: it.type,
        x: index === 0 ? 16 : 84,
        y: 60,
        size: 18,
        rotation: index === 0 ? -8 : 8
      };
    });
    return {
      template: "stickers",
      paper: "#fffaf7",
      caption: String(source.caption || "Встретились").replace(/^Встретимся/, "Встретились"),
      note: source.note || "",
      captionX: 50,
      captionY: 82,
      captionScale: 1,
      captionRotation: 0,
      showCaption: true,
      fit: "cover",
      light: "original",
      stickers: stickers
    };
  }

  function filteredItems() {
    if (activeTab === "yura") return library.filter(function (it) { return Number(it.yura) > 0; });
    if (activeTab === "karina") return library.filter(function (it) { return Number(it.karina) > 0; });
    return library;
  }

  function pluralStickers(n) {
    if (n === 0) return "без стикеров";
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return n + " стикер";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return n + " стикера";
    return n + " стикеров";
  }

  function ensureLottie() {
    if (window.lottie) return Promise.resolve(window.lottie);
    if (!lottieScriptPromise) {
      lottieScriptPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = toAbs("assets/vendor/lottie.min.js");
        script.async = true;
        script.onload = function () {
          if (window.lottie) resolve(window.lottie);
          else reject(new Error("lottie_missing"));
        };
        script.onerror = function () { reject(new Error("lottie_load")); };
        document.head.appendChild(script);
      });
    }
    return lottieScriptPromise;
  }

  function loadTgs(src) {
    var key = toAbs(src);
    if (!tgsCache[key]) {
      tgsCache[key] = fetch(key).then(function (response) {
        if (!response.ok) throw new Error("tgs_fetch");
        return response.arrayBuffer();
      }).then(function (buffer) {
        var stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
        return new Response(stream).json();
      });
    }
    return tgsCache[key];
  }

  function destroyEntry(entry) {
    if (!entry) return;
    if (entry.anim) {
      try { entry.anim.destroy(); } catch (e) {}
      entry.anim = null;
    }
    var video = entry.el.querySelector("video");
    if (video) {
      try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) {}
    }
    if (entry.el.parentNode) entry.el.parentNode.removeChild(entry.el);
  }

  function clearStickersDom() {
    Object.keys(domMap).forEach(function (key) {
      destroyEntry(domMap[key]);
      delete domMap[key];
    });
    if (layer) layer.innerHTML = "";
  }

  function createStickerNode(s) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pe-sticker";
    btn.setAttribute("data-uid", String(s.uid));
    btn.setAttribute("data-type", s.type);
    btn.setAttribute("aria-label", "Стикер, перетащить по кадру");

    if (s.type === "video") {
      var video = document.createElement("video");
      video.src = toAbs(s.src);
      video.poster = toAbs(s.preview);
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.setAttribute("muted", "");
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.preload = "auto";
      btn.appendChild(video);
    } else if (s.type === "lottie") {
      var holder = document.createElement("div");
      holder.className = "pe-sticker__lottie";
      btn.appendChild(holder);
    } else {
      var img = document.createElement("img");
      img.src = toAbs(s.src);
      img.alt = "";
      img.draggable = false;
      btn.appendChild(img);
    }

    var entry = { el: btn, type: s.type, preview: s.preview, anim: null };
    if (s.type === "lottie") {
      var holderEl = btn.firstChild;
      Promise.all([ensureLottie(), loadTgs(s.src)]).then(function (results) {
        if (!domMap[s.uid] || domMap[s.uid] !== entry || !holderEl.isConnected) return;
        var anim = results[0].loadAnimation({
          container: holderEl,
          renderer: "canvas",
          loop: true,
          autoplay: true,
          animationData: results[1]
        });
        entry.anim = anim;
      }).catch(function () {
        if (!holderEl.isConnected) return;
        holderEl.innerHTML = "";
        var fallback = document.createElement("img");
        fallback.src = toAbs(entry.preview);
        fallback.alt = "";
        fallback.draggable = false;
        holderEl.appendChild(fallback);
      });
    }

    btn.addEventListener("pointerdown", function (event) {
      onStickerPointerDown(event, s.uid);
    });
    btn.addEventListener("click", function () {
      selectByUid(s.uid);
    });
    return { entry: entry, btn: btn };
  }

  function positionStickerEl(btn, s) {
    btn.style.left = s.x + "%";
    btn.style.top = s.y + "%";
    btn.style.width = s.size + "%";
    btn.style.transform = "translate(-50%, -50%) rotate(" + s.rotation + "deg)";
  }

  function positionCaptionEl() {
    if (!captionBox || !state) return;
    captionBox.style.left = state.captionX + "%";
    captionBox.style.top = state.captionY + "%";
    captionBox.style.transform = "translate(-50%, -50%) rotate(" + (state.captionRotation || 0) + "deg) scale(" + (state.captionScale || 1) + ")";
  }

  function selectByUid(uid) {
    for (var i = 0; i < state.stickers.length; i++) {
      if (state.stickers[i].uid === uid) {
        selectedIndex = i;
        selectedKind = "sticker";
        syncSelection();
        return;
      }
    }
  }

  function selectCaption() {
    if (!state || !state.showCaption) return;
    selectedKind = "caption";
    syncSelection();
  }

  function syncSelection() {
    if (!state) return;
    var hasStickerSel = selectedKind === "sticker" && selectedIndex >= 0 && selectedIndex < state.stickers.length;
    var hasCaptionSel = selectedKind === "caption" && state.showCaption;
    state.stickers.forEach(function (s, idx) {
      var entry = domMap[s.uid];
      if (entry) {
        entry.el.classList.toggle("is-selected", hasStickerSel && idx === selectedIndex);
        entry.el.classList.toggle("is-hidden", state.template !== "stickers");
        positionStickerEl(entry.el, s);
      }
    });
    positionCaptionEl();
    captionBox.classList.toggle("is-selected", hasCaptionSel);
    overlay.querySelectorAll("[data-pe-smaller], [data-pe-bigger], [data-pe-rotate-left], [data-pe-rotate-right]")
      .forEach(function (btn) { btn.disabled = !(hasStickerSel || hasCaptionSel); });
    var removeBtn = overlay.querySelector("[data-pe-remove-sticker]");
    if (removeBtn) removeBtn.disabled = !hasStickerSel;
    if (selectedHint) {
      selectedHint.textContent = hasStickerSel
        ? "Двигай стикер по кадру"
        : (hasCaptionSel ? "Двигай подпись · двойной клик — правка текста" : "Выбери стикер или подпись на кадре");
    }
  }

  function syncStickers() {
    if (!layer) return;
    var keep = {};
    state.stickers.forEach(function (s) {
      keep[s.uid] = true;
      if (!domMap[s.uid]) {
        var created = createStickerNode(s);
        domMap[s.uid] = created.entry;
        layer.appendChild(created.btn);
      }
    });
    Object.keys(domMap).forEach(function (key) {
      if (!keep[key]) {
        destroyEntry(domMap[key]);
        delete domMap[key];
      }
    });
    state.stickers.forEach(function (s) {
      var entry = domMap[s.uid];
      if (entry && entry.el.parentNode === layer) layer.appendChild(entry.el);
    });
  }

  function onStickerPointerDown(event, uid) {
    if (event.button !== undefined && event.button !== 0) return;
    if (!state) return;
    event.preventDefault();
    var idx = -1;
    for (var i = 0; i < state.stickers.length; i++) {
      if (state.stickers[i].uid === uid) { idx = i; break; }
    }
    if (idx < 0) return;
    selectedIndex = idx;
    selectedKind = "sticker";
    syncSelection();
    var s = state.stickers[idx];
    var rect = polaroid.getBoundingClientRect();
    drag = {
      kind: "sticker",
      uid: uid,
      startX: event.clientX,
      startY: event.clientY,
      origX: s.x,
      origY: s.y,
      rectWidth: rect.width || 1,
      rectHeight: rect.height || 1,
      pushed: false
    };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  }

  function onCaptionPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    if (!state || !state.showCaption) return;
    event.preventDefault();
    event.stopPropagation();
    selectCaption();
    var rect = polaroid.getBoundingClientRect();
    drag = {
      kind: "caption",
      startX: event.clientX,
      startY: event.clientY,
      origX: state.captionX,
      origY: state.captionY,
      rectWidth: rect.width || 1,
      rectHeight: rect.height || 1,
      pushed: false
    };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  }

  function onDragMove(event) {
    if (!drag || !state) return;
    if (drag.kind === "caption") {
      if (!drag.pushed) {
        snapshot();
        drag.pushed = true;
      }
      state.captionX = Math.max(8, Math.min(92, drag.origX + (event.clientX - drag.startX) / drag.rectWidth * 100));
      state.captionY = Math.max(8, Math.min(92, drag.origY + (event.clientY - drag.startY) / drag.rectHeight * 100));
      positionCaptionEl();
      return;
    }
    var idx = -1;
    for (var i = 0; i < state.stickers.length; i++) {
      if (state.stickers[i].uid === drag.uid) { idx = i; break; }
    }
    if (idx < 0) return;
    if (!drag.pushed) {
      snapshot();
      drag.pushed = true;
    }
    var s = state.stickers[idx];
    s.x = Math.max(6, Math.min(94, drag.origX + (event.clientX - drag.startX) / drag.rectWidth * 100));
    s.y = Math.max(6, Math.min(94, drag.origY + (event.clientY - drag.startY) / drag.rectHeight * 100));
    var entry = domMap[s.uid];
    if (entry) positionStickerEl(entry.el, s);
  }

  function endDrag() {
    drag = null;
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", endDrag);
    window.removeEventListener("pointercancel", endDrag);
  }

  function syncLibraryDisabled() {
    var full = state.stickers.length >= MAX_STICKERS;
    overlay.querySelectorAll(".pe-pick").forEach(function (btn) {
      btn.disabled = full;
    });
    if (limitHint) {
      limitHint.textContent = full ? "Максимум 4 · удали один" : "До 4 штук · сейчас " + state.stickers.length;
    }
  }

  function renderLibrary() {
    if (!libraryGrid) return;
    var list = filteredItems();
    var slice = list.slice(0, shownCount);
    libraryGrid.innerHTML = "";
    slice.forEach(function (it, index) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pe-pick";
      btn.setAttribute("data-pe-pick", it.id);
      btn.setAttribute("data-pe-type", it.type);
      btn.setAttribute("data-pe-yura", String(it.yura));
      btn.setAttribute("data-pe-karina", String(it.karina));
      btn.title = "Отправлено " + it.count + " раз · Юра " + it.yura + ", Карина " + it.karina;
      btn.setAttribute("aria-label", "Добавить стикер, отправляли " + it.count + " раз");

      var img = document.createElement("img");
      img.src = toAbs(it.preview);
      img.alt = "";
      img.loading = index < PAGE_SIZE ? "eager" : "lazy";
      img.decoding = "async";
      btn.appendChild(img);

      var badge = document.createElement("span");
      badge.className = "pe-pick__count";
      badge.textContent = String(it.count);
      badge.setAttribute("aria-hidden", "true");
      btn.appendChild(badge);

      libraryGrid.appendChild(btn);
    });
    if (moreBtn) moreBtn.hidden = shownCount >= list.length;
    overlay.querySelectorAll("[data-pe-tab]").forEach(function (btn) {
      var active = btn.getAttribute("data-pe-tab") === activeTab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (state) syncLibraryDisabled();
  }

  function markActive(attr, value) {
    overlay.querySelectorAll("[" + attr + "]").forEach(function (el) {
      var active = el.getAttribute(attr) === value;
      el.classList.toggle("is-active", active);
      if (el.hasAttribute("aria-pressed")) el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function render() {
    if (!state) return;
    polaroid.style.backgroundColor = state.paper;
    polaroid.style.transform = "rotate(" + (TEMPLATE_ROTATIONS[state.template] || 0) + "deg)";
    tape.classList.toggle("is-hidden", state.template === "clean");
    captionBox.classList.toggle("is-hidden", !state.showCaption);
    captionText.textContent = state.caption || " ";
    noteText.textContent = state.note || "";
    if (captionInput.value !== state.caption) captionInput.value = state.caption;
    if (noteInput.value !== state.note) noteInput.value = state.note;
    showCaptionInput.checked = state.showCaption;
    photoImg.style.filter = LIGHT_FILTERS[state.light] || "none";
    photoImg.style.objectFit = state.fit;
    photoImg.style.objectPosition = "center center";

    syncStickers();
    syncSelection();
    syncLibraryDisabled();

    if (countLabel) countLabel.textContent = pluralStickers(state.stickers.length);
    markActive("data-template", state.template);
    markActive("data-paper", state.paper);
    markActive("data-fit", state.fit);
    markActive("data-light", state.light);
  }

  function openEditor(detail) {
    detail = detail || {};
    if (!detail.src) return;
    lastFocused = document.activeElement;
    endDrag();
    clearStickersDom();
    source = { src: detail.src, caption: detail.caption || "", note: detail.note || "" };
    state = defaultState();
    history = [];
    selectedIndex = state.stickers.length ? 0 : -1;
    selectedKind = state.stickers.length ? "sticker" : null;
    activeTab = "all";
    shownCount = PAGE_SIZE;
    saving = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = "В галерею";
    }
    if (downloadBtn) downloadBtn.disabled = false;
    setStatus("");
    photoImg.src = detail.src;
    renderLibrary();
    render();
    overlay.hidden = false;
    document.body.classList.add("has-overlay");
    if (closeBtn && closeBtn.focus) {
      try { closeBtn.focus({ preventScroll: true }); } catch (e) { closeBtn.focus(); }
    }
  }

  function closeEditor() {
    if (overlay.hidden) return;
    endDrag();
    clearStickersDom();
    state = null;
    history = [];
    overlay.hidden = true;
    if (lastFocused && lastFocused.isConnected && lastFocused.focus) {
      try { lastFocused.focus({ preventScroll: true }); } catch (e) {}
    }
    lastFocused = null;
  }

  function addSticker(id) {
    if (!state || state.stickers.length >= MAX_STICKERS) return;
    var item = null;
    for (var i = 0; i < library.length; i++) {
      if (String(library[i].id) === String(id)) { item = library[i]; break; }
    }
    if (!item) return;
    snapshot();
    if (state.template !== "stickers") state.template = "stickers";
    var n = state.stickers.length;
    var spots = [
      { x: 50, y: 45, r: -6 },
      { x: 30, y: 30, r: 10 },
      { x: 70, y: 30, r: -10 },
      { x: 50, y: 61, r: 5 }
    ];
    var spot = spots[n % spots.length];
    state.stickers.push({
      uid: nextUid++,
      id: item.id,
      src: item.src,
      preview: item.preview,
      type: item.type,
      x: spot.x,
      y: spot.y,
      size: 18,
      rotation: spot.r
    });
    selectedIndex = state.stickers.length - 1;
    selectedKind = "sticker";
    render();
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error("img_load")); };
      img.src = src;
    });
  }

  function waitForVideo(video, timeoutMs) {
    if (!video || (video.readyState >= 2 && video.videoWidth > 0)) return Promise.resolve(video);
    return new Promise(function (resolve) {
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        video.removeEventListener("loadeddata", finish);
        resolve(video);
      }
      video.addEventListener("loadeddata", finish);
      window.setTimeout(finish, timeoutMs || 1500);
    });
  }

  function liveMedia(entry) {
    if (!entry || !entry.el) return null;
    if (entry.type === "image") {
      var img = entry.el.querySelector("img");
      return img && img.complete && img.naturalWidth > 0 ? img : null;
    }
    if (entry.type === "video") {
      var video = entry.el.querySelector("video");
      return video && video.readyState >= 2 && video.videoWidth > 0 ? video : null;
    }
    if (entry.type === "lottie") {
      var canvas = entry.el.querySelector("canvas");
      return canvas && canvas.width > 0 && canvas.height > 0 ? canvas : null;
    }
    return null;
  }

  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function ellipsize(ctx, text, maxWidth) {
    var value = String(text || "");
    if (ctx.measureText(value).width <= maxWidth) return value;
    while (value.length && ctx.measureText(value + "…").width > maxWidth) {
      value = value.slice(0, -1);
    }
    return value ? value + "…" : "";
  }

  function renderCanvas() {
    var fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    return fontsReady.then(function () {
      var c = document.createElement("canvas");
      c.width = EXPORT_W;
      c.height = EXPORT_H;
      var ctx = c.getContext("2d");

      ctx.fillStyle = state.paper;
      ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);

      var fx = 0.065 * EXPORT_W;
      var fy = 0.065 * EXPORT_H;
      var fw = 0.87 * EXPORT_W;
      var fh = 0.68 * EXPORT_H;

      return loadImage(toAbs(source.src)).then(function (img) {
        var iw = img.naturalWidth || img.width || 1;
        var ih = img.naturalHeight || img.height || 1;
        ctx.save();
        roundedRect(ctx, fx, fy, fw, fh, 18);
        ctx.clip();
        ctx.fillStyle = "#d9cfe0";
        ctx.fillRect(fx, fy, fw, fh);
        ctx.filter = LIGHT_FILTERS[state.light] || "none";
        var scale = state.fit === "cover"
          ? Math.max(fw / iw, fh / ih)
          : Math.min(fw / iw, fh / ih);
        var dw = iw * scale;
        var dh = ih * scale;
        ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
        ctx.restore();
        ctx.filter = "none";

        if (state.template !== "clean") {
          ctx.save();
          ctx.translate(0.5 * EXPORT_W, 0.037 * EXPORT_H);
          ctx.rotate(-3.4 * Math.PI / 180);
          ctx.fillStyle = "rgba(239, 173, 194, 0.9)";
          ctx.fillRect(-0.175 * EXPORT_W, -0.0195 * EXPORT_H, 0.35 * EXPORT_W, 0.039 * EXPORT_H);
          ctx.restore();
        }

        var chain = Promise.resolve();
        if (state.template === "stickers") {
          state.stickers.forEach(function (s) {
            chain = chain.then(function () {
              var entry = domMap[s.uid];
              var videoEl = entry && entry.type === "video" ? entry.el.querySelector("video") : null;
              return waitForVideo(videoEl, 1500).then(function () {
                var size = (s.size / 100) * EXPORT_W;
                ctx.save();
                ctx.translate((s.x / 100) * EXPORT_W, (s.y / 100) * EXPORT_H);
                ctx.rotate((s.rotation || 0) * Math.PI / 180);
                var media = liveMedia(entry);
                if (media) {
                  try {
                    ctx.drawImage(media, -size / 2, -size / 2, size, size);
                    ctx.restore();
                    return null;
                  } catch (e) {}
                }
                ctx.restore();
                return loadImage(toAbs(s.preview)).then(function (fallbackImg) {
                  ctx.save();
                  ctx.translate((s.x / 100) * EXPORT_W, (s.y / 100) * EXPORT_H);
                  ctx.rotate((s.rotation || 0) * Math.PI / 180);
                  ctx.drawImage(fallbackImg, -size / 2, -size / 2, size, size);
                  ctx.restore();
                }).catch(function () {});
              });
            });
          });
        }

        return chain.then(function () {
          if (state.showCaption) {
            var maxW = 0.86 * EXPORT_W;
            var left = -0.43 * EXPORT_W;
            ctx.save();
            ctx.translate((state.captionX / 100) * EXPORT_W, (state.captionY / 100) * EXPORT_H);
            ctx.rotate(((state.captionRotation || 0) * Math.PI) / 180);
            ctx.scale(state.captionScale || 1, state.captionScale || 1);
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
            ctx.fillStyle = "#352a3a";
            ctx.font = '500 42px Unbounded, sans-serif';
            ctx.fillText(ellipsize(ctx, state.caption || " ", maxW), left, -0.011 * EXPORT_H);
            ctx.fillStyle = "#5f5066";
            ctx.font = '400 33px Onest, sans-serif';
            ctx.fillText(ellipsize(ctx, state.note || "", maxW), left, 0.027 * EXPORT_H);
            ctx.restore();
          }
          return c;
        });
      });
    });
  }

  function downloadPng() {
    if (!state) return;
    if (downloadBtn) downloadBtn.disabled = true;
    renderCanvas().then(function (canvas) {
      if (downloadBtn) downloadBtn.disabled = false;
      var link = document.createElement("a");
      link.download = "polaroid-" + new Date().toISOString().slice(0, 10) + ".png";
      link.href = canvas.toDataURL("image/png");
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast("PNG скачан · 1080×1350");
    }).catch(function () {
      if (downloadBtn) downloadBtn.disabled = false;
      toast("Не удалось подготовить PNG. Попробуй ещё раз.");
    });
  }

  function saveCopy() {
    if (!state || saving) return;
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Сохраняю…";
    setStatus("");

    renderCanvas().then(function (canvas) {
      var image = canvas.toDataURL("image/jpeg", 0.92);
      return window.fetch("/api/photos", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: image,
          width: EXPORT_W,
          height: EXPORT_H,
          caption: state.caption || ""
        })
      });
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok && response.status === 201, data: data };
      });
    }).then(function (result) {
      saving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = "В галерею";
      if (result.ok && result.data && result.data.photo) {
        setStatus("Копия сохранена в галерее — оригинал на месте.");
        document.dispatchEvent(new CustomEvent("vstrecha:photos-changed"));
        return;
      }
      setStatus("Не удалось сохранить копию. Попробуй ещё раз.");
    }).catch(function () {
      saving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = "В галерею";
      setStatus("Нет связи с сервером. Попробуй ещё раз.");
    });
  }

  function bindControls() {
    overlay.querySelectorAll("[data-template]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!state) return;
        snapshot();
        state.template = btn.getAttribute("data-template");
        if (state.template !== "stickers") { selectedIndex = -1; selectedKind = null; }
        render();
      });
    });
    overlay.querySelectorAll("[data-paper]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!state) return;
        snapshot();
        state.paper = btn.getAttribute("data-paper");
        render();
      });
    });
    overlay.querySelectorAll("[data-fit]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!state) return;
        snapshot();
        state.fit = btn.getAttribute("data-fit");
        render();
      });
    });
    overlay.querySelectorAll("[data-light]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!state) return;
        snapshot();
        state.light = btn.getAttribute("data-light");
        render();
      });
    });
    overlay.querySelectorAll("[data-pe-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeTab = btn.getAttribute("data-pe-tab") || "all";
        shownCount = PAGE_SIZE;
        renderLibrary();
      });
    });
    if (libraryGrid) {
      libraryGrid.addEventListener("click", function (event) {
        var target = event.target;
        var btn = target && target.closest ? target.closest("[data-pe-pick]") : null;
        if (!btn || btn.disabled) return;
        addSticker(btn.getAttribute("data-pe-pick"));
      });
    }
    if (moreBtn) {
      moreBtn.addEventListener("click", function () {
        shownCount += PAGE_SIZE;
        renderLibrary();
      });
    }

    captionInput.addEventListener("focus", snapshot);
    noteInput.addEventListener("focus", snapshot);
    captionInput.addEventListener("input", function () {
      if (!state) return;
      state.caption = captionInput.value;
      render();
    });
    noteInput.addEventListener("input", function () {
      if (!state) return;
      state.note = noteInput.value;
      render();
    });
    showCaptionInput.addEventListener("change", function () {
      if (!state) return;
      snapshot();
      state.showCaption = showCaptionInput.checked;
      if (!state.showCaption && selectedKind === "caption") {
        selectedKind = state.stickers.length ? "sticker" : null;
        selectedIndex = state.stickers.length ? 0 : -1;
      }
      render();
    });

    captionBox.addEventListener("pointerdown", onCaptionPointerDown);
    captionBox.addEventListener("dblclick", function (event) {
      event.preventDefault();
      event.stopPropagation();
      captionInput.focus();
      captionInput.select();
    });
    captionBox.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        selectCaption();
      }
    });
    polaroid.addEventListener("pointerdown", function (event) {
      if (event.target === polaroid || event.target === photoImg || event.target === layer) {
        selectedKind = null;
        selectedIndex = -1;
        syncSelection();
      }
    });

    function hasSelectedTarget() {
      return !!state && ((selectedKind === "sticker" && !!state.stickers[selectedIndex]) ||
        (selectedKind === "caption" && state.showCaption));
    }

    function adjustSize(dir) {
      if (!hasSelectedTarget()) return;
      snapshot();
      if (selectedKind === "sticker") {
        var s = state.stickers[selectedIndex];
        s.size = Math.max(10, Math.min(34, s.size + dir * 2));
      } else {
        state.captionScale = Math.max(0.6, Math.min(2, Math.round(((state.captionScale || 1) + dir * 0.1) * 10) / 10));
      }
      render();
    }

    function rotateBy(deg) {
      if (!hasSelectedTarget()) return;
      snapshot();
      if (selectedKind === "sticker") {
        var s = state.stickers[selectedIndex];
        s.rotation = (s.rotation || 0) + deg;
      } else {
        state.captionRotation = (state.captionRotation || 0) + deg;
      }
      render();
    }

    overlay.querySelector("[data-pe-smaller]").addEventListener("click", function () { adjustSize(-1); });
    overlay.querySelector("[data-pe-bigger]").addEventListener("click", function () { adjustSize(1); });
    overlay.querySelector("[data-pe-rotate-left]").addEventListener("click", function () { rotateBy(-15); });
    overlay.querySelector("[data-pe-rotate-right]").addEventListener("click", function () { rotateBy(15); });
    overlay.querySelector("[data-pe-remove-sticker]").addEventListener("click", function () {
      if (!state || selectedKind !== "sticker" || !state.stickers[selectedIndex]) return;
      snapshot();
      state.stickers.splice(selectedIndex, 1);
      selectedIndex = Math.min(selectedIndex, state.stickers.length - 1);
      selectedKind = state.stickers.length ? "sticker" : null;
      render();
    });
    overlay.querySelector("[data-pe-undo]").addEventListener("click", function () {
      if (!state) return;
      if (!history.length) {
        toast("Нечего отменять");
        return;
      }
      state = history.pop();
      selectedIndex = state.stickers.length ? Math.min(selectedIndex, state.stickers.length - 1) : -1;
      selectedKind = state.stickers.length ? "sticker" : null;
      render();
    });
    overlay.querySelector("[data-pe-reset]").addEventListener("click", function () {
      if (!state) return;
      snapshot();
      state = defaultState();
      selectedIndex = state.stickers.length ? 0 : -1;
      selectedKind = state.stickers.length ? "sticker" : null;
      render();
      toast("Оформление сброшено");
    });

    if (downloadBtn) downloadBtn.addEventListener("click", downloadPng);
    if (saveBtn) saveBtn.addEventListener("click", saveCopy);
    if (closeBtn) closeBtn.addEventListener("click", closeEditor);
    overlay.querySelectorAll("[data-pe-backdrop]").forEach(function (node) {
      node.addEventListener("click", closeEditor);
    });

    window.addEventListener("keydown", function (event) {
      if (!overlay.hidden && event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeEditor();
      }
    }, true);
    window.addEventListener("hashchange", function () {
      if (!overlay.hidden) closeEditor();
    });
    window.addEventListener("popstate", function () {
      if (!overlay.hidden) closeEditor();
    });

    document.addEventListener("vstrecha:polaroid-open", function (event) {
      openEditor(event.detail || {});
    });
    document.querySelectorAll("[data-pe-open]").forEach(function (node) {
      node.addEventListener("click", function () {
        openEditor({
          src: node.getAttribute("data-pe-open"),
          caption: source.caption,
          note: source.note
        });
      });
    });
  }

  bindControls();
})();
