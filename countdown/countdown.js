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
  var intervalId = null;
  var timeSyncIntervalId = null;
  var serverAnchorMs = null;
  var perfAnchorMs = null;
  var fallbackOffsetMs = 0;
  var meetingEpoch = null;

  function nowDate() {
    if (serverAnchorMs !== null && perfAnchorMs !== null) {
      return new Date(serverAnchorMs + (window.performance.now() - perfAnchorMs));
    }
    return new Date(Date.now() + fallbackOffsetMs);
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
    if (typeof window.fetch !== "function") return;
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    window.fetch("/api/meeting", { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("meeting " + response.status);
        return response.json();
      })
      .then(function (data) {
        if (data && data.epoch !== null && isFinite(Number(data.epoch))) {
          meetingEpoch = Number(data.epoch);
          renderMeetingTime();
        }
      })
      .catch(function () {});
  }

  function saveMeetingTime(fallbackDate) {
    if (meetingEpoch === null && fallbackDate) {
      meetingEpoch = fallbackDate.getTime() / 1000;
      renderMeetingTime();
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
    document.body.classList.add("is-here");
    document.body.classList.remove("is-plan");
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
    var clickedAt = nowDate();
    saveMeetingTime(clickedAt);
    button.disabled = true;
    button.setAttribute("aria-disabled", "true");
    document.body.classList.add("is-completing");
    setProgressPercent(100);
    window.setTimeout(showFinal, 950);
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

    var readable = "До встречи " + days + " " + plural(days, labels.days) + ", " +
      hours + " " + plural(hours, labels.hours) + " и " +
      minutes + " " + plural(minutes, labels.minutes);
    setText("[data-sr-status]", readable);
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
  }

  function init() {
    setStaticText();
    var button = document.querySelector("[data-meeting-button]");
    if (button) button.addEventListener("click", onMeetingClick);
    var planOpen = document.querySelector("[data-plan-open]");
    if (planOpen) planOpen.addEventListener("click", showPlan);
    var planBack = document.querySelector("[data-plan-back]");
    if (planBack) planBack.addEventListener("click", hidePlan);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && document.body.classList.contains("is-plan")) hidePlan();
    });

    syncServerTime();
    loadMeetingTime();
    timeSyncIntervalId = window.setInterval(syncServerTime, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) syncServerTime();
    });

    tick();
    if (!unlocked) {
      intervalId = window.setInterval(tick, 1000);
    }

    var isLocalPreview = window.location.protocol === "file:" ||
      window.location.protocol === "oc-preview:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    var preview = isLocalPreview ? new URLSearchParams(window.location.search).get("preview") : null;
    if (preview) {
      window.setTimeout(function () {
        if (preview === "ready") {
          unlockMeeting();
        } else if (preview === "final") {
          unlockMeeting();
          showFinal();
        } else if (preview === "plan") {
          unlockMeeting();
          showFinal();
          showPlan();
        }
      }, 60);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
