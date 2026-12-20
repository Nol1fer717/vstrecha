(function () {
  "use strict";

  var config = window.COUNTDOWN_CONFIG || {};
  var target = new Date(config.targetISO || "2027-01-01T08:00:00+03:00");
  var start = config.startISO ? new Date(config.startISO) : null;
  var locale = config.locale || "ru-RU";

  if (isNaN(target.getTime())) {
    target = new Date("2027-01-01T08:00:00+03:00");
  }

  var labels = {
    days: ["день", "дня", "дней"],
    hours: ["час", "часа", "часов"],
    minutes: ["минута", "минуты", "минут"],
    seconds: ["секунда", "секунды", "секунд"]
  };

  var unlocked = false;
  var arrived = false;
  var intervalId = null;
  var timeSyncIntervalId = null;
  var serverAnchorMs = null;
  var perfAnchorMs = null;
  var fallbackOffsetMs = 0;
  var meetingEpoch = null;

  var PHOTO_CODE_KEY = "countdownPhotoCode";
  var PHOTO_DATA_KEY = "countdownPhotoData";
  var PHOTO_FRAMED_KEY = "countdownPhotoFramed";
  var PHOTO_SAVED_KEY = "countdownPhotoSaved";
  var CALENDAR_STORAGE_KEY = "countdownCalendarOpened";
  var STAGE_TIMER_KEY = "countdownStageTimer";
  var stageOverrideNowMs = null;
  var firstShotEpoch = null;
  var firstShotIso = null;
  var previewAllowed = false;
  var suppressRoutePush = false;
  var calendarForceOpen = false;
  var calendarItems = [];
  var calendarOpened = {};
  var photoDataUrl = null;
  var photoFramedDataUrl = null;
  var photoWidth = 0;
  var photoHeight = 0;
  var photoStream = null;
  var photoUseFile = false;
  var photoSaving = false;
  var photoSaved = false;
  var photoCountdown = null;
  var galleryUrls = [];
  var activeOverlay = null;
  var previousFocus = null;

  function realNowDate() {
    if (serverAnchorMs !== null && perfAnchorMs !== null) {
      return new Date(serverAnchorMs + (window.performance.now() - perfAnchorMs));
    }
    return new Date(Date.now() + fallbackOffsetMs);
  }

  function nowDate() {
    if (stageOverrideNowMs !== null) {
      return new Date(stageOverrideNowMs);
    }
    return realNowDate();
  }

  function syncServerTime() {
    if (typeof window.fetch !== "function") return Promise.resolve();
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") {
      document.documentElement.setAttribute("data-time-source", "device");
      return Promise.resolve();
    }

    return window.fetch("/time", { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("time " + response.status);
        return response.json();
      })
      .then(function (data) {
        var serverMs = Number(data.epoch) * 1000;
        if (!isFinite(serverMs) || serverMs <= 0) throw new Error("bad time");

        if (window.performance && typeof window.performance.now === "function") {
          serverAnchorMs = serverMs;
          perfAnchorMs = window.performance.now();
        } else {
          fallbackOffsetMs = serverMs - Date.now();
        }

        document.documentElement.setAttribute("data-time-source", "server");
        document.documentElement.setAttribute("data-time-offset-ms", String(Math.round(serverMs - Date.now())));
        renderCalendarBannerTitle();
      })
      .catch(function () {
        if (serverAnchorMs === null && fallbackOffsetMs === 0) {
          document.documentElement.setAttribute("data-time-source", "device");
        }
      });
  }

  function plural(number, forms) {
    var n = Math.abs(number) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20) return forms[2];
    if (n1 > 1 && n1 < 5) return forms[1];
    if (n1 === 1) return forms[0];
    return forms[2];
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function formatMeetingTime(epoch) {
    return new Intl.DateTimeFormat("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: config.timeZone || "Europe/Moscow"
    }).format(new Date(epoch * 1000));
  }

  function renderMeetingTime() {
    var node = document.querySelector("[data-meeting-actual]");
    if (!node) return;
    if (meetingEpoch === null || !isFinite(meetingEpoch)) {
      node.hidden = true;
      return;
    }
    node.textContent = "Встретились в " + formatMeetingTime(meetingEpoch);
    node.hidden = false;
  }

  function loadMeetingTime() {
    if (typeof window.fetch !== "function") return Promise.resolve();
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return Promise.resolve();
    var options = { cache: "no-store" };
    var timer = null;
    if (typeof window.AbortController === "function") {
      var controller = new AbortController();
      options.signal = controller.signal;
      timer = window.setTimeout(function () {
        try { controller.abort(); } catch (e) {}
      }, 2500);
    }
    return window.fetch("/api/meeting", options)
      .then(function (response) {
        if (!response.ok) throw new Error("meeting " + response.status);
        return response.json();
      })
      .then(function (data) {
        if (data && data.epoch !== null && isFinite(Number(data.epoch))) {
          meetingEpoch = Number(data.epoch);
          renderMeetingTime();
          renderPhotoTime();
        }
      })
      .catch(function () {})
      .then(function () {
        if (timer) window.clearTimeout(timer);
      });
  }

  function saveMeetingTime(fallbackDate) {
    if (meetingEpoch === null && fallbackDate) {
      meetingEpoch = fallbackDate.getTime() / 1000;
      renderMeetingTime();
      renderPhotoTime();
    }
    if (typeof window.fetch !== "function") return;
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    window.fetch("/api/meeting", { method: "POST", cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("meeting " + response.status);
        return response.json();
      })
      .then(function (data) {
        if (data && data.epoch !== null && isFinite(Number(data.epoch))) {
          meetingEpoch = Number(data.epoch);
          renderMeetingTime();
          renderPhotoTime();
        }
      })
      .catch(function () {});
  }

  function setText(selector, text) {
    document.querySelectorAll(selector).forEach(function (node) {
      if (node.textContent !== text) node.textContent = text;
    });
  }

  function updateUnit(name, value) {
    setText('[data-unit="' + name + '"]', name === "days" ? String(value) : pad(value));
    setText('[data-label="' + name + '"]', plural(value, labels[name]));
  }

  function setProgressPercent(percent) {
    var safe = Math.min(100, Math.max(0, percent));
    document.querySelectorAll("[data-progress]").forEach(function (node) {
      node.style.width = safe.toFixed(3) + "%";
      node.parentElement && node.parentElement.setAttribute("aria-valuenow", Math.round(safe));
    });
    setText("[data-progress-label]", Math.round(safe) + "%");
  }

  function updateProgress(now) {
    if (!start || isNaN(start.getTime())) return;
    var total = target.getTime() - start.getTime();
    var elapsed = now.getTime() - start.getTime();
    var percent = total > 0 ? Math.max(0, (elapsed / total) * 100) : 99;
    setProgressPercent(Math.min(99, percent));
  }

  function setZero() {
    updateUnit("days", 0);
    updateUnit("hours", 0);
    updateUnit("minutes", 0);
    updateUnit("seconds", 0);
    setProgressPercent(99);
  }

  function showFinal() {
    arrived = true;
    document.body.classList.add("is-here");
    document.body.classList.remove("is-plan");
    if (intervalId) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    if (timeSyncIntervalId) {
      window.clearInterval(timeSyncIntervalId);
      timeSyncIntervalId = null;
    }
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", config.arrivedText || "Встретились.");
    setProgressPercent(100);
    renderMeetingTime();

    var heading = document.querySelector("[data-arrived] .final__title");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      try {
        heading.focus({ preventScroll: true });
      } catch (error) {
        heading.focus();
      }
    }
  }

  function showPlan() {
    document.body.classList.add("is-plan");
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", "План на Москву.");
    var heading = document.querySelector("[data-plan] .plan__title");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      try {
        heading.focus({ preventScroll: true });
      } catch (error) {
        heading.focus();
      }
    }
  }

  function hidePlan() {
    document.body.classList.remove("is-plan");
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", config.arrivedText || "Встретились.");
    var heading = document.querySelector("[data-arrived] .final__title");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      try {
        heading.focus({ preventScroll: true });
      } catch (error) {
        heading.focus();
      }
    }
  }

  function unlockMeeting() {
    if (unlocked) return;
    unlocked = true;
    document.body.classList.add("is-ready");
    setZero();

    var button = document.querySelector("[data-meeting-button]");
    if (!button) {
      showFinal();
      return;
    }

    button.disabled = false;
    button.setAttribute("aria-disabled", "false");
    setText("[data-meeting-label]", config.buttonReady || "Встретились");
    setText("[data-meeting-hint]", config.readyHint || "Ура ты долетела. Осталось ну прям соооовсем немного.");
    setText("[data-meeting-subhint]", config.readySubhint || "Не забудь нажать при встрече, раньше не надо 😉");
    var subhint = document.querySelector("[data-meeting-subhint]");
    if (subhint) subhint.hidden = false;

    var waitingTitle = document.querySelector("[data-title-waiting]");
    var readyTitle = document.querySelector("[data-title-ready]");
    if (waitingTitle) waitingTitle.hidden = true;
    if (readyTitle) readyTitle.hidden = false;

    setText("[data-sr-status]", "Самолёт прилетел. Нажми «Встретились», чтобы открыть финальный экран.");

    if (intervalId) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  }

  function onMeetingClick() {
    var button = document.querySelector("[data-meeting-button]");
    if (!button || button.disabled) return;
    var clickedAt = realNowDate();
    saveMeetingTime(clickedAt);
    button.disabled = true;
    button.setAttribute("aria-disabled", "true");
    document.body.classList.add("is-completing");
    setProgressPercent(100);
    window.setTimeout(function () {
      showFinal();
      setRoute("final", true);
    }, 950);
  }

  function tick() {
    var now = nowDate();
    var diff = target.getTime() - now.getTime();

    if (diff <= 0) {
      unlockMeeting();
      return;
    }

    var totalSeconds = Math.floor(diff / 1000);
    var days = Math.floor(totalSeconds / 86400);
    var hours = Math.floor((totalSeconds % 86400) / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;

    updateUnit("days", days);
    updateUnit("hours", hours);
    updateUnit("minutes", minutes);
    updateUnit("seconds", seconds);
    updateProgress(now);
    renderCalendarBannerTitle(now);

    var readable = "До встречи " + days + " " + plural(days, labels.days) + ", " +
      hours + " " + plural(hours, labels.hours) + " и " +
      minutes + " " + plural(minutes, labels.minutes);
    setText("[data-sr-status]", readable);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function storageGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (e) {}
  }

  function storageRemove(key) {
    try { window.sessionStorage.removeItem(key); } catch (e) {}
  }

  function localGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function localSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) {}
  }

  function localRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) {}
  }

  function formatPhotoDate(epoch) {
    var date = new Date(epoch !== undefined ? epoch * 1000 : target.getTime());
    try {
      return new Intl.DateTimeFormat("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: config.timeZone || "Europe/Moscow"
      }).format(date);
    } catch (e) {
      return "01.01.2027";
    }
  }

  function photoCaptionText() {
    if (meetingEpoch !== null && isFinite(meetingEpoch)) {
      return "Встретились в " + formatMeetingTime(meetingEpoch);
    }
    if (firstShotEpoch !== null && isFinite(firstShotEpoch)) {
      return "Встретились в " + formatMeetingTime(firstShotEpoch);
    }
    var now = realNowDate();
    if (now.getTime() >= target.getTime()) {
      return "Встретились в " + formatMeetingTime(now.getTime() / 1000);
    }
    return "Встретимся в " + formatMeetingTime(target.getTime() / 1000);
  }

  function renderPhotoTime() {
    var timeNode = document.querySelector("[data-photo-time]");
    if (timeNode) timeNode.textContent = photoCaptionText();
    var dateNode = document.querySelector("[data-photo-date]");
    if (dateNode) {
      dateNode.textContent = formatPhotoDate();
    }
  }

  // ----- Calendar --------------------------------------------------------

  function getCalendarItems() {
    if (!Array.isArray(config.calendar)) return [];
    return config.calendar.filter(function (item) {
      return item && typeof item.date === "string";
    });
  }

  function loadCalendarOpened() {
    calendarOpened = {};
    try {
      var raw = localGet(CALENDAR_STORAGE_KEY);
      if (raw) calendarOpened = JSON.parse(raw) || {};
    } catch (e) {
      calendarOpened = {};
    }
  }

  function saveCalendarOpened() {
    localSet(CALENDAR_STORAGE_KEY, JSON.stringify(calendarOpened));
  }

  function calendarUnlockTime(item) {
    if (item.unlockISO) {
      var isoTime = new Date(item.unlockISO).getTime();
      if (isFinite(isoTime)) return isoTime;
    }
    var time = new Date(item.date + "T00:00:00+03:00").getTime();
    return isFinite(time) ? time : 0;
  }

  function calendarDateLabel(item) {
    try {
      return new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "short",
        timeZone: config.timeZone || "Europe/Moscow"
      }).format(new Date(item.date + "T00:00:00+03:00")).replace(".", "");
    } catch (e) {
      return item.date;
    }
  }

  var calendarDaysValue = null;

  function mskDayNumber(date) {
    try {
      var parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: config.timeZone || "Europe/Moscow",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(date);
      var values = {};
      parts.forEach(function (part) { values[part.type] = part.value; });
      return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)) / 86400000;
    } catch (e) {
      return Math.floor(date.getTime() / 86400000);
    }
  }

  function daysUntilMeeting(date) {
    var now = date || nowDate();
    var diff = Math.round(mskDayNumber(target) - mskDayNumber(now));
    return Math.max(0, diff);
  }

  function renderCalendarBannerTitle(date) {
    var days = daysUntilMeeting(date);
    if (days === calendarDaysValue) return;
    calendarDaysValue = days;
    var text = days + " " + plural(days, labels.days);
    var title = document.querySelector("[data-calendar-title]");
    if (title) title.textContent = text + " до встречи";
    var overlayDays = document.querySelector("[data-calendar-days]");
    if (overlayDays) overlayDays.textContent = text;
  }

  function renderCalendarBanner() {
    var count = calendarItems.length;
    if (!count) return;
    renderCalendarBannerTitle();
    var forms = ["окошко", "окошка", "окошек"];
    var word = plural(count, forms);
    var dots = document.querySelector("[data-calendar-dots]");
    if (dots) {
      var html = "";
      calendarItems.forEach(function (item, index) {
        var opened = !!calendarOpened[item.date];
        html += '<i class="' + (opened ? "is-lit" : "") + '" data-calendar-dot="' + index + '"></i>';
      });
      dots.innerHTML = html;
    }
    var button = document.querySelector("[data-calendar-open]");
    if (button) {
      button.setAttribute("aria-label", "Открыть календарь ожидания: " + count + " " + word);
    }
  }

  function renderCalendar() {
    var grid = document.querySelector("[data-calendar-grid]");
    if (!grid) return;
    var now = nowDate().getTime();
    var html = "";
    calendarItems.forEach(function (item, index) {
      var unlockMs = calendarUnlockTime(item);
      var unlocked = calendarForceOpen || now >= unlockMs;
      var opened = unlocked && !!calendarOpened[item.date];
      var number = String(index + 1).padStart(2, "0");
      var label = calendarDateLabel(item);
      var classes = "calendar-card" + (unlocked ? "" : " is-locked") + (opened ? " is-open" : "");
      var aria = label + (unlocked ? "" : " — пока закрыто");
      html += '<button class="' + classes + '" type="button" data-calendar-card data-date="' + escapeHtml(item.date) + '" data-unlock="' + unlockMs + '" aria-label="' + escapeHtml(aria) + '" aria-pressed="' + (opened ? "true" : "false") + '">';
      html += '<span class="calendar-card__inner">';
      html += '<span class="calendar-card__front">';
      html += '<span class="calendar-card__num">' + number + '</span>';
      html += '<span class="calendar-card__date">' + escapeHtml(label) + '</span>';
      html += '<span class="calendar-card__lock" aria-hidden="true">' + (unlocked ? "✦" : "🔒") + '</span>';
      html += '</span>';
      html += '<span class="calendar-card__back">';
      html += '<span class="calendar-card__back-date">' + escapeHtml(label) + '</span>';
      html += '<span class="calendar-card__text">' + escapeHtml(item.text || "") + '</span>';
      html += '</span>';
      html += '</span>';
      html += '</button>';
    });
    grid.innerHTML = html;
  }

  function openCalendar() {
    if (!calendarItems.length) return;
    var overlay = document.querySelector("[data-calendar-overlay]");
    if (!overlay) return;
    renderCalendar();
    var hint = overlay.querySelector("[data-calendar-hint]");
    if (hint) hint.textContent = "";
    openOverlay(overlay);
  }

  function onCalendarGridClick(event) {
    var card = event.target.closest ? event.target.closest("[data-calendar-card]") : null;
    if (!card) return;
    var date = card.getAttribute("data-date");
    var unlockMs = Number(card.getAttribute("data-unlock") || "0");
    var now = nowDate().getTime();
    var overlay = card.closest("[data-calendar-overlay]");
    var hint = overlay ? overlay.querySelector("[data-calendar-hint]") : null;
    if (!calendarForceOpen && now < unlockMs) {
      if (hint) {
        hint.textContent = "Это окошко откроется " + calendarDateLabel({ date: date }) +
          " в " + formatMeetingTime(unlockMs / 1000) + " МСК.";
      }
      card.classList.remove("is-shake");
      void card.offsetWidth;
      card.classList.add("is-shake");
      return;
    }
    var isOpen = card.classList.toggle("is-open");
    card.setAttribute("aria-pressed", isOpen ? "true" : "false");
    if (isOpen) {
      calendarOpened[date] = true;
    } else {
      delete calendarOpened[date];
    }
    saveCalendarOpened();
    renderCalendarBanner();
    if (hint) hint.textContent = "";
  }

  // ----- Routes ----------------------------------------------------------

  function normalizeRoute(value) {
    var raw = String(value || "").replace(/^#\/?/, "").toLowerCase();
    if (raw === "final" || raw === "plan" || raw === "photo" || raw === "gallery" || raw === "calendar") {
      return raw;
    }
    return "";
  }

  function currentLocationRoute() {
    return normalizeRoute(window.location.hash);
  }

  function currentStateRoute() {
    if (activeOverlay) {
      if (activeOverlay.matches("[data-photo-overlay]")) return "photo";
      if (activeOverlay.matches("[data-gallery-overlay]")) return "gallery";
      if (activeOverlay.matches("[data-calendar-overlay]")) return "calendar";
    }
    if (arrived) {
      return document.body.classList.contains("is-plan") ? "plan" : "final";
    }
    return "";
  }

  function setRoute(route, replace) {
    if (suppressRoutePush) return;
    route = normalizeRoute(route);
    var hash = route ? "#" + route : "";
    if (window.location.hash === hash) return;
    var url = window.location.pathname + window.location.search + hash;
    try {
      if (window.history && typeof window.history.pushState === "function") {
        if (replace && typeof window.history.replaceState === "function") {
          window.history.replaceState(null, "", url);
        } else {
          window.history.pushState(null, "", url);
        }
        return;
      }
    } catch (e) {}
    try {
      if (replace && typeof window.location.replace === "function") {
        window.location.replace(hash || "#");
      } else {
        window.location.hash = route || "";
      }
    } catch (error) {}
  }

  function resolveTargetRoute(route, options) {
    route = normalizeRoute(route);
    if (options && options.initial && !route) {
      return currentStateRoute();
    }
    if (route === "calendar") {
      if (calendarItems.length) return "calendar";
      return arrived ? "final" : "";
    }
    if (route === "plan" || route === "photo" || route === "gallery") {
      return arrived ? route : "";
    }
    if (route === "final") {
      return arrived ? "final" : "";
    }
    return arrived ? "final" : "";
  }

  function applyTargetRoute(target) {
    if (target === "calendar") {
      if (arrived && document.body.classList.contains("is-plan")) hidePlan();
      var calendarOverlay = document.querySelector("[data-calendar-overlay]");
      if (calendarOverlay && calendarOverlay.hidden) openCalendar();
      return;
    }
    if (!arrived) {
      getVisibleOverlays().forEach(function (el) {
        hideOverlay(el);
      });
      return;
    }
    if (target === "plan") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (!document.body.classList.contains("is-plan")) showPlan();
      return;
    }
    if (target === "photo") {
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (activeOverlay && activeOverlay.matches("[data-photo-overlay]")) return;
      openPhotoBooth();
      return;
    }
    if (target === "gallery") {
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (activeOverlay && activeOverlay.matches("[data-gallery-overlay]")) return;
      openGallery();
      return;
    }
    if (activeOverlay) hideOverlay(activeOverlay);
    if (document.body.classList.contains("is-plan")) hidePlan();
  }

  function applyRoute(route, options) {
    var target = resolveTargetRoute(route, options);
    applyTargetRoute(target);
    var stateRoute = currentStateRoute();
    if (stateRoute !== normalizeRoute(window.location.hash)) {
      setRoute(stateRoute, true);
    }
  }

  // ----- Overlays --------------------------------------------------------

  function getVisibleOverlays() {
    return Array.prototype.slice.call(document.querySelectorAll(".overlay")).filter(function (el) {
      return !el.hidden;
    });
  }

  function openOverlay(overlay) {
    if (!overlay) return;
    var visible = getVisibleOverlays();
    if (!visible.length) previousFocus = document.activeElement;
    visible.forEach(function (el) {
      if (el !== overlay) hideOverlay(el);
    });
    overlay.hidden = false;
    activeOverlay = overlay;
    document.body.classList.add("has-overlay");
    var focusTarget = overlay.querySelector("[data-overlay-close]");
    if (focusTarget && focusTarget.focus) {
      try { focusTarget.focus({ preventScroll: true }); } catch (e) { focusTarget.focus(); }
    }
  }

  function hideOverlay(overlay) {
    if (!overlay) return;
    if (overlay.matches("[data-photo-overlay]")) {
      closePhotoBooth();
    } else {
      overlay.hidden = true;
    }
    if (activeOverlay === overlay) activeOverlay = null;
    if (!getVisibleOverlays().length) {
      document.body.classList.remove("has-overlay");
      if (previousFocus && previousFocus.focus) {
        try { previousFocus.focus({ preventScroll: true }); } catch (e) {}
      }
      previousFocus = null;
    }
  }

  function dismissOverlay(overlay) {
    if (!overlay) return;
    var wasGallery = overlay.matches("[data-gallery-overlay]");
    hideOverlay(overlay);
    if (wasGallery && arrived) {
      openPhotoBooth();
      setRoute("photo", true);
      return;
    }
    setRoute(arrived ? "final" : "", true);
  }

  // ----- Photo booth -----------------------------------------------------

  function setPhotoHint(text) {
    var node = document.querySelector("[data-photo-hint]");
    if (node) node.textContent = text;
  }

  function clearPhotoCountdown() {
    if (photoCountdown) {
      window.clearInterval(photoCountdown);
      photoCountdown = null;
    }
    var capture = document.querySelector("[data-photo-capture]");
    if (capture) {
      capture.disabled = false;
      capture.textContent = "Снять";
    }
  }

  function stopPhotoCamera() {
    if (photoStream) {
      photoStream.getTracks().forEach(function (track) {
        try { track.stop(); } catch (e) {}
      });
      photoStream = null;
    }
    var video = document.querySelector("[data-photo-video]");
    if (video) {
      video.srcObject = null;
      video.hidden = true;
    }
  }

  function closePhotoBooth() {
    stopPhotoCamera();
    clearPhotoCountdown();
    var overlay = document.querySelector("[data-photo-overlay]");
    if (overlay) overlay.hidden = true;
  }

  function setPhotoActions(state) {
    var capture = document.querySelector("[data-photo-capture]");
    var retake = document.querySelector("[data-photo-retake]");
    var save = document.querySelector("[data-photo-save]");
    if (!capture || !retake || !save) return;
    if (state === "camera") {
      capture.hidden = false;
      retake.hidden = true;
      save.hidden = true;
      capture.disabled = false;
      capture.textContent = "Снять";
    } else if (state === "preview") {
      capture.hidden = true;
      retake.hidden = false;
      save.hidden = false;
      save.disabled = false;
      save.textContent = "Сохранить";
    } else if (state === "saved") {
      save.disabled = true;
      save.textContent = "Сохранено ✓";
    }
  }

  function startPhotoCamera() {
    stopPhotoCamera();
    clearPhotoCountdown();
    var video = document.querySelector("[data-photo-video]");
    var preview = document.querySelector("[data-photo-preview]");
    var placeholder = document.querySelector("[data-photo-placeholder]");
    var codeWrap = document.querySelector("[data-photo-code-wrap]");
    var codeMessage = document.querySelector("[data-photo-code-message]");
    photoDataUrl = null;
    photoFramedDataUrl = null;
    photoWidth = 0;
    photoHeight = 0;
    photoSaved = false;
    photoSaving = false;
    photoUseFile = false;
    if (preview) {
      preview.hidden = true;
      preview.removeAttribute("src");
    }
    if (video) video.hidden = true;
    if (placeholder) placeholder.hidden = false;
    if (codeWrap) codeWrap.hidden = true;
    if (codeMessage) codeMessage.textContent = "";
    setPhotoActions("camera");
    renderPhotoTime();

    var liveAvailable = window.isSecureContext &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function";
    if (!liveAvailable) {
      photoUseFile = true;
      var fallbackText = placeholder ? placeholder.querySelector("span") : null;
      if (fallbackText) fallbackText.textContent = "Нажми «Снять», чтобы сделать фото на камеру телефона";
      setPhotoHint("Камера откроется по кнопке «Снять». Можно переснять до сохранения.");
      return;
    }

    setPhotoHint("Запрашиваю камеру…");
    navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 1600 }
      },
      audio: false
    }).then(function (stream) {
      if (!activeOverlay || !activeOverlay.matches("[data-photo-overlay]")) {
        stream.getTracks().forEach(function (track) {
          try { track.stop(); } catch (e) {}
        });
        return;
      }
      photoStream = stream;
      photoUseFile = false;
      if (video) {
        video.srcObject = stream;
        video.hidden = false;
      }
      if (preview) preview.hidden = true;
      if (placeholder) placeholder.hidden = true;
      setPhotoHint("Нажми «Снять». Если не понравится — пересними до сохранения.");
    }).catch(function () {
      photoUseFile = true;
      var fallbackText = placeholder ? placeholder.querySelector("span") : null;
      if (fallbackText) fallbackText.textContent = "Камера недоступна. Нажми «Снять», чтобы выбрать фото.";
      setPhotoHint("Разреши доступ к камере или выбери фото из галереи телефона.");
    });
  }

  function onPhotoCaptureClick() {
    var fileInput = document.querySelector("[data-photo-file]");
    if (photoUseFile || !photoStream) {
      if (fileInput) fileInput.click();
      return;
    }
    var capture = document.querySelector("[data-photo-capture]");
    if (!capture || capture.disabled) return;
    capture.disabled = true;
    var count = 3;
    capture.textContent = String(count);
    setPhotoHint("Приготовься… " + count);
    photoCountdown = window.setInterval(function () {
      count -= 1;
      if (count > 0) {
        capture.textContent = String(count);
        setPhotoHint("Приготовься… " + count);
        return;
      }
      window.clearInterval(photoCountdown);
      photoCountdown = null;
      capture.disabled = false;
      capture.textContent = "Снять";
      captureFromVideo();
    }, 700);
  }

  function drawRawPhoto(source, sourceWidth, sourceHeight) {
    if (!sourceWidth || !sourceHeight) return null;
    var maxSide = 1600;
    var scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
    var width = Math.max(1, Math.round(sourceWidth * scale));
    var height = Math.max(1, Math.round(sourceHeight * scale));
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, width, height);
    return canvas;
  }

  function renderPolaroid(source, sourceWidth, sourceHeight) {
    if (!sourceWidth || !sourceHeight) return null;
    var canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1440;
    var ctx = canvas.getContext("2d");
    if (!ctx) return null;

    var paper = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    paper.addColorStop(0, "#fbf7ee");
    paper.addColorStop(1, "#e9e0d0");
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var pad = 36;
    var photoW = canvas.width - pad * 2;
    var photoH = 1260;
    var targetAspect = photoW / photoH;
    var sourceAspect = sourceWidth / sourceHeight;
    var sx = 0;
    var sy = 0;
    var sw = sourceWidth;
    var sh = sourceHeight;
    if (sourceAspect > targetAspect) {
      sw = sourceHeight * targetAspect;
      sx = (sourceWidth - sw) / 2;
    } else {
      sh = sourceWidth / targetAspect;
      sy = (sourceHeight - sh) / 2;
    }
    ctx.drawImage(source, sx, sy, sw, sh, pad, pad, photoW, photoH);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.12)";
    ctx.lineWidth = 2;
    ctx.strokeRect(pad + 1, pad + 1, photoW - 2, photoH - 2);

    ctx.textBaseline = "middle";
    ctx.fillStyle = "#2a2722";
    ctx.textAlign = "left";
    ctx.font = 'italic 34px Georgia, "Times New Roman", serif';
    ctx.fillText(photoCaptionText(), 44, 1370);
    ctx.fillStyle = "#6d6458";
    ctx.textAlign = "right";
    ctx.font = '500 22px "SFMono-Regular", Consolas, "Liberation Mono", monospace';
    ctx.fillText(formatPhotoDate(), canvas.width - 44, 1370);
    return canvas;
  }

  function applyCapturedPhoto(rawCanvas, framedCanvas) {
    if (!rawCanvas || !framedCanvas) {
      setPhotoHint("Не удалось сделать кадр. Попробуй ещё раз.");
      return;
    }
    photoDataUrl = rawCanvas.toDataURL("image/jpeg", 0.86);
    photoFramedDataUrl = framedCanvas.toDataURL("image/jpeg", 0.86);
    photoWidth = framedCanvas.width;
    photoHeight = framedCanvas.height;
    localSet(PHOTO_DATA_KEY, photoDataUrl);
    localSet(PHOTO_FRAMED_KEY, photoFramedDataUrl);
    localRemove(PHOTO_SAVED_KEY);
    var preview = document.querySelector("[data-photo-preview]");
    var video = document.querySelector("[data-photo-video]");
    var placeholder = document.querySelector("[data-photo-placeholder]");
    if (preview) {
      preview.src = photoDataUrl;
      preview.hidden = false;
    }
    if (video) video.hidden = true;
    if (placeholder) placeholder.hidden = true;
    stopPhotoCamera();
    setPhotoActions("preview");
    renderPhotoTime();
    setPhotoHint("Кадр готов. Если не нравится — пересними.");
  }

  function captureFromVideo() {
    var video = document.querySelector("[data-photo-video]");
    if (!video || !video.videoWidth || !video.videoHeight) {
      setPhotoHint("Камера ещё не готова. Попробуй ещё раз.");
      return;
    }
    var rawCanvas = drawRawPhoto(video, video.videoWidth, video.videoHeight);
    var framedCanvas = renderPolaroid(video, video.videoWidth, video.videoHeight);
    applyCapturedPhoto(rawCanvas, framedCanvas);
  }

  function onPhotoFileChange(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setPhotoHint("Выбери фото в формате JPG или PNG.");
      input.value = "";
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var width = img.naturalWidth || img.width;
        var height = img.naturalHeight || img.height;
        var rawCanvas = drawRawPhoto(img, width, height);
        var framedCanvas = renderPolaroid(img, width, height);
        applyCapturedPhoto(rawCanvas, framedCanvas);
        input.value = "";
      };
      img.onerror = function () {
        setPhotoHint("Не удалось открыть фото. Попробуй другое.");
        input.value = "";
      };
      img.src = reader.result;
    };
    reader.onerror = function () {
      setPhotoHint("Не удалось прочитать файл.");
      input.value = "";
    };
    reader.readAsDataURL(file);
  }

  function onPhotoRetake() {
    stopPhotoCamera();
    clearPhotoCountdown();
    photoDataUrl = null;
    photoFramedDataUrl = null;
    photoSaved = false;
    photoSaving = false;
    localRemove(PHOTO_DATA_KEY);
    localRemove(PHOTO_FRAMED_KEY);
    localRemove(PHOTO_SAVED_KEY);
    var preview = document.querySelector("[data-photo-preview]");
    if (preview) {
      preview.hidden = true;
      preview.removeAttribute("src");
    }
    startPhotoCamera();
  }

  function loadStoredPhoto(dataUrl) {
    stopPhotoCamera();
    clearPhotoCountdown();
    photoDataUrl = dataUrl;
    photoFramedDataUrl = localGet(PHOTO_FRAMED_KEY) || null;
    photoWidth = 1080;
    photoHeight = 1440;
    var preview = document.querySelector("[data-photo-preview]");
    var video = document.querySelector("[data-photo-video]");
    var placeholder = document.querySelector("[data-photo-placeholder]");
    if (preview) {
      preview.src = dataUrl;
      preview.hidden = false;
    }
    if (video) video.hidden = true;
    if (placeholder) placeholder.hidden = true;
    var codeWrap = document.querySelector("[data-photo-code-wrap]");
    if (codeWrap) codeWrap.hidden = true;
    var saved = localGet(PHOTO_SAVED_KEY) === "1";
    photoSaved = saved;
    if (saved) {
      setPhotoActions("saved");
    } else {
      setPhotoActions("preview");
    }
    renderPhotoTime();
    setPhotoHint(saved ? "Снимок уже сохранён в галерее. Можно переснять." : "Кадр готов. Если не нравится — пересними.");
  }

  function ensurePhotoFramed(callback) {
    if (photoFramedDataUrl) {
      callback(photoFramedDataUrl);
      return;
    }
    if (!photoDataUrl) {
      callback(null);
      return;
    }
    var img = new Image();
    img.onload = function () {
      var canvas = renderPolaroid(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
      if (!canvas) {
        callback(null);
        return;
      }
      photoFramedDataUrl = canvas.toDataURL("image/jpeg", 0.86);
      photoWidth = canvas.width;
      photoHeight = canvas.height;
      localSet(PHOTO_FRAMED_KEY, photoFramedDataUrl);
      callback(photoFramedDataUrl);
    };
    img.onerror = function () {
      callback(null);
    };
    img.src = photoDataUrl;
  }

  function savePhoto() {
    if (!photoDataUrl || photoSaving || photoSaved) return;
    var codeInput = document.querySelector("[data-photo-code]");
    var codeWrap = document.querySelector("[data-photo-code-wrap]");
    var codeMessage = document.querySelector("[data-photo-code-message]");
    var code = storageGet(PHOTO_CODE_KEY) || (codeInput ? codeInput.value.trim() : "");
    if (!code) {
      if (codeWrap) codeWrap.hidden = false;
      if (codeMessage) codeMessage.textContent = "Введи код, чтобы сохранить фото в галерею.";
      if (codeInput) {
        try { codeInput.focus({ preventScroll: true }); } catch (e) { codeInput.focus(); }
      }
      return;
    }
    photoSaving = true;
    var save = document.querySelector("[data-photo-save]");
    if (save) {
      save.disabled = true;
      save.textContent = "Сохраняю…";
    }
    if (codeMessage) codeMessage.textContent = "";

    ensurePhotoFramed(function (framedDataUrl) {
      if (!framedDataUrl) {
        photoSaving = false;
        if (save) {
          save.disabled = false;
          save.textContent = "Сохранить";
        }
        setPhotoHint("Не удалось подготовить фото. Пересними кадр.");
        return;
      }
      window.fetch("/api/photos", {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Photo-Code": code
        },
        body: JSON.stringify({
          image: framedDataUrl,
          width: photoWidth,
          height: photoHeight
        })
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          return { response: response, data: data };
        });
      }).then(function (result) {
        photoSaving = false;
        if (result.response.status === 201 && result.data && result.data.photo) {
          photoSaved = true;
          storageSet(PHOTO_CODE_KEY, code);
          localSet(PHOTO_SAVED_KEY, "1");
          if (result.data.first_shot && isFinite(Number(result.data.first_shot.epoch))) {
            firstShotEpoch = Number(result.data.first_shot.epoch);
            firstShotIso = result.data.first_shot.iso || null;
          }
          renderPhotoTime();
          if (save) {
            save.disabled = true;
            save.textContent = "Сохранено ✓";
          }
          if (codeWrap) codeWrap.hidden = true;
          var timeText = meetingEpoch !== null && isFinite(meetingEpoch) ? formatMeetingTime(meetingEpoch) + " МСК" : "—";
          setPhotoHint("Сохранено в галерею. Время встречи — " + timeText + ".");
          return;
        }
        if (result.response.status === 403) {
          storageRemove(PHOTO_CODE_KEY);
          if (codeWrap) codeWrap.hidden = false;
          if (codeMessage) codeMessage.textContent = "Неверный код. Попробуй ещё раз.";
          if (codeInput) {
            codeInput.value = "";
            try { codeInput.focus({ preventScroll: true }); } catch (e) { codeInput.focus(); }
          }
          if (save) {
            save.disabled = false;
            save.textContent = "Сохранить";
          }
          setPhotoHint("Неверный код галереи.");
          return;
        }
        if (save) {
          save.disabled = false;
          save.textContent = "Сохранить";
        }
        if (result.response.status === 413) {
          setPhotoHint("Фото слишком большое. Пересними кадр.");
        } else if (result.response.status === 503) {
          setPhotoHint("Галерея не настроена на сервере.");
        } else {
          setPhotoHint("Не удалось сохранить. Попробуй ещё раз.");
        }
      }).catch(function () {
        photoSaving = false;
        if (save) {
          save.disabled = false;
          save.textContent = "Сохранить";
        }
        setPhotoHint("Нет связи с сервером. Попробуй ещё раз.");
      });
    });
  }

  function refreshFirstShotFromServer(code) {
    if (!code) return;
    window.fetch("/api/photos", {
      headers: { "X-Photo-Code": code },
      cache: "no-store"
    }).then(function (response) {
      if (!response.ok) throw new Error("photos");
      return response.json();
    }).then(function (data) {
      if (data && data.meeting && data.meeting.epoch !== null && isFinite(Number(data.meeting.epoch))) {
        meetingEpoch = Number(data.meeting.epoch);
      }
      if (data && data.first_shot && isFinite(Number(data.first_shot.epoch))) {
        firstShotEpoch = Number(data.first_shot.epoch);
        firstShotIso = data.first_shot.iso || null;
      }
      renderPhotoTime();
    }).catch(function () {});
  }

  function openPhotoBooth() {
    var overlay = document.querySelector("[data-photo-overlay]");
    if (!overlay) return;
    openOverlay(overlay);
    renderPhotoTime();
    var storedCode = storageGet(PHOTO_CODE_KEY);
    if (storedCode) refreshFirstShotFromServer(storedCode);
    var storedPhoto = localGet(PHOTO_DATA_KEY);
    if (storedPhoto) {
      loadStoredPhoto(storedPhoto);
    } else {
      startPhotoCamera();
    }
  }

  // ----- Gallery ---------------------------------------------------------

  function revokeGalleryUrls() {
    galleryUrls.forEach(function (url) {
      try { URL.revokeObjectURL(url); } catch (e) {}
    });
    galleryUrls = [];
  }

  function showGalleryCodePrompt(message) {
    revokeGalleryUrls();
    var wrap = document.querySelector("[data-gallery-code-wrap]");
    var grid = document.querySelector("[data-gallery-grid]");
    var empty = document.querySelector("[data-gallery-empty]");
    var firstLine = document.querySelector("[data-gallery-first]");
    var msg = document.querySelector("[data-gallery-code-message]");
    if (wrap) wrap.hidden = false;
    if (msg) msg.textContent = message || "";
    if (grid) grid.innerHTML = "";
    if (empty) empty.hidden = true;
    if (firstLine) firstLine.hidden = true;
    var input = document.querySelector("[data-gallery-code]");
    if (input) {
      input.value = "";
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    }
  }

  function openGallery() {
    var overlay = document.querySelector("[data-gallery-overlay]");
    if (!overlay) return;
    openOverlay(overlay);
    var code = storageGet(PHOTO_CODE_KEY);
    if (code) {
      loadGallery(code);
    } else {
      showGalleryCodePrompt("Введи код, чтобы открыть галерею.");
    }
  }

  function deletePhoto(id, card, code) {
    if (!window.confirm("Удалить это фото из галереи?")) return;
    window.fetch("/api/photos/" + id, {
      method: "DELETE",
      headers: { "X-Photo-Code": code },
      cache: "no-store"
    }).then(function (response) {
      if (!response.ok) throw new Error("delete");
      return response.json();
    }).then(function () {
      if (card && card.parentNode) card.parentNode.removeChild(card);
      var grid = document.querySelector("[data-gallery-grid]");
      if (grid && !grid.querySelector(".gallery-card")) {
        var empty = document.querySelector("[data-gallery-empty]");
        if (empty) {
          empty.textContent = "Пока нет фото. Самое время сделать первое.";
          empty.hidden = false;
        }
      }
    }).catch(function () {
      window.alert("Не удалось удалить фото. Попробуй ещё раз.");
    });
  }

  function loadGallery(code) {
    if (!code) {
      showGalleryCodePrompt("Введи код, чтобы открыть галерею.");
      return;
    }
    var wrap = document.querySelector("[data-gallery-code-wrap]");
    var grid = document.querySelector("[data-gallery-grid]");
    var empty = document.querySelector("[data-gallery-empty]");
    var firstLine = document.querySelector("[data-gallery-first]");
    var msg = document.querySelector("[data-gallery-code-message]");
    if (empty) empty.hidden = true;
    if (grid) grid.innerHTML = "<p class=\"gallery-loading\">Загружаю…</p>";

    window.fetch("/api/photos", {
      headers: { "X-Photo-Code": code },
      cache: "no-store"
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { response: response, data: data };
      });
    }).then(function (result) {
      if (result.response.status === 403) {
        storageRemove(PHOTO_CODE_KEY);
        showGalleryCodePrompt("Неверный код. Попробуй ещё раз.");
        return;
      }
      if (result.response.status === 503) {
        showGalleryCodePrompt("Галерея не настроена на сервере.");
        return;
      }
      if (!result.response.ok) {
        showGalleryCodePrompt("Не удалось открыть галерею.");
        return;
      }
      storageSet(PHOTO_CODE_KEY, code);
      if (wrap) wrap.hidden = true;
      if (msg) msg.textContent = "";
      var data = result.data || {};
      var photos = Array.isArray(data.photos) ? data.photos : [];
      if (data.meeting && data.meeting.epoch !== null && isFinite(Number(data.meeting.epoch))) {
        meetingEpoch = Number(data.meeting.epoch);
        renderPhotoTime();
      }
      if (data.first_shot && isFinite(Number(data.first_shot.epoch))) {
        firstShotEpoch = Number(data.first_shot.epoch);
        firstShotIso = data.first_shot.iso || null;
        renderPhotoTime();
      }
      var displayMeeting = meetingEpoch !== null && isFinite(meetingEpoch)
        ? meetingEpoch
        : (firstShotEpoch !== null && isFinite(firstShotEpoch) ? firstShotEpoch : null);
      if (firstLine) {
        if (displayMeeting !== null) {
          firstLine.textContent = "Встретились в " + formatMeetingTime(displayMeeting) + " МСК";
          firstLine.hidden = false;
        } else {
          firstLine.hidden = true;
        }
      }
      revokeGalleryUrls();
      if (grid) grid.innerHTML = "";
      if (!photos.length) {
        if (empty) {
          empty.textContent = "Пока нет фото. Самое время сделать первое.";
          empty.hidden = false;
        }
        return;
      }
      photos.forEach(function (photo) {
        var card = document.createElement("div");
        card.className = "gallery-card";
        card.setAttribute("data-photo-id", String(photo.id));
        var media = document.createElement("div");
        media.className = "gallery-card__media";
        var img = document.createElement("img");
        img.alt = "Фото со встречи";
        img.loading = "lazy";
        media.appendChild(img);
        var meta = document.createElement("div");
        meta.className = "gallery-card__meta";
        var caption = document.createElement("strong");
        var displayEpoch = meetingEpoch !== null && isFinite(meetingEpoch)
          ? meetingEpoch
          : (firstShotEpoch !== null && isFinite(firstShotEpoch) ? firstShotEpoch : Number(photo.created_epoch));
        caption.textContent = "Встретились в " + formatMeetingTime(displayEpoch);
        caption.title = "Снимок сохранён: " + formatMeetingTime(Number(photo.created_epoch)) + " МСК";
        var del = document.createElement("button");
        del.type = "button";
        del.className = "gallery-card__delete";
        del.textContent = "Удалить";
        del.addEventListener("click", function () {
          deletePhoto(photo.id, card, code);
        });
        meta.appendChild(caption);
        meta.appendChild(del);
        card.appendChild(media);
        card.appendChild(meta);
        if (grid) grid.appendChild(card);
        window.fetch(photo.url, {
          headers: { "X-Photo-Code": code },
          cache: "no-store"
        }).then(function (response) {
          if (!response.ok) throw new Error("photo");
          return response.blob();
        }).then(function (blob) {
          var url = URL.createObjectURL(blob);
          galleryUrls.push(url);
          img.src = url;
        }).catch(function () {
          img.alt = "Не удалось загрузить фото";
        });
      });
    }).catch(function () {
      showGalleryCodePrompt("Нет связи с сервером. Попробуй ещё раз.");
    });
  }

  function stageBaseUrl() {
    return window.location.protocol + "//" + window.location.host + window.location.pathname;
  }

  function resetStageMeeting(done) {
    if (typeof window.fetch !== "function" ||
        (window.location.protocol !== "http:" && window.location.protocol !== "https:")) {
      done();
      return;
    }
    window.fetch("/api/stage/reset-meeting", { method: "POST", cache: "no-store" })
      .then(function () { done(); })
      .catch(function () { done(); });
  }

  function setupStageTools() {
    var tools = document.querySelector("[data-stage-tools]");
    if (!tools) return;
    tools.hidden = false;
    var status = tools.querySelector("[data-stage-status]");
    if (status) {
      status.textContent = stageOverrideNowMs !== null ? "Таймер сброшен (тест)" : "Таймер обычный";
    }
    var resetBtn = tools.querySelector("[data-stage-reset]");
    var restoreBtn = tools.querySelector("[data-stage-restore]");
    if (resetBtn) {
      resetBtn.disabled = stageOverrideNowMs !== null;
      resetBtn.addEventListener("click", function () {
        resetStageMeeting(function () {
          localRemove(PHOTO_DATA_KEY);
          localRemove(PHOTO_FRAMED_KEY);
          localRemove(PHOTO_SAVED_KEY);
          localSet(STAGE_TIMER_KEY, "arrived");
          window.location.href = stageBaseUrl();
        });
      });
    }
    if (restoreBtn) {
      restoreBtn.addEventListener("click", function () {
        resetStageMeeting(function () {
          localRemove(PHOTO_DATA_KEY);
          localRemove(PHOTO_FRAMED_KEY);
          localRemove(PHOTO_SAVED_KEY);
          localRemove(STAGE_TIMER_KEY);
          window.location.href = stageBaseUrl();
        });
      });
    }
  }

  function setStaticText() {
    setText("[data-config-title]", config.title || "До встречи");
    setText("[data-config-subtitle]", config.subtitle || "Скоро");
    setText("[data-config-final-date]", config.finalDate || "1 января 2027 · Москва");
    setText("[data-config-note]", config.note || "");
    setText("[data-meeting-label]", config.buttonWaiting || "Встретились");
    setText("[data-meeting-hint]", config.lockedHint || "Кнопка откроется, когда самолёт прилетит");
    setText("[data-meeting-subhint]", config.readySubhint || "Не забудь нажать при встрече, раньше не надо 😉");
    setText("[data-config-arrived-kicker]", config.arrivedKicker || "Этот день настал");
    setText("[data-config-arrived]", config.arrivedText || "Встретились.");
    setText("[data-config-arrived-subtitle]", config.arrivedSubtitle || "Даже года не прошло.");
    setText("[data-config-arrived-note]", config.arrivedNote || "Теперь можно просто быть рядом.");

    try {
      var dateParts = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: config.timeZone || "Europe/Moscow"
      }).formatToParts(target);
      var part = {};
      dateParts.forEach(function (item) {
        part[item.type] = item.value;
      });
      setText("[data-config-date]", (part.day + " " + part.month + " " + part.year).toUpperCase());

      var timeText = new Intl.DateTimeFormat("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: config.timeZone || "Europe/Moscow"
      }).format(target);
      setText("[data-config-time]", timeText + " MSK");
    } catch (error) {
      setText("[data-config-date]", "01 JAN 2027");
      setText("[data-config-time]", "08:00 MSK");
    }

    var startLabel = "";
    if (start && !isNaN(start.getTime())) {
      try {
        startLabel = new Intl.DateTimeFormat("ru-RU", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: config.timeZone || "Europe/Moscow"
        }).format(start).replace(/\s*г\.$/, "");
      } catch (error) {
        startLabel = config.startLabel || "Начало";
      }
    } else {
      startLabel = config.startLabel || "Начало";
    }
    setText("[data-config-start]", startLabel);

    renderPhotoTime();
  }

  function init() {
    setStaticText();

    calendarItems = getCalendarItems();
    loadCalendarOpened();
    renderCalendarBanner();
    if (!calendarItems.length) {
      document.querySelectorAll("[data-calendar-open]").forEach(function (node) {
        node.hidden = true;
      });
    }

    var stageToolsAllowed = window.location.protocol === "file:" ||
      window.location.protocol === "oc-preview:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "201.8.90.176";
    if (stageToolsAllowed) {
      if (localGet(STAGE_TIMER_KEY) === "arrived") {
        stageOverrideNowMs = target.getTime() + 1000;
      }
      setupStageTools();
    }

    var button = document.querySelector("[data-meeting-button]");
    if (button) button.addEventListener("click", onMeetingClick);
    var planOpen = document.querySelector("[data-plan-open]");
    if (planOpen) {
      planOpen.addEventListener("click", function () {
        showPlan();
        setRoute("plan");
      });
    }
    var planBack = document.querySelector("[data-plan-back]");
    if (planBack) {
      planBack.addEventListener("click", function () {
        hidePlan();
        setRoute("final", true);
      });
    }

    document.querySelectorAll("[data-calendar-open]").forEach(function (node) {
      node.addEventListener("click", function () {
        openCalendar();
        if (activeOverlay && activeOverlay.matches("[data-calendar-overlay]")) {
          setRoute("calendar");
        }
      });
    });
    document.querySelectorAll("[data-photo-open]").forEach(function (node) {
      node.addEventListener("click", function () {
        openPhotoBooth();
        setRoute("photo");
      });
    });
    document.querySelectorAll("[data-gallery-open]").forEach(function (node) {
      node.addEventListener("click", function () {
        openGallery();
        setRoute("gallery");
      });
    });

    var calendarGrid = document.querySelector("[data-calendar-grid]");
    if (calendarGrid) calendarGrid.addEventListener("click", onCalendarGridClick);

    var capture = document.querySelector("[data-photo-capture]");
    if (capture) capture.addEventListener("click", onPhotoCaptureClick);
    var retake = document.querySelector("[data-photo-retake]");
    if (retake) retake.addEventListener("click", onPhotoRetake);
    var save = document.querySelector("[data-photo-save]");
    if (save) save.addEventListener("click", savePhoto);
    var photoCodeApply = document.querySelector("[data-photo-code-apply]");
    if (photoCodeApply) photoCodeApply.addEventListener("click", savePhoto);
    var photoCodeInput = document.querySelector("[data-photo-code]");
    if (photoCodeInput) {
      photoCodeInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          savePhoto();
        }
      });
    }
    var fileInput = document.querySelector("[data-photo-file]");
    if (fileInput) fileInput.addEventListener("change", onPhotoFileChange);

    var galleryApply = document.querySelector("[data-gallery-code-apply]");
    if (galleryApply) {
      galleryApply.addEventListener("click", function () {
        var input = document.querySelector("[data-gallery-code]");
        loadGallery(input ? input.value.trim() : "");
      });
    }
    var galleryInput = document.querySelector("[data-gallery-code]");
    if (galleryInput) {
      galleryInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          loadGallery(galleryInput.value.trim());
        }
      });
    }

    document.querySelectorAll("[data-overlay-close]").forEach(function (node) {
      node.addEventListener("click", function () {
        var overlay = node.closest ? node.closest(".overlay") : null;
        if (overlay) dismissOverlay(overlay);
      });
    });

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (activeOverlay) {
        dismissOverlay(activeOverlay);
        return;
      }
      if (document.body.classList.contains("is-plan")) {
        hidePlan();
        setRoute("final", true);
      }
    });

    syncServerTime();
    timeSyncIntervalId = window.setInterval(syncServerTime, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) syncServerTime();
    });

    tick();
    if (!unlocked) {
      intervalId = window.setInterval(tick, 1000);
    }

    var params = new URLSearchParams(window.location.search);
    previewAllowed = stageToolsAllowed;
    calendarForceOpen = previewAllowed && params.get("calendar") === "all";
    var preview = previewAllowed ? params.get("preview") : null;
    if (preview) applyPreviewState(preview);

    loadMeetingTime().then(function () {
      if (meetingEpoch !== null && !arrived) {
        showFinal();
      }
      applyRoute(currentLocationRoute(), { initial: true });
    });

    window.addEventListener("popstate", function () {
      applyRoute(currentLocationRoute(), {});
    });
    window.addEventListener("hashchange", function () {
      applyRoute(currentLocationRoute(), {});
    });
  }

  function applyPreviewState(preview) {
    suppressRoutePush = true;
    try {
      if (preview === "ready") {
        unlockMeeting();
      } else if (preview === "final") {
        unlockMeeting();
        showFinal();
      } else if (preview === "plan") {
        unlockMeeting();
        showFinal();
        showPlan();
      } else if (preview === "photo") {
        unlockMeeting();
        showFinal();
        openPhotoBooth();
      } else if (preview === "gallery") {
        unlockMeeting();
        showFinal();
        openGallery();
      } else if (preview === "calendar") {
        openCalendar();
      }
    } finally {
      suppressRoutePush = false;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
