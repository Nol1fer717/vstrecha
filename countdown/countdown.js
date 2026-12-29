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

  var PHOTO_DATA_KEY = "countdownPhotoData";
  var PHOTO_FRAMED_KEY = "countdownPhotoFramed";
  var PHOTO_SAVED_KEY = "countdownPhotoSaved";
  var CALENDAR_STORAGE_KEY = "countdownCalendarOpened";
  var CALENDAR_ANSWERS_KEY = "countdownCalendarAnswers";
  var STAGE_TIMER_KEY = "countdownStageTimer";
  var RESULTS_SEEN_KEY = "countdownResultsSeen";
  var HIGHLIGHT_WATCHED_KEY = "countdownValorantHighlightWatched";
  var stageOverrideNowMs = null;
  var firstShotEpoch = null;
  var firstShotIso = null;
  var previewAllowed = false;
  var suppressRoutePush = false;
  var calendarForceOpen = false;
  var calendarItems = [];
  var calendarOpened = {};
  var calendarAnswers = {};
  var calendarTiltCard = null;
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
  var resultsOpen = false;
  var resultsIndex = 0;
  var resultsSlides = [];
  var resultsLottieAnims = [];
  var resultsLottieScriptPromise = null;
  var resultsTgsCache = {};
  var resultsBuilt = false;
  var resultsChapter = null;
  var resultsHtmlByChapter = null;
  var resultsSeenChapters = {};
  var resultsSummaryOpen = false;
  var resultsThanksOpen = false;
  var resultsChanceOpen = false;
  var activeHighlightRoot = null;
  var summaryCardCache = null;
  var summaryCardPromise = null;
  var summaryCardPromiseKey = null;
  var SUMMARY_FILENAME = "nashi-itogi-2026.png";
  var planReturnToResults = false;
  var resultsScrollRaf = null;
  var resultsTouchStartX = 0;
  var resultsTouchStartY = 0;
  var resultsTouchAxis = null;
  var resultsSwipeHandled = false;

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

  function addPathMonthsMsk(baseMs, count) {
    var mskOffsetMs = 3 * 60 * 60 * 1000;
    var wall = new Date(baseMs + mskOffsetMs);
    var totalMonth = wall.getUTCFullYear() * 12 + wall.getUTCMonth() + count;
    var year = Math.floor(totalMonth / 12);
    var month = totalMonth % 12;
    var maxDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    var day = Math.min(wall.getUTCDate(), maxDay);
    return Date.UTC(
      year, month, day,
      wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds(), wall.getUTCMilliseconds()
    ) - mskOffsetMs;
  }

  function formatPathDuration(endMs) {
    if (!start || isNaN(start.getTime())) return "";
    var startMs = start.getTime();
    var months = 0;
    if (endMs > startMs) {
      while (addPathMonthsMsk(startMs, months + 1) <= endMs) {
        months++;
      }
    }
    var rem = Math.max(0, endMs - addPathMonthsMsk(startMs, months));
    var days = Math.floor(rem / 86400000);
    rem -= days * 86400000;
    var hours = Math.floor(rem / 3600000);
    rem -= hours * 3600000;
    var minutes = Math.floor(rem / 60000);
    rem -= minutes * 60000;
    var seconds = Math.floor(rem / 1000);
    return (
      months + "\u00a0\u043c\u0435\u0441 " +
      days + "\u00a0\u0434\u043d " +
      hours + "\u00a0\u0447 " +
      minutes + "\u00a0\u043c\u0438\u043d " +
      seconds + "\u00a0\u0441"
    );
  }

  function renderPathDuration() {
    var valueNode = document.querySelector("[data-path-duration]");
    if (!valueNode) return;
    var root = valueNode.closest ? valueNode.closest(".final__path") : null;
    var labelNode = root ? root.querySelector("[data-path-label]") : null;
    if (labelNode) labelNode.textContent = "\u0412\u0435\u0441\u044c \u043f\u0443\u0442\u044c \u0437\u0430\u043d\u044f\u043b";
    var endMs = meetingEpoch !== null && isFinite(meetingEpoch)
      ? meetingEpoch * 1000
      : nowDate().getTime();
    var text = formatPathDuration(endMs);
    valueNode.textContent = text;
    if (root) {
      root.setAttribute("aria-label", ("\u0412\u0435\u0441\u044c \u043f\u0443\u0442\u044c \u0437\u0430\u043d\u044f\u043b " + text + ", 100%").replace(/\u00a0/g, " "));
    }
  }

  function renderMeetingTime() {
    renderPathDuration();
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
    pauseActiveHighlight();
    resultsOpen = false;
    resultsChapter = null;
    resultsSummaryOpen = false;
    resultsThanksOpen = false;
    resultsChanceOpen = false;
    planReturnToResults = false;
    document.body.classList.remove("has-results");
    document.querySelectorAll("[data-results], [data-results-picker], [data-results-summary], [data-results-thanks], [data-results-chance]").forEach(function (node) {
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

  function showPlan(fromResults) {
    if (resultsOpen || resultsChapter) {
      pauseActiveHighlight();
      resultsOpen = false;
      resultsChapter = null;
      resultsSummaryOpen = false;
      resultsThanksOpen = false;
      resultsChanceOpen = false;
      document.body.classList.remove("has-results");
      document.querySelectorAll("[data-results], [data-results-picker], [data-results-summary], [data-results-thanks], [data-results-chance]").forEach(function (node) {
        node.setAttribute("hidden", "");
      });
    }
    planReturnToResults = !!fromResults;
    document.body.classList.add("is-plan");
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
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
    planReturnToResults = false;
    document.body.classList.remove("is-plan");
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    if (arrived) {
      document.querySelectorAll("[data-arrived]").forEach(function (node) {
        node.removeAttribute("hidden");
      });
    } else {
      document.querySelectorAll("[data-countdown]").forEach(function (node) {
        node.removeAttribute("hidden");
      });
    }
    setText("[data-sr-status]", arrived ? (config.arrivedText || "Встретились.") : "План на Москву закрыт.");
    var heading = document.querySelector(arrived ? "[data-arrived] .final__title" : "[data-countdown] .live-title");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      try {
        heading.focus({ preventScroll: true });
      } catch (error) {
        heading.focus();
      }
    }
  }

  // ----- Year results (swipe story) --------------------------------------

  function resultsMatchesLabel(value) {
    return value + " " + plural(value, ["матч", "матча", "матчей"]);
  }

  function resultsKdaLabel(value) {
    var number = Number(value);
    if (!isFinite(number)) return "—";
    return number.toFixed(2);
  }

  function resultsWinrateLabel(value) {
    var number = Number(value);
    if (!isFinite(number)) return "—";
    return Math.round(number) + "%";
  }

  function resultsGroupedNumber(value) {
    var number = Number(value);
    if (!isFinite(number)) return escapeHtml(String(value || ""));
    return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  }

  function resultsCardsHtml(cards) {
    if (!Array.isArray(cards) || !cards.length) return "";
    return '<div class="yr-cards">' + cards.map(function (card) {
      return '<div class="yr-card"><strong>' + escapeHtml(String(card.value || "")) + '</strong>' +
        '<span>' + escapeHtml(String(card.label || "")) + '</span></div>';
    }).join("") + '</div>';
  }

  function resultsStickersHtml(stickers) {
    if (!Array.isArray(stickers) || !stickers.length) return "";
    return '<div class="yr-stickers">' + stickers.map(function (sticker) {
      var type = sticker.type || "image";
      var src = escapeHtml(String(sticker.src || ""));
      var mediaSrc = escapeHtml(String(sticker.mediaSrc || ""));
      var label = escapeHtml(String(sticker.label || ""));
      var mediaHtml = '<img src="' + src + '" alt="" loading="lazy">';
      if (type === "video" && mediaSrc) {
        mediaHtml = '<video class="yr-sticker__video" src="' + mediaSrc + '" poster="' + src +
          '" loop muted playsinline preload="auto" aria-label="' + label + '"></video>';
      } else if (type === "lottie" && mediaSrc) {
        mediaHtml = '<div class="yr-sticker__lottie" data-lottie-src="' + mediaSrc +
          '" data-lottie-poster="' + src + '" role="img" aria-label="' + label + '"></div>';
      }
      return '<div class="yr-sticker" data-sticker-type="' + escapeHtml(type) + '">' +
        mediaHtml +
        '<span>' + label + '</span>' +
        (sticker.count ? '<small>' + escapeHtml(String(sticker.count)) + '</small>' : '') +
        '</div>';
    }).join("") + '</div>';
  }

  function ensureResultsLottie() {
    if (window.lottie) return Promise.resolve(window.lottie);
    if (!resultsLottieScriptPromise) {
      resultsLottieScriptPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "assets/vendor/lottie.min.js";
        script.async = true;
        script.setAttribute("data-results-lottie-script", "1");
        script.onload = function () {
          if (window.lottie) resolve(window.lottie);
          else reject(new Error("lottie_missing"));
        };
        script.onerror = function () {
          resultsLottieScriptPromise = null;
          reject(new Error("lottie_load"));
        };
        document.head.appendChild(script);
      });
    }
    return resultsLottieScriptPromise;
  }

  function loadResultsTgs(src) {
    if (!resultsTgsCache[src]) {
      resultsTgsCache[src] = fetch(src).then(function (response) {
        if (!response.ok) throw new Error("tgs_fetch");
        return response.arrayBuffer();
      }).then(function (buffer) {
        var stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
        return new Response(stream).json();
      }).catch(function (error) {
        delete resultsTgsCache[src];
        throw error;
      });
    }
    return resultsTgsCache[src];
  }

  function setupResultsStickerLotties() {
    var holders = document.querySelectorAll("[data-results-track] .yr-sticker__lottie");
    holders.forEach(function (holder) {
      if (holder.getAttribute("data-lottie-pending") === "1" ||
          holder.getAttribute("data-lottie-failed") === "1" ||
          holder.querySelector("canvas")) return;
      var src = holder.getAttribute("data-lottie-src");
      if (!src) return;
      holder.setAttribute("data-lottie-pending", "1");
      Promise.all([ensureResultsLottie(), loadResultsTgs(src)]).then(function (results) {
        holder.removeAttribute("data-lottie-pending");
        if (!holder.isConnected || holder.querySelector("canvas")) return;
        var exists = resultsLottieAnims.some(function (entry) { return entry.holder === holder; });
        if (exists) return;
        var anim = results[0].loadAnimation({
          container: holder,
          renderer: "canvas",
          loop: true,
          autoplay: false,
          animationData: JSON.parse(JSON.stringify(results[1]))
        });
        resultsLottieAnims.push({ anim: anim, holder: holder });
        syncResultsStickerMedia();
      }).catch(function () {
        holder.removeAttribute("data-lottie-pending");
        holder.setAttribute("data-lottie-failed", "1");
        if (!holder.isConnected) return;
        holder.innerHTML = "";
        var fallback = document.createElement("img");
        fallback.src = holder.getAttribute("data-lottie-poster") || "";
        fallback.alt = "";
        holder.appendChild(fallback);
      });
    });
  }

  function pauseResultsStickerMedia() {
    resultsLottieAnims.forEach(function (entry) {
      try { entry.anim.destroy(); } catch (error) {}
      if (entry.holder) entry.holder.innerHTML = "";
    });
    resultsLottieAnims = [];
    document.querySelectorAll("[data-results] .yr-sticker__video").forEach(function (video) {
      try { video.pause(); } catch (error) {}
    });
  }

  function syncResultsStickerMedia() {
    var active = resultsOpen && !!resultsChapter && resultsRootVisible();
    document.querySelectorAll("[data-results] .yr-sticker__video").forEach(function (video) {
      var slide = video.closest ? video.closest(".yr-slide") : null;
      var idx = slide ? resultsSlides.indexOf(slide) : -1;
      if (active && idx === resultsIndex) {
        video.muted = true;
        var p = video.play();
        if (p && p.catch) p.catch(function () {});
      } else {
        video.pause();
      }
    });
    resultsLottieAnims.forEach(function (entry) {
      if (!entry.holder.isConnected) return;
      var slide = entry.holder.closest ? entry.holder.closest(".yr-slide") : null;
      var idx = slide ? resultsSlides.indexOf(slide) : -1;
      try {
        if (active && idx === resultsIndex) entry.anim.play();
        else entry.anim.pause();
      } catch (error) {}
    });
  }

  function resultsRootVisible() {
    var root = document.querySelector("[data-results]");
    return !!(root && !root.hidden);
  }

  function resultsAgentSlug(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function resultsAgentIconHtml(name, modifier) {
    var slug = resultsAgentSlug(name);
    if (!slug) return "";
    return '<img class="yr-agent-icon yr-agent-icon--' + modifier + '" src="assets/agents/' + slug +
      '.png" alt="" loading="lazy">';
  }

  function resultsKickerHtml(text, services, large) {
    var badges = (Array.isArray(services) ? services : []).map(function (service) {
      return '<span class="yr-badge yr-badge--' + service + (large ? " yr-badge--lg" : "") + '">' +
        '<img src="assets/icons/' + service + '.svg" alt=""></span>';
    }).join("");
    return '<p class="yr-kicker">' + badges + escapeHtml(text || "") + '</p>';
  }

  function buildResultsSlides() {
    if (resultsBuilt) return true;
    resultsBuilt = true;

    var data = window.YEAR_RESULTS;
    var chapter = data && data.chapter;
    var track = document.querySelector("[data-results-track]");
    var dots = document.querySelector("[data-results-dots]");
    if (!track || !dots || !chapter) return false;

    var total = Number(chapter.totalMatches) || 0;
    var score = chapter.score || {};
    var wins = Number(score.wins) || 0;
    var losses = Number(score.losses) || 0;
    var draws = Number(score.draws) || 0;
    var decided = wins + losses;
    var winrate = decided > 0 ? (wins / decided) * 100 : 0;
    var year = data.year || "";
    var players = Array.isArray(chapter.players) ? chapter.players.slice() : [];
    if (!players.length && Array.isArray(chapter.agents)) {
      players = [
        { name: "Юра", agents: chapter.agents.yura || [] },
        { name: "Карина", agents: chapter.agents.karina || [] }
      ];
    }

    var valorantSlides = [];
    var communicationSlides = [];

    valorantSlides.push(
      '<article class="yr-slide" aria-label="Итоги года">' +
        resultsKickerHtml(chapter.kicker || "Глава 01 · Valorant", ["valorant"], true) +
        '<h2 class="yr-title" tabindex="-1">Итоги <em>года</em></h2>' +
        '<p class="yr-hint">свайпни влево</p>' +
      '</article>'
    );

    var invites = chapter.invites;
    if (invites) {
      var invYura = Number(invites.yura) || 0;
      var invKarina = Number(invites.karina) || 0;
      var invTotal = invYura + invKarina || 1;
      var invYuraW = (invYura / invTotal * 100).toFixed(3);
      var invKarinaW = (invKarina / invTotal * 100).toFixed(3);
      var invQuoteCard = function (name, list) {
        var lines = (Array.isArray(list) ? list : []).map(function (q) {
          return '<p class="yr-invite__quote-line">«' + escapeHtml(q) + '»</p>';
        }).join("");
        return '<div class="yr-invite__quote">' +
          '<span class="yr-invite__quote-author">' + escapeHtml(name) + '</span>' + lines + '</div>';
      };
      var invSplit = (Array.isArray(invites.split) ? invites.split : []).map(function (row) {
        var sy = Number(row.yura) || 0;
        var sk = Number(row.karina) || 0;
        return '<div class="yr-invite__bd-card">' +
          '<span class="yr-invite__bd-label">' + escapeHtml(row.label || "") + '</span>' +
          '<strong class="yr-invite__bd-num">' + sy + ' : ' + sk + '</strong>' +
          '<span class="yr-invite__bd-sub">' + escapeHtml(invites.yuraName || "Юра") + ' : ' +
            escapeHtml(invites.karinaName || "Карина") + '</span>' +
        '</div>';
      }).join("");
      valorantSlides.push(
        '<article class="yr-slide yr-slide--invites" aria-label="' + escapeHtml(invites.kicker || "Кто кого звал в валик?") + '">' +
          resultsKickerHtml(invites.kicker || "Кто кого звал в валик?", ["valorant"], false) +
          '<div class="yr-invite">' +
            '<div class="yr-invite__people">' +
              '<div class="yr-invite__person"><strong class="yr-invite__num" data-invite-yura>' + invYura + '</strong>' +
                '<span class="yr-invite__name">' + escapeHtml(invites.yuraName || "Юра") + '</span></div>' +
              '<div class="yr-invite__person"><strong class="yr-invite__num" data-invite-karina>' + invKarina + '</strong>' +
                '<span class="yr-invite__name">' + escapeHtml(invites.karinaName || "Карина") + '</span></div>' +
            '</div>' +
            '<div class="yr-bar yr-invite__bar" aria-hidden="true">' +
              '<span class="yr-bar__w" style="width:' + invYuraW + '%"></span>' +
              '<span class="yr-bar__l" style="width:' + invKarinaW + '%"></span>' +
            '</div>' +
            (invites.lead ? '<p class="yr-invite__lead">' + escapeHtml(invites.lead) + '</p>' : '') +
            '<div class="yr-invite__quotes">' +
              invQuoteCard(invites.yuraName || "Юра", invites.yuraQuotes) +
              invQuoteCard(invites.karinaName || "Карина", invites.karinaQuotes) +
            '</div>' +
            (invSplit ? '<div class="yr-invite__breakdown">' + invSplit + '</div>' : '') +
          '</div>' +
        '</article>'
      );
    }

    valorantSlides.push(
      '<article class="yr-slide yr-slide--matches" aria-label="' + resultsMatchesLabel(total) + ' вместе">' +
        '<figure class="yr-matches-hero">' +
          '<img src="assets/valorant-625.jpg" alt="Наши персонажи в Valorant" width="736" height="992">' +
        '</figure>' +
        '<div class="yr-big">' + total + '</div>' +
        '<p class="yr-label">матчей вместе за ' + escapeHtml(year) + ' год</p>' +
      '</article>'
    );

    valorantSlides.push(
      '<article class="yr-slide yr-slide--winrate" aria-label="Наш винрейт">' +
        resultsKickerHtml("Наш винрейт", ["valorant"], false) +
        '<div class="yr-winrate">' +
          '<div class="yr-winrate__layout">' +
            '<div class="yr-winrate__hero">' +
              '<div class="yr-big yr-big--score yr-winrate__score">' + Math.round(winrate) + '%</div>' +
              '<p class="yr-label yr-winrate__label">побед</p>' +
            '</div>' +
            '<div class="yr-scorelegend">' +
              '<span class="yr-scorepill yr-scorepill--w"><strong>' + wins + '</strong> побед</span>' +
              '<span class="yr-scorepill yr-scorepill--d"><strong>' + draws + '</strong> ничьих</span>' +
              '<span class="yr-scorepill yr-scorepill--l"><strong>' + losses + '</strong> поражений</span>' +
            '</div>' +
          '</div>' +
          '<div class="yr-scorebar" aria-hidden="true">' +
            '<span class="yr-scorebar__w" style="flex:' + wins + ' 1 0"></span>' +
            '<span class="yr-scorebar__d" style="flex:' + draws + ' 1 0"></span>' +
            '<span class="yr-scorebar__l" style="flex:' + losses + ' 1 0"></span>' +
          '</div>' +
        '</div>' +
      '</article>'
    );

    var acts = Array.isArray(chapter.acts) ? chapter.acts : [];
    var actsMax = acts.reduce(function (acc, act) {
      return Math.max(acc, Number(act.matches) || 0);
    }, 0) || 1;
    var actsHtml = acts.map(function (act) {
      var matches = Number(act.matches) || 0;
      var height = Math.max(8, Math.round((matches / actsMax) * 130));
      return '<div class="yr-act">' +
        '<span class="yr-act__value">' + matches + '</span>' +
        '<div class="yr-act__bar" style="height:' + height + 'px"></div>' +
        '<span class="yr-act__id">' + escapeHtml(act.id || "") + '</span>' +
        '<span class="yr-act__label">' + escapeHtml(act.label || "") + '</span>' +
        '</div>';
    }).join("");

    valorantSlides.push(
      '<article class="yr-slide" aria-label="Количество игр вместе по каждому акту">' +
        resultsKickerHtml("Количество игр вместе по каждому акту", ["valorant"], false) +
        '<h3 class="yr-title yr-title--sm">От A1 до A6</h3>' +
        '<div class="yr-acts">' + actsHtml + '</div>' +
      '</article>'
    );

    players.forEach(function (player) {
      var agents = (Array.isArray(player.agents) ? player.agents.slice() : []).sort(function (a, b) {
        return (Number(b.matches) || 0) - (Number(a.matches) || 0);
      });
      var top = agents.slice(0, 3).map(function (row, index) {
        var matches = Number(row.matches) || 0;
        return '<li class="yr-top-agent">' +
          '<span class="yr-rank">' + (index + 1) + '</span>' +
          '<span class="yr-top-agent__icon-cell">' + resultsAgentIconHtml(row.name, "top") + '</span>' +
          '<div><span class="yr-top-agent__name">' + escapeHtml(row.name || "") + '</span>' +
          '<span class="yr-top-agent__games">' + resultsMatchesLabel(matches) + '</span></div>' +
          '<div class="yr-top-agent__stats"><strong>' + resultsKdaLabel(row.kda) + ' KDA</strong>' +
          '<span>' + resultsWinrateLabel(row.winrate) + ' побед</span></div>' +
          '</li>';
      }).join("");
      var rows = agents.map(function (row) {
        return '<tr><td>' + resultsAgentIconHtml(row.name, "table") + escapeHtml(row.name || "") + '</td>' +
          '<td>' + (Number(row.matches) || 0) + '</td>' +
          '<td>' + resultsKdaLabel(row.kda) + '</td>' +
          '<td>' + resultsWinrateLabel(row.winrate) + '</td></tr>';
      }).join("");

      valorantSlides.push(
        '<article class="yr-slide" aria-label="Персонажи: ' + escapeHtml(player.name || "") + '">' +
          resultsKickerHtml(player.name || "", ["valorant"], false) +
          '<h3 class="yr-title yr-title--sm">Топ персонажей</h3>' +
          '<div class="yr-agents">' +
            '<ol class="yr-top-list">' + top + '</ol>' +
            '<table class="yr-agent-table">' +
              '<thead><tr><th>Персонаж</th><th>Игры</th><th>KDA</th><th>Винрейт</th></tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
        '</article>'
      );
    });

    var highlight = chapter.highlight;
    if (highlight) {
      var joke = highlight.joke || {};
      var real = highlight.real || {};
      valorantSlides.push(
        '<article class="yr-slide yr-slide--highlight" aria-label="' + escapeHtml(highlight.title || "Твой хайлайт года 🔥") + '">' +
          resultsKickerHtml(chapter.kicker || "Глава 01 · Valorant", ["valorant"], false) +
          '<h3 class="yr-title yr-title--sm">' + escapeHtml(highlight.title || "Твой хайлайт года 🔥") + '</h3>' +
          '<div class="yr-highlight" data-highlight-root>' +
            '<div class="yr-highlight__item" data-highlight-item="joke">' +
              '<video class="yr-highlight__video" data-highlight-video="joke" controls playsinline preload="metadata" poster="' + escapeHtml(joke.poster || "") + '">' +
                '<source src="' + escapeHtml(joke.src || "") + '" type="video/mp4">' +
              '</video>' +
            '</div>' +
            '<p class="yr-highlight__transition" data-highlight-transition hidden>' + escapeHtml(highlight.transition || "") + '</p>' +
            '<div class="yr-highlight__item" data-highlight-item="real" hidden>' +
              '<video class="yr-highlight__video" data-highlight-video="real" controls playsinline preload="metadata" poster="' + escapeHtml(real.poster || "") + '">' +
                '<source src="' + escapeHtml(real.src || "") + '" type="video/mp4">' +
              '</video>' +
            '</div>' +
          '</div>' +
          '<button class="yr-highlight__skip" type="button" data-highlight-skip>Пропустить</button>' +
        '</article>'
      );
    }

    var communication = data.communication;
    if (communication) {
      communicationSlides.push(
        '<article class="yr-slide" aria-label="Глава Общение">' +
          resultsKickerHtml(communication.kicker || "Глава 02 · Общение", ["telegram", "discord", "tiktok"], true) +
          '<h3 class="yr-title">Наше <em>общение</em></h3>' +
          '<p class="yr-label">' + escapeHtml(communication.label || "Telegram, Discord и TikTok — в цифрах") + '</p>' +
          '<p class="yr-sub">' + escapeHtml(communication.sub || year) + '</p>' +
          '<p class="yr-hint">свайпни влево</p>' +
        '</article>'
      );

      var telegram = communication.telegram;
      if (telegram) {
        var tgKicker = telegram.kicker || "Глава 02 · Общение · Telegram";
        var tgKickerHtml = resultsKickerHtml(tgKicker, ["telegram"], false);
        var tgTotal = Number(telegram.totalMessages) || 0;
        var tgSenders = Array.isArray(telegram.bySender) ? telegram.bySender : [];
        var tgSenderTotal = tgSenders.reduce(function (acc, item) {
          return acc + (Number(item.messages) || 0);
        }, 0) || 1;
        var tgSplit = tgSenders.slice(0, 2).map(function (item, index) {
          var width = (Number(item.messages) || 0) / tgSenderTotal * 100;
          return '<span class="yr-bar__' + (index === 0 ? "w" : "l") + '" style="width:' + width.toFixed(3) + '%"></span>';
        }).join("");
        var tgLegend = tgSenders.map(function (item) {
          return '<span><strong>' + escapeHtml(item.name || "") + '</strong> ' +
            resultsGroupedNumber(item.messages) + '</span>';
        }).join("");
        communicationSlides.push(
          '<article class="yr-slide" aria-label="Telegram: сообщения">' +
            tgKickerHtml +
            '<div class="yr-big yr-big--long">' + resultsGroupedNumber(tgTotal) + '</div>' +
            '<p class="yr-label">сообщений в Telegram</p>' +
            '<div class="yr-result">' +
              '<div class="yr-bar" aria-hidden="true">' + tgSplit + '</div>' +
              '<div class="yr-legend">' + tgLegend + '</div>' +
            '</div>' +
            '<p class="yr-sub">' + escapeHtml(telegram.period || "") + '</p>' +
            (telegram.totalCaption ? '<p class="yr-humor">' + escapeHtml(telegram.totalCaption) + '</p>' : '') +
          '</article>'
        );

        var starters = Array.isArray(telegram.starters) ? telegram.starters : [];
        var firstMessage = telegram.firstMessage || {};
        communicationSlides.push(
          '<article class="yr-slide" aria-label="Telegram: новые разговоры">' +
            tgKickerHtml +
            '<h3 class="yr-title yr-title--sm">Кто начинает разговор</h3>' +
            resultsCardsHtml(starters.map(function (item) {
              return { value: resultsGroupedNumber(item.count), label: item.name || "" };
            })) +
            '<p class="yr-label">' + escapeHtml(firstMessage.label || ("Первое сообщение года — от " + (firstMessage.name || ""))) + '</p>' +
            '<p class="yr-sub">' + escapeHtml(firstMessage.date || "") + '</p>' +
            (telegram.startersCaption ? '<p class="yr-humor">' + escapeHtml(telegram.startersCaption) + '</p>' : '') +
          '</article>'
        );

        var replyMean = Array.isArray(telegram.replyMean) ? telegram.replyMean : [];
        communicationSlides.push(
          '<article class="yr-slide" aria-label="Telegram: скорость ответа">' +
            tgKickerHtml +
            '<div class="yr-big yr-big--long">' + escapeHtml(telegram.replyTypical || "") + '</div>' +
            '<p class="yr-label">обычно отвечаем друг другу</p>' +
            resultsCardsHtml(replyMean.map(function (item) {
              return { value: item.value || "", label: (item.name || "") + " · среднее время ответа" };
            })) +
            (telegram.replyCaption ? '<p class="yr-humor">' + escapeHtml(telegram.replyCaption) + '</p>' : '') +
          '</article>'
        );

        communicationSlides.push(
          '<article class="yr-slide" aria-label="Telegram: ритм и медиа">' +
            tgKickerHtml +
            '<h3 class="yr-title yr-title--sm">Ритм и медиа</h3>' +
            resultsCardsHtml(telegram.cards || []) +
            (Array.isArray(telegram.mediaBySender) && telegram.mediaBySender.length
              ? '<p class="yr-media-split">' + telegram.mediaBySender.map(function (line) {
                  return '<span class="yr-media-split__line">' + escapeHtml(line) + '</span>';
                }).join("") + '</p>'
              : '') +
            resultsStickersHtml(telegram.stickers) +
            (telegram.note ? '<p class="yr-humor">' + escapeHtml(telegram.note) + '</p>' : '') +
          '</article>'
        );

        var fun = telegram.fun;
        if (fun) {
          communicationSlides.push(
            '<article class="yr-slide" aria-label="' + escapeHtml(fun.title || "Рекорды и привычки") + '">' +
              resultsKickerHtml(fun.kicker || tgKicker, ["telegram"], false) +
              '<h3 class="yr-title yr-title--sm">' + escapeHtml(fun.title || "Рекорды и привычки") + '</h3>' +
              resultsCardsHtml(fun.cards || []) +
              (fun.note ? '<p class="yr-humor">' + escapeHtml(fun.note) + '</p>' : '') +
            '</article>'
          );
        }
      }

      var streak = communication.streak;
      if (streak) {
        communicationSlides.push(
          '<article class="yr-slide yr-slide--streak" aria-label="' + escapeHtml(streak.ariaLabel || "93 дня подряд") + '">' +
            resultsKickerHtml(streak.kicker || "Глава 02 · Общение · Telegram", ["telegram"], false) +
            '<div class="yr-big">' + (Number(streak.days) || 0) + '</div>' +
            '<p class="yr-label">' + escapeHtml(streak.label || "дня подряд") + '</p>' +
            (streak.caption ? '<p class="yr-caption">' + escapeHtml(streak.caption) + '</p>' : '') +
            resultsCardsHtml(streak.cards || []) +
          '</article>'
        );
      }

      var pause = communication.pause;
      if (pause) {
        communicationSlides.push(
          '<article class="yr-slide yr-slide--streak yr-slide--pause" aria-label="' + escapeHtml(pause.ariaLabel || "Самая длинная пауза") + '">' +
            resultsKickerHtml(pause.kicker || "Глава 02 · Общение · Telegram", ["telegram"], false) +
            '<div class="yr-big">' + (Number(pause.days) || 0) + '</div>' +
            '<p class="yr-label">' + escapeHtml(pause.label || "дней без сообщений") + '</p>' +
            (pause.caption ? '<p class="yr-caption">' + escapeHtml(pause.caption) + '</p>' : '') +
            resultsCardsHtml(pause.cards || []) +
            (pause.note ? '<p class="yr-humor">' + escapeHtml(pause.note) + '</p>' : '') +
          '</article>'
        );
      }

      var tiktok = communication.tiktok;
      if (tiktok) {
        var tiktokMatchHtml = '';
        if (tiktok.matchFact || tiktok.matchChance) {
          tiktokMatchHtml = '<div class="yr-tiktok__match">' +
            (tiktok.matchFact ? '<p class="yr-tiktok__match-fact">' + escapeHtml(tiktok.matchFact) + '</p>' : '') +
            (tiktok.matchNote ? '<p class="yr-tiktok__match-note">' + escapeHtml(tiktok.matchNote) + '</p>' : '') +
            (tiktok.matchChance ? '<p class="yr-tiktok__match-chance">' + escapeHtml(tiktok.matchChance) + '</p>' : '') +
            (tiktok.matchCompare ? '<p class="yr-tiktok__match-compare">' + escapeHtml(tiktok.matchCompare) + '</p>' : '') +
            '</div>';
        }
        communicationSlides.push(
          '<article class="yr-slide yr-slide--streak yr-tiktok" aria-label="' + escapeHtml(tiktok.ariaLabel || "Огонёк TikTok — 303 дня") + '">' +
            resultsKickerHtml(tiktok.kicker || "Глава 02 · Общение · TikTok", ["tiktok"], false) +
            '<div class="yr-tiktok__row">' +
              '<span class="yr-flame" aria-hidden="true"><img src="assets/icons/flame.svg" alt=""></span>' +
              '<div class="yr-big">' + (Number(tiktok.days) || 0) + '</div>' +
            '</div>' +
            '<p class="yr-label">' + escapeHtml(tiktok.label || "дней подряд наш огонёк") + '</p>' +
            (tiktok.caption ? '<p class="yr-caption">' + escapeHtml(tiktok.caption) + '</p>' : '') +
            resultsCardsHtml(tiktok.cards || []) +
            tiktokMatchHtml +
          '</article>'
        );
      }

      var discord = communication.discord;
      if (discord) {
        communicationSlides.push(
          '<article class="yr-slide" aria-label="Discord">' +
            resultsKickerHtml(discord.kicker || "Глава 02 · Общение · Discord", ["discord"], true) +
            '<div class="yr-big yr-big--long">' + resultsGroupedNumber(discord.voiceMinutes) + '</div>' +
            '<p class="yr-label">минут в голосовом чате</p>' +
            '<p class="yr-caption">' + escapeHtml(discord.caption || "Время, проведённое вместе в Discord") + '</p>' +
            resultsCardsHtml([
              { value: "≈ " + resultsGroupedNumber(discord.voiceDays), label: "суток в голосовом чате" },
              { value: resultsGroupedNumber(discord.serverDays), label: "дней на любимом сервере" }
            ]) +
          '</article>'
        );
      }

      var dictionary = communication.dictionary;
      if (dictionary) {
        var dictSections = Array.isArray(dictionary.sections) ? dictionary.sections : [];
        var dictHtml = dictSections.map(function (section) {
          var items = Array.isArray(section.items) ? section.items : [];
          return '<div class="yr-dict__section">' +
            '<h4 class="yr-dict__section-title">' + escapeHtml(section.title || "") + '</h4>' +
            '<ol class="yr-dict__list">' + items.map(function (item, itemIndex) {
              return '<li class="yr-dict__item">' +
                '<span class="yr-dict__num">' + String(itemIndex + 1).padStart(2, "0") + '</span>' +
                '<div><span class="yr-dict__word">' + escapeHtml(item.word || "") + '</span></div></li>';
            }).join("") + '</ol></div>';
        }).join("");
        communicationSlides.push(
          '<article class="yr-slide" aria-label="' + escapeHtml(dictionary.title || "Наш словарь года") + '">' +
            resultsKickerHtml(dictionary.kicker || "Глава 02 · Общение · Discord", ["discord"], false) +
            '<h3 class="yr-title yr-title--sm">' + escapeHtml(dictionary.title || "Наш словарь года") + '</h3>' +
            (dictionary.lede ? '<p class="yr-dict__lede">' + escapeHtml(dictionary.lede) + '</p>' : '') +
            '<div class="yr-dict">' + dictHtml + '</div>' +
          '</article>'
        );
      }
    }

    resultsHtmlByChapter = {
      valorant: valorantSlides,
      communication: communicationSlides
    };
    return valorantSlides.length > 0 || communicationSlides.length > 0;
  }

  function renderResultsChapter(chapterKey) {
    pauseResultsStickerMedia();
    if (!buildResultsSlides()) return false;
    var html = resultsHtmlByChapter && resultsHtmlByChapter[chapterKey];
    var track = document.querySelector("[data-results-track]");
    var dots = document.querySelector("[data-results-dots]");
    if (!track || !dots || !html || !html.length) return false;
    resultsChapter = chapterKey;
    track.innerHTML = html.join("");
    resultsSlides = Array.prototype.slice.call(track.querySelectorAll(".yr-slide"));
    dots.innerHTML = resultsSlides.map(function (_, index) {
      return '<button class="yr-dot" type="button" data-results-dot="' + index +
        '" aria-label="Слайд ' + (index + 1) + '"></button>';
    }).join("");
    setupHighlightSlide();
    setupResultsStickerLotties();
    resultsIndex = 0;
    updateResultsUi();
    window.requestAnimationFrame(function () {
      track.scrollLeft = 0;
      updateResultsUi();
    });
    return true;
  }

  function updateResultsUi() {
    var total = resultsSlides.length;
    if (!total) return;
    resultsIndex = Math.max(0, Math.min(total - 1, resultsIndex));
    setText("[data-results-counter]", (resultsIndex + 1) + " / " + total);
    document.querySelectorAll("[data-results-dot]").forEach(function (dot) {
      var active = Number(dot.getAttribute("data-results-dot")) === resultsIndex;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-current", active ? "true" : "false");
    });
    var prev = document.querySelector("[data-results-prev]");
    var next = document.querySelector("[data-results-next]");
    if (prev) prev.disabled = resultsIndex === 0;
    if (next) next.disabled = resultsIndex === total - 1;
    syncHighlightForCurrentSlide();
    syncResultsStickerMedia();
    updateChapterSummaryButtons();
  }

  function resetHighlightVideo(video) {
    if (!video) return;
    try { video.pause(); } catch (error) {}
    try {
      if (video.currentTime !== 0) video.currentTime = 0;
    } catch (error) {}
  }

  function setupHighlightSlide() {
    activeHighlightRoot = null;
    var root = document.querySelector("[data-results] [data-highlight-root]");
    if (!root) return;
    var jokeItem = root.querySelector('[data-highlight-item="joke"]');
    var realItem = root.querySelector('[data-highlight-item="real"]');
    var transition = root.querySelector("[data-highlight-transition]");
    var slide = root.closest ? root.closest(".yr-slide") : null;
    var skip = slide ? slide.querySelector("[data-highlight-skip]") : null;
    var jokeVideo = root.querySelector('[data-highlight-video="joke"]');
    var realVideo = root.querySelector('[data-highlight-video="real"]');
    var state = { mode: "first", jokeEnded: false, realEnded: false, active: false };
    root.__highlightState = state;

    function setMode(mode) {
      state.mode = mode;
      root.setAttribute("data-highlight-mode", mode);
      if (jokeItem) jokeItem.hidden = mode === "second";
      if (realItem) realItem.hidden = mode === "first";
      if (transition) transition.hidden = mode !== "second";
      if (skip) skip.hidden = mode !== "first";
    }

    root.__setHighlightMode = setMode;
    root.__videos = [jokeVideo, realVideo].filter(Boolean);

    if (jokeVideo) {
      jokeVideo.addEventListener("ended", function () {
        if (!state.active || state.mode !== "first") return;
        state.jokeEnded = true;
        setMode("second");
      });
    }
    if (realVideo) {
      realVideo.addEventListener("ended", function () {
        if (!state.active) return;
        state.realEnded = true;
        if (state.jokeEnded && state.realEnded) {
          localSet(HIGHLIGHT_WATCHED_KEY, "1");
        }
      });
    }
    [jokeVideo, realVideo].forEach(function (video) {
      if (!video) return;
      video.addEventListener("play", function () {
        [jokeVideo, realVideo].forEach(function (other) {
          if (other && other !== video && !other.paused) other.pause();
        });
      });
    });
    if (skip) {
      skip.addEventListener("click", function () {
        if (state.mode !== "first") return;
        if (jokeVideo) {
          try { jokeVideo.pause(); } catch (error) {}
        }
        setMode("second");
      });
    }
    setMode("first");
  }

  function activateHighlight(root) {
    if (!root || !root.__highlightState) return;
    var state = root.__highlightState;
    var watched = localGet(HIGHLIGHT_WATCHED_KEY) === "1";
    state.active = true;
    state.jokeEnded = watched;
    state.realEnded = watched;
    resetHighlightVideo(root.querySelector('[data-highlight-video="joke"]'));
    resetHighlightVideo(root.querySelector('[data-highlight-video="real"]'));
    root.__setHighlightMode(watched ? "choice" : "first");
  }

  function deactivateHighlight(root) {
    if (!root || !root.__highlightState) return;
    var state = root.__highlightState;
    state.active = false;
    (root.__videos || []).forEach(resetHighlightVideo);
    var watched = localGet(HIGHLIGHT_WATCHED_KEY) === "1";
    if (!watched) {
      state.jokeEnded = false;
      state.realEnded = false;
    }
    root.__setHighlightMode(watched ? "choice" : "first");
  }

  function syncHighlightForCurrentSlide() {
    var currentRoot = null;
    if (resultsOpen && resultsChapter && resultsSlides.length) {
      var slide = resultsSlides[resultsIndex];
      currentRoot = slide ? slide.querySelector("[data-highlight-root]") : null;
    }
    if (currentRoot === activeHighlightRoot) return;
    if (activeHighlightRoot) deactivateHighlight(activeHighlightRoot);
    activeHighlightRoot = currentRoot;
    if (activeHighlightRoot) activateHighlight(activeHighlightRoot);
  }

  function pauseActiveHighlight() {
    pauseResultsStickerMedia();
    if (!activeHighlightRoot) return;
    var root = activeHighlightRoot;
    deactivateHighlight(root);
    activeHighlightRoot = null;
  }

  function summaryData() {
    var data = window.YEAR_RESULTS || {};
    var chapter = data.chapter || {};
    var score = chapter.score || {};
    var wins = Number(score.wins) || 0;
    var losses = Number(score.losses) || 0;
    var draws = Number(score.draws) || 0;
    var total = Number(chapter.totalMatches) || 0;
    var decided = wins + losses;
    var winrate = decided > 0 ? Math.round((wins / decided) * 100) : 0;
    var players = Array.isArray(chapter.players) ? chapter.players : [];
    var favorites = players.map(function (player) {
      var agents = Array.isArray(player.agents) ? player.agents.slice() : [];
      agents.sort(function (a, b) {
        return (Number(b.matches) || 0) - (Number(a.matches) || 0);
      });
      return agents.length ? (agents[0].name || "") : "";
    }).filter(Boolean);
    var communication = data.communication || {};
    var telegram = communication.telegram || {};
    var discord = communication.discord || {};
    var messages = Number(telegram.totalMessages) || 0;
    var voiceMinutes = Number(discord.voiceMinutes) || 0;
    var voiceDays = Number(discord.voiceDays) || Math.round(voiceMinutes / 1440);
    var serverDays = Number(discord.serverDays) || 0;
    var tiktok = communication.tiktok || {};
    var tiktokDays = Number(tiktok.days) || 0;
    var grouped = function (value) {
      return String(Math.round(Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
    };
    return {
      winsNum: wins,
      drawsNum: draws,
      lossesNum: losses,
      totalMatches: grouped(total),
      wins: grouped(wins),
      losses: grouped(losses),
      draws: grouped(draws),
      winrate: winrate,
      favoriteAgents: favorites.length === 2
        ? "у меня " + favorites[0] + " · у тебя " + favorites[1]
        : favorites.join(" и "),
      totalMessages: grouped(messages),
      voiceMinutes: grouped(voiceMinutes),
      voiceDays: voiceDays,
      serverDays: grouped(serverDays),
      tiktokDays: grouped(tiktokDays),
      moodFirst: "Почти год были на расстоянии,",
      moodSecond: "а теперь уже рядом."
    };
  }

  function loadSummaryImage(src) {
    return new Promise(function (resolve) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { resolve(null); };
      image.src = src;
    });
  }

  function summaryCanvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error("empty blob"));
        }, "image/png");
        return;
      }
      try {
        var dataUrl = canvas.toDataURL("image/png");
        var binary = window.atob(dataUrl.split(",")[1]);
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        resolve(new Blob([bytes], { type: "image/png" }));
      } catch (error) {
        reject(error);
      }
    });
  }

  function summaryRoundRect(ctx, x, y, w, h, radius) {
    var r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function summarySparkle(ctx, cx, cy, r, color) {
    var k = 0.14;
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx + r * k, cy - r * k, cx + r, cy);
    ctx.quadraticCurveTo(cx + r * k, cy + r * k, cx, cy + r);
    ctx.quadraticCurveTo(cx - r * k, cy + r * k, cx - r, cy);
    ctx.quadraticCurveTo(cx - r * k, cy - r * k, cx, cy - r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function summaryFont(weight, size, family, italic) {
    return (italic ? "italic " : "") + weight + " " + size + "px " + family;
  }

  function summaryDrawBadge(ctx, image, x, y, size, bg, border, fallback, fallbackColor) {
    summaryRoundRect(ctx, x, y, size, size, size * 0.28);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (image && image.width) {
      var iconSize = size * 0.52;
      ctx.drawImage(image, x + (size - iconSize) / 2, y + (size - iconSize) / 2, iconSize, iconSize);
    } else {
      var previousAlign = ctx.textAlign;
      var previousBaseline = ctx.textBaseline;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = fallbackColor;
      ctx.font = summaryFont("700", Math.round(size * 0.4), '"Segoe UI", system-ui, sans-serif');
      ctx.fillText(fallback || "", x + size / 2, y + size / 2);
      ctx.textAlign = previousAlign;
      ctx.textBaseline = previousBaseline;
    }
  }

  function summaryDrawPanel(ctx, x, y, w, h, tintTop, border) {
    ctx.save();
    summaryRoundRect(ctx, x, y, w, h, 36);
    ctx.fillStyle = tintTop;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function summaryPalette() {
    if (document.documentElement.getAttribute("data-theme") === "dark") {
      return {
        ground: "#17131d",
        paper: "#241f2b",
        ink: "#f2eaf4",
        muted: "#c0b1c7",
        accent: "#c2a4d8",
        line: "#76627f",
        pinkBlob: "#432c3b",
        greenBlob: "#303b37",
        valorantPanel: "#432c3b",
        communicationPanel: "#342a41",
        winPillBg: "#342a41",
        winPillBorder: "#76627f",
        drawPillBg: "#2b2433",
        drawPillBorder: "#51445a",
        loss: "#e49aaa",
        lossPillBg: "#452b34",
        lossPillBorder: "#8d586b",
        valorantBadgeBg: "#4b3039",
        valorantBadgeBorder: "#a66a78",
        telegramBadgeBg: "#263b4a",
        telegramBadgeBorder: "#4b8ca8",
        discordBadgeBg: "#32324f",
        discordBadgeBorder: "#777bc2",
        heroBg: "#15101b",
        heroText: "#f2eaf4",
        heroSub: "#d9cae3",
        heroWinrate: "#c2a4d8",
        heroLine: "#3d3148",
        heroBadgeBg: "#2d2438",
        heroBadgeBorder: "#6d5a7d",
        commLine: "#4c3f59",
        commAccentLabel: "#c2a4d8",
        closingBg: "#2e362b",
        closingText: "#f2eaf4"
      };
    }
    return {
      ground: "#eee6f2",
      paper: "#fffaf7",
      ink: "#352a3a",
      muted: "#746579",
      accent: "#705384",
      line: "#aa96b3",
      pinkBlob: "#f9dfe7",
      greenBlob: "#d8e8aa",
      valorantPanel: "#f9dfe7",
      communicationPanel: "#e8dcf1",
      winPillBg: "rgba(112, 83, 132, 0.10)",
      winPillBorder: "rgba(112, 83, 132, 0.28)",
      drawPillBg: "rgba(242, 238, 231, 0.07)",
      drawPillBorder: "rgba(242, 238, 231, 0.18)",
      loss: "#984c5c",
      lossPillBg: "rgba(201, 135, 132, 0.10)",
      lossPillBorder: "rgba(201, 135, 132, 0.28)",
      valorantBadgeBg: "rgba(255, 70, 85, 0.12)",
      valorantBadgeBorder: "rgba(255, 70, 85, 0.42)",
      telegramBadgeBg: "rgba(38, 165, 228, 0.12)",
      telegramBadgeBorder: "rgba(38, 165, 228, 0.42)",
      discordBadgeBg: "rgba(88, 101, 242, 0.14)",
      discordBadgeBorder: "rgba(88, 101, 242, 0.45)",
      heroBg: "#352a3a",
      heroText: "#fffaf7",
      heroSub: "#e8dcf1",
      heroWinrate: "#c2a4d8",
      heroLine: "#5b4b62",
      heroBadgeBg: "#4a3b4f",
      heroBadgeBorder: "#8b7396",
      commLine: "#b9a3cc",
      commAccentLabel: "#705384",
      closingBg: "#edf4d9",
      closingText: "#352a3a"
    };
  }

  function summaryDrawPolaroid(ctx, img, isPhoto, cx, cy, w, h, angleDeg, radius) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleDeg * Math.PI / 180);
    ctx.shadowColor = "rgba(40, 25, 60, 0.16)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 10;
    summaryRoundRect(ctx, -w / 2, -h / 2, w, h, radius || 20);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();

    var pad = w * 0.055;
    var ix = -w / 2 + pad;
    var iy = -h / 2 + pad;
    var iw = w - pad * 2;
    var ih = h - pad * 3.6;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleDeg * Math.PI / 180);
    summaryRoundRect(ctx, ix, iy, iw, ih, 10);
    ctx.clip();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(ix, iy, iw, ih);
    if (isPhoto) {
      var fit = Math.min(iw / img.width, ih / img.height);
      var dw = img.width * fit;
      var dh = img.height * fit;
      ctx.drawImage(img, 0, 0, img.width, img.height, ix + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh);
    } else {
      var scale = Math.max(iw / img.width, ih / img.height);
      var sw = iw / scale;
      var sh = ih / scale;
      var sx = (img.width - sw) / 2;
      var sy = (img.height - sh) * 0.18;
      ctx.drawImage(img, sx, sy, sw, sh, ix, iy, iw, ih);
    }
    ctx.restore();
  }

  function summaryDrawWld(ctx, x, y, w, h, data, colors) {
    var total = (data.winsNum || 0) + (data.drawsNum || 0) + (data.lossesNum || 0);
    var ratio1 = total > 0 ? data.winsNum / total : 0;
    var ratio2 = total > 0 ? data.drawsNum / total : 0;
    var w1 = w * ratio1;
    var w2 = Math.max(w * ratio2, total > 0 && data.drawsNum > 0 ? 3 : 0);
    var w3 = Math.max(0, w - w1 - w2);

    ctx.save();
    summaryRoundRect(ctx, x, y, w, h, h / 2);
    ctx.clip();
    ctx.fillStyle = colors.barWin;
    ctx.fillRect(x, y, w1, h);
    if (w2 > 0) {
      ctx.fillStyle = colors.barDraw;
      ctx.fillRect(x + w1, y, w2, h);
    }
    ctx.fillStyle = colors.barLoss;
    ctx.fillRect(x + w1 + w2, y, w3, h);
    ctx.restore();

    var cols = [
      { n: data.wins, word: "побед", dot: colors.barWin, cx: x + w * (1 / 6) },
      { n: data.draws, word: "ничьих", dot: colors.barDraw, cx: x + w * (3 / 6) },
      { n: data.losses, word: "поражений", dot: colors.barLoss, cx: x + w * (5 / 6) }
    ];
    cols.forEach(function (item) {
      ctx.font = summaryFont("700", 25, '"Onest", sans-serif');
      var nw = ctx.measureText(item.n).width;
      ctx.font = summaryFont("400", 24, '"Onest", sans-serif');
      var ww = ctx.measureText(" " + item.word).width;
      var groupW = nw + ww + 22;
      var startX = item.cx - groupW / 2;

      ctx.fillStyle = item.dot;
      ctx.beginPath();
      ctx.arc(startX + 7, y + h + 44, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.font = summaryFont("700", 25, '"Onest", sans-serif');
      ctx.fillStyle = colors.legendNum;
      ctx.fillText(item.n, startX + 22, y + h + 53);
      ctx.font = summaryFont("400", 24, '"Onest", sans-serif');
      ctx.fillStyle = colors.legendWord;
      ctx.fillText(" " + item.word, startX + 22 + nw, y + h + 53);
    });
  }

  function drawSummaryCard(images) {
    var canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    var ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    var data = summaryData();
    var colors = summaryPalette();
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    var serif = '"Unbounded", sans-serif';
    var sans = '"Onest", sans-serif';

    ctx.fillStyle = colors.ground;
    ctx.fillRect(0, 0, 1080, 1920);
    summaryRoundRect(ctx, 40, 40, 1000, 1840, 48);
    ctx.fillStyle = colors.paper;
    ctx.fill();

    // Header
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = colors.ink;
    ctx.font = summaryFont("500", 50, serif);
    ctx.fillText("Наши итоги", 112, 158);
    ctx.fillStyle = dark ? colors.accent : "#705384";
    ctx.font = summaryFont("700", 150, serif);
    ctx.fillText("2026", 112, 324);

    if (images.duo && images.duo.width) {
      summaryDrawPolaroid(ctx, images.duo, !!images.duoIsPhoto, 834, 214, 212, 288, 4, 20);
    }

    // Hero Valorant block
    summaryRoundRect(ctx, 96, 404, 888, 564, 36);
    ctx.fillStyle = colors.heroBg;
    ctx.fill();
    if (dark) {
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    summaryDrawBadge(ctx, images.valorant, 140, 448, 58,
      colors.heroBadgeBg, colors.heroBadgeBorder, "V", colors.heroText);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = colors.heroText;
    ctx.font = summaryFont("500", 30, sans);
    ctx.fillText("Valorant", 214, 486);

    ctx.font = summaryFont("700", 152, serif);
    ctx.fillStyle = colors.heroText;
    ctx.fillText(data.totalMatches, 140, 676);
    var matchesWidth = ctx.measureText(data.totalMatches).width;
    var winrateX = 140 + matchesWidth + 56;

    ctx.font = summaryFont("400", 28, sans);
    ctx.fillStyle = colors.heroSub;
    ctx.fillText("матчей вместе", 140, 742);

    ctx.fillStyle = colors.heroWinrate;
    ctx.font = summaryFont("600", 92, serif);
    var winrateText = data.winrate + "%";
    ctx.fillText(winrateText, winrateX, 676);
    var winrateWidth = ctx.measureText(winrateText).width;
    ctx.fillStyle = colors.heroText;
    ctx.font = summaryFont("400", 28, sans);
    ctx.fillText("побед", winrateX + winrateWidth + 16, 676);
    ctx.fillStyle = colors.heroSub;
    ctx.font = summaryFont("400", 24, sans);
    ctx.fillText("общий винрейт", winrateX, 742);

    summaryDrawWld(ctx, 140, 778, 804, 24, data, {
      barWin: dark ? "#c2a4d8" : "#c2a4d8",
      barDraw: "#f1d788",
      barLoss: "#efadc2",
      legendNum: colors.heroText,
      legendWord: colors.heroSub
    });

    ctx.strokeStyle = colors.heroLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(140, 876);
    ctx.lineTo(940, 876);
    ctx.stroke();

    ctx.font = summaryFont("400", 25, sans);
    ctx.fillStyle = colors.heroSub;
    var agentsLabel = "Любимые персонажи: ";
    var agentsLabelWidth = ctx.measureText(agentsLabel).width;
    ctx.fillText(agentsLabel, 140, 926);
    ctx.font = summaryFont("700", 25, sans);
    ctx.fillStyle = colors.heroText;
    ctx.fillText(data.favoriteAgents, 140 + agentsLabelWidth, 926);

    // Communication block
    summaryRoundRect(ctx, 96, 1016, 888, 544, 36);
    ctx.fillStyle = colors.communicationPanel;
    ctx.fill();

    summaryDrawBadge(ctx, images.telegram, 140, 1058, 52,
      colors.telegramBadgeBg, colors.telegramBadgeBorder, "T", colors.ink);
    summaryDrawBadge(ctx, images.discord, 204, 1058, 52,
      colors.discordBadgeBg, colors.discordBadgeBorder, "D", colors.ink);
    summaryDrawBadge(ctx, images.tiktok, 268, 1058, 52,
      "#231b2d", "#4b3f59", "T", "#ffffff");

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = colors.ink;
    ctx.font = summaryFont("600", 104, serif);
    ctx.fillText(data.totalMessages, 140, 1254);
    var messagesWidth = ctx.measureText(data.totalMessages).width;
    ctx.font = summaryFont("400", 28, sans);
    ctx.fillText("сообщения", 140 + messagesWidth + 36, 1218);
    ctx.fillText("в Telegram", 140 + messagesWidth + 36, 1258);

    ctx.strokeStyle = colors.commLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(140, 1298);
    ctx.lineTo(940, 1298);
    ctx.stroke();

    ctx.fillStyle = colors.ink;
    ctx.font = summaryFont("600", 52, serif);
    ctx.fillText(data.voiceMinutes, 140, 1408);
    ctx.fillStyle = colors.commAccentLabel;
    ctx.font = summaryFont("400", 22, sans);
    ctx.fillText("минут в голосе", 140, 1448);
    ctx.fillStyle = colors.ink;
    ctx.font = summaryFont("700", 22, sans);
    ctx.fillText("≈ " + data.voiceDays + " суток", 140, 1490);

    ctx.strokeStyle = colors.commLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(404, 1332);
    ctx.lineTo(404, 1504);
    ctx.moveTo(674, 1332);
    ctx.lineTo(674, 1504);
    ctx.stroke();

    ctx.fillStyle = colors.ink;
    ctx.font = summaryFont("600", 52, serif);
    ctx.fillText(data.serverDays, 428, 1408);
    ctx.fillStyle = colors.commAccentLabel;
    ctx.font = summaryFont("400", 22, sans);
    ctx.fillText("дней на", 428, 1448);
    ctx.fillText("любимом сервере", 428, 1490);

    if (images.flame && images.flame.width) {
      ctx.drawImage(images.flame, 700, 1364, 44, 44);
    }
    ctx.fillStyle = colors.ink;
    ctx.font = summaryFont("600", 52, serif);
    ctx.fillText(data.tiktokDays, 756, 1408);
    ctx.fillStyle = colors.commAccentLabel;
    ctx.font = summaryFont("400", 22, sans);
    ctx.fillText("дня подряд", 700, 1448);
    ctx.fillText("в TikTok", 700, 1490);

    // Closing lime strip
    summaryRoundRect(ctx, 96, 1612, 888, 156, 30);
    ctx.fillStyle = colors.closingBg;
    ctx.fill();
    summarySparkle(ctx, 148, 1690, 14, colors.commAccentLabel);
    summarySparkle(ctx, 932, 1690, 14, colors.commAccentLabel);

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = colors.closingText;
    ctx.font = summaryFont("600", 32, serif);
    ctx.fillText(data.moodFirst, 540, 1678);
    ctx.fillText(data.moodSecond, 540, 1728);

    return canvas;
  }

  function pickSummaryMeetingPhoto(data) {
    var photos = data && Array.isArray(data.photos) ? data.photos : [];
    var best = null;
    photos.forEach(function (p) {
      if (!p || !p.url) return;
      var epoch = Number(p.created_epoch);
      if (!isFinite(epoch) || epoch <= 0) return;
      var id = Number(p.id) || 0;
      if (!best || epoch < best.epoch || (epoch === best.epoch && id < best.id)) {
        best = { epoch: epoch, id: id, url: String(p.url) };
      }
    });
    if (best) return best;
    for (var i = photos.length - 1; i >= 0; i--) {
      if (photos[i] && photos[i].url) return { url: String(photos[i].url) };
    }
    return null;
  }

  function resolveSummaryMeetingPhotoUrl() {
    if (typeof window.fetch !== "function") return Promise.resolve("assets/agents-duo.jpg");
    return window.fetch("/api/photos", { cache: "no-store" }).then(function (response) {
      if (!response.ok) throw new Error("photos_list");
      return response.json();
    }).then(function (data) {
      var best = pickSummaryMeetingPhoto(data);
      return best ? best.url : "assets/agents-duo.jpg";
    }).catch(function () {
      return "assets/agents-duo.jpg";
    });
  }

  function buildSummaryCardResult(images, duoImg, duoIsPhoto, key, theme) {
    var canvas = drawSummaryCard({
      valorant: images[0],
      telegram: images[1],
      discord: images[2],
      tiktok: images[4],
      flame: images[5],
      duo: duoImg,
      duoIsPhoto: duoIsPhoto
    });
    return summaryCanvasToBlob(canvas).then(function (blob) {
      var url = "";
      try { url = URL.createObjectURL(blob); } catch (error) {}
      var card = { blob: blob, url: url, theme: theme, key: key };
      summaryCardCache = card;
      if (summaryCardPromiseKey === key) summaryCardPromise = null;
      return card;
    });
  }

  function ensureSummaryCard() {
    var theme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    return resolveSummaryMeetingPhotoUrl().then(function (photoUrl) {
      var key = theme + "|" + photoUrl;
      if (summaryCardCache && summaryCardCache.key === key) return summaryCardCache;
      if (summaryCardPromise && summaryCardPromiseKey === key) return summaryCardPromise;
      summaryCardPromiseKey = key;
      summaryCardPromise = Promise.all([
        loadSummaryImage("assets/icons/valorant.svg"),
        loadSummaryImage("assets/icons/telegram.svg"),
        loadSummaryImage("assets/icons/discord.svg"),
        loadSummaryImage(photoUrl),
        loadSummaryImage("assets/icons/tiktok.svg"),
        loadSummaryImage("assets/icons/flame.svg")
      ]).then(function (images) {
        var isMeetingPhoto = photoUrl !== "assets/agents-duo.jpg";
        if (isMeetingPhoto && (!images[3] || !images[3].width)) {
          return loadSummaryImage("assets/agents-duo.jpg").then(function (fallback) {
            return buildSummaryCardResult(images, fallback, false, key, theme);
          });
        }
        return buildSummaryCardResult(images, images[3], isMeetingPhoto, key, theme);
      }).catch(function (error) {
        if (summaryCardPromiseKey === key) summaryCardPromise = null;
        throw error;
      });
      return summaryCardPromise;
    });
  }

  function setSummaryBusy(busy) {
    document.querySelectorAll("[data-summary-download]").forEach(function (button) {
      button.disabled = !!busy;
    });
  }

  function showSummaryError(show) {
    document.querySelectorAll("[data-summary-error]").forEach(function (node) {
      if (show) node.removeAttribute("hidden");
      else node.setAttribute("hidden", "");
    });
  }

  function loadSummaryPreview() {
    var preview = document.querySelector("[data-summary-preview]");
    if (!preview) return;
    showSummaryError(false);
    preview.hidden = true;
    preview.removeAttribute("src");
    setSummaryBusy(true);
    ensureSummaryCard().then(function (card) {
      if (resultsSummaryOpen) {
        preview.src = card.url;
        preview.hidden = false;
      }
      setSummaryBusy(false);
    }).catch(function () {
      if (resultsSummaryOpen) showSummaryError(true);
      setSummaryBusy(false);
    });
  }

  function triggerSummaryDownload(card) {
    var link = document.createElement("a");
    if ("download" in link) {
      try {
        link.href = card.url;
        link.download = SUMMARY_FILENAME;
        link.rel = "noopener";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return true;
      } catch (error) {}
    }
    try {
      var opened = window.open(card.url, "_blank");
      if (opened) {
        try { opened.opener = null; } catch (error) {}
        return true;
      }
    } catch (error) {}
    return false;
  }

  function downloadSummary() {
    showSummaryError(false);
    setSummaryBusy(true);
    ensureSummaryCard().then(function (card) {
      var ok = triggerSummaryDownload(card);
      if (!ok) showSummaryError(true);
      setSummaryBusy(false);
    }).catch(function () {
      showSummaryError(true);
      setSummaryBusy(false);
    });
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function goResultsSlide(index) {
    var track = document.querySelector("[data-results-track]");
    if (!track || !resultsSlides.length) return;
    var clamped = Math.max(0, Math.min(resultsSlides.length - 1, index));
    resultsIndex = clamped;
    track.scrollTo({
      left: clamped * track.clientWidth,
      behavior: prefersReducedMotion() ? "auto" : "smooth"
    });
    updateResultsUi();
  }

  function syncResultsIndexFromScroll() {
    var track = document.querySelector("[data-results-track]");
    if (!track || !resultsSlides.length) return;
    var width = track.clientWidth || 1;
    var index = Math.max(0, Math.min(resultsSlides.length - 1, Math.round(track.scrollLeft / width)));
    if (index !== resultsIndex) {
      resultsIndex = index;
      updateResultsUi();
    }
  }

  function focusResultsHeading(selector) {
    var heading = document.querySelector(selector);
    if (!heading) return;
    heading.setAttribute("tabindex", "-1");
    try {
      heading.focus({ preventScroll: true });
    } catch (error) {
      heading.focus();
    }
  }

  function loadResultsSeenChapters() {
    resultsSeenChapters = {};
    var raw = localGet(RESULTS_SEEN_KEY);
    if (!raw) return;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") resultsSeenChapters = parsed;
    } catch (error) {}
  }

  function resultsSummaryUnlocked() {
    return !!(resultsSeenChapters.valorant && resultsSeenChapters.communication);
  }

  function updateChapterSummaryButtons() {
    var unlocked = resultsSummaryUnlocked();
    var show = unlocked && resultsOpen && !resultsSummaryOpen && !!resultsChapter && resultsSlides.length > 0 &&
      resultsIndex === resultsSlides.length - 1;
    document.querySelectorAll("[data-results-summary-cta]").forEach(function (node) {
      if (show) {
        node.removeAttribute("hidden");
      } else {
        node.setAttribute("hidden", "");
      }
    });
  }

  function updateResultsPickerPlan() {
    var unlocked = resultsSummaryUnlocked();
    document.querySelectorAll("[data-results-picker-plan], [data-results-picker-summary]").forEach(function (node) {
      if (unlocked) {
        node.removeAttribute("hidden");
      } else {
        node.setAttribute("hidden", "");
      }
    });
    updateChapterSummaryButtons();
  }

  function markResultsChapterSeen(chapterKey) {
    if (!chapterKey || resultsSeenChapters[chapterKey]) return;
    resultsSeenChapters[chapterKey] = true;
    localSet(RESULTS_SEEN_KEY, JSON.stringify(resultsSeenChapters));
    updateResultsPickerPlan();
  }

  function showResultsPicker() {
    if (!arrived) return;
    if (!buildResultsSlides()) return;
    pauseActiveHighlight();
    resultsOpen = true;
    resultsChapter = null;
    resultsSummaryOpen = false;
    resultsThanksOpen = false;
    resultsChanceOpen = false;
    planReturnToResults = false;
    updateResultsPickerPlan();
    document.body.classList.remove("is-plan");
    document.body.classList.add("has-results");
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results], [data-results-summary], [data-results-thanks], [data-results-chance]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results-picker]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", "Итоги года. Выбери главу.");
    focusResultsHeading("[data-results-picker] .yr-picker__title");
  }

  function showResultsChapter(chapterKey) {
    if (!arrived) return;
    pauseActiveHighlight();
    if (!renderResultsChapter(chapterKey)) return;
    resultsOpen = true;
    resultsSummaryOpen = false;
    resultsThanksOpen = false;
    resultsChanceOpen = false;
    planReturnToResults = false;
    document.body.classList.remove("is-plan");
    document.body.classList.add("has-results");
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results-picker], [data-results-summary], [data-results-thanks], [data-results-chance]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    markResultsChapterSeen(chapterKey);
    updateChapterSummaryButtons();
    setText("[data-sr-status]", chapterKey === "valorant" ? "Итоги года: Valorant." : "Итоги года: Общение.");
    focusResultsHeading("[data-results] .yr-slide .yr-title");
    syncResultsStickerMedia();
    return true;
  }

  function showResultsThanks() {
    if (!arrived) return false;
    if (!resultsSummaryUnlocked()) return false;
    pauseActiveHighlight();
    resultsOpen = true;
    resultsChapter = null;
    resultsSummaryOpen = false;
    resultsThanksOpen = true;
    resultsChanceOpen = false;
    planReturnToResults = false;
    document.body.classList.remove("is-plan");
    document.body.classList.add("has-results");
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results], [data-results-picker], [data-results-summary], [data-results-chance]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results-thanks]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", "Спасибо за этот год.");
    focusResultsHeading("#thanks-title");
    return true;
  }

  function showResultsChance() {
    if (!arrived) return false;
    pauseActiveHighlight();
    resultsOpen = true;
    resultsChapter = null;
    resultsSummaryOpen = false;
    resultsThanksOpen = false;
    resultsChanceOpen = true;
    planReturnToResults = false;
    document.body.classList.remove("is-plan");
    document.body.classList.add("has-results");
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results], [data-results-picker], [data-results-summary], [data-results-thanks]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results-chance]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", "Вероятность начала нашего общения.");
    focusResultsHeading("#chance-title");
    return true;
  }

  function showResultsSummary() {
    if (!arrived) return false;
    if (!resultsSummaryUnlocked()) return false;
    pauseActiveHighlight();
    resultsOpen = true;
    resultsChapter = null;
    resultsSummaryOpen = true;
    resultsThanksOpen = false;
    resultsChanceOpen = false;
    planReturnToResults = false;
    document.body.classList.remove("is-plan");
    document.body.classList.add("has-results");
    document.querySelectorAll("[data-countdown]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-plan]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results], [data-results-picker], [data-results-thanks], [data-results-chance]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results-summary]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    updateChapterSummaryButtons();
    setText("[data-sr-status]", "Сводка года.");
    focusResultsHeading("[data-results-summary] .yr-summary__title");
    loadSummaryPreview();
    return true;
  }

  function hideResults(restoreFinal) {
    pauseActiveHighlight();
    resultsOpen = false;
    resultsChapter = null;
    resultsSummaryOpen = false;
    resultsThanksOpen = false;
    resultsChanceOpen = false;
    planReturnToResults = false;
    document.body.classList.remove("has-results");
    document.querySelectorAll("[data-results], [data-results-summary], [data-results-thanks], [data-results-chance]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    document.querySelectorAll("[data-results-picker]").forEach(function (node) {
      node.setAttribute("hidden", "");
    });
    updateChapterSummaryButtons();
    if (restoreFinal === false) return;
    document.querySelectorAll("[data-arrived]").forEach(function (node) {
      node.removeAttribute("hidden");
    });
    setText("[data-sr-status]", config.arrivedText || "Встретились.");
    focusResultsHeading("[data-arrived] .final__title");
  }

  function closePlanFromBack() {
    if (planReturnToResults) {
      planReturnToResults = false;
      document.body.classList.remove("is-plan");
      document.querySelectorAll("[data-plan]").forEach(function (node) {
        node.setAttribute("hidden", "");
      });
      showResultsPicker();
    } else {
      hidePlan();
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

  function workshopCaptionText() {
    var epoch = meetingEpoch !== null && isFinite(meetingEpoch)
      ? meetingEpoch
      : (firstShotEpoch !== null && isFinite(firstShotEpoch) ? firstShotEpoch : null);
    if (epoch === null) {
      var now = realNowDate();
      epoch = now.getTime() >= target.getTime() ? now.getTime() / 1000 : target.getTime() / 1000;
    }
    return "Встретились в " + formatMeetingTime(epoch);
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

  function loadCalendarAnswers() {
    calendarAnswers = {};
    try {
      var raw = localGet(CALENDAR_ANSWERS_KEY);
      if (raw) calendarAnswers = JSON.parse(raw) || {};
    } catch (e) {
      calendarAnswers = {};
    }
  }

  function saveCalendarAnswers() {
    localSet(CALENDAR_ANSWERS_KEY, JSON.stringify(calendarAnswers));
  }

  function calendarItemByDate(date) {
    for (var i = 0; i < calendarItems.length; i++) {
      if (calendarItems[i].date === date) return calendarItems[i];
    }
    return null;
  }

  function calendarIsQuiz(item) {
    return !!(item && Array.isArray(item.options) && item.options.length > 0);
  }

  function calendarAnswerFor(item) {
    if (!calendarIsQuiz(item)) return null;
    var raw = calendarAnswers[item.date];
    if (raw === null || raw === undefined) return null;
    var choice = typeof raw === "string" ? raw : raw.choice;
    if (typeof choice !== "string" || item.options.indexOf(choice) < 0) return null;
    if (raw && typeof raw === "object" && raw.question && raw.question !== item.text) return null;
    return choice;
  }

  function pruneCalendarAnswers() {
    var changed = false;
    calendarItems.forEach(function (item) {
      if (calendarAnswers[item.date] !== undefined && !calendarAnswerFor(item)) {
        delete calendarAnswers[item.date];
        changed = true;
      }
    });
    if (changed) saveCalendarAnswers();
  }

  function allCalendarOpened() {
    return calendarItems.length > 0 && calendarItems.every(function (item) {
      return !!calendarOpened[item.date];
    });
  }

  function updateCalendarProgressUi() {
    var allOpened = allCalendarOpened();
    document.querySelectorAll('[data-calendar-card][data-date="2027-01-01"]').forEach(function (card) {
      card.classList.toggle("is-finale", allOpened);
    });
  }

  function spawnCalendarSparks(card) {
    if (!card) return;
    var layer = document.createElement("span");
    layer.className = "calendar-sparks";
    layer.setAttribute("aria-hidden", "true");
    var offsets = [
      [-34, -24], [32, -28], [-42, 8], [44, 12], [-18, -36], [22, 30], [0, -32]
    ];
    offsets.forEach(function (point, index) {
      var spark = document.createElement("i");
      spark.style.setProperty("--dx", point[0] + "px");
      spark.style.setProperty("--dy", point[1] + "px");
      spark.style.animationDelay = (index * 25) + "ms";
      layer.appendChild(spark);
    });
    card.appendChild(layer);
    window.setTimeout(function () {
      if (layer.parentNode) layer.parentNode.removeChild(layer);
    }, 800);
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
    updateCalendarProgressUi();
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
      var quiz = calendarIsQuiz(item);
      var answer = calendarAnswerFor(item);
      var number = String(index + 1).padStart(2, "0");
      var label = calendarDateLabel(item);
      var isFinalCard = item.date === "2027-01-01";
      var classes = "calendar-card" + (unlocked ? "" : " is-locked") + (opened ? " is-open" : "") +
        (isFinalCard && allCalendarOpened() ? " is-finale" : "");
      var aria = label + (unlocked ? "" : " — пока закрыто");
      html += '<div class="' + classes + '" data-calendar-card data-date="' + escapeHtml(item.date) + '" data-unlock="' + unlockMs + '">';
      html += '<div class="calendar-card__inner">';
      html += '<button class="calendar-card__front" type="button" data-calendar-flip aria-label="' + escapeHtml(aria) + '" aria-expanded="' + (opened ? "true" : "false") + '"' + (unlocked ? "" : ' aria-disabled="true"') + '>';
      html += '<span class="calendar-card__num">' + number + '</span>';
      html += '<span class="calendar-card__date">' + escapeHtml(label) + '</span>';
      html += '<span class="calendar-card__lock" aria-hidden="true">' + (unlocked ? "✦" : "🔒") + '</span>';
      html += '</button>';
      html += '<div class="calendar-card__back"' + (opened ? '' : ' aria-hidden="true"') + '>';
      html += '<span class="calendar-card__back-date">' + escapeHtml(label) + '</span>';
      html += '<span class="calendar-card__text">' + escapeHtml(item.text || "") + '</span>';
      if (quiz) {
        html += '<div class="calendar-options" role="group" aria-label="Варианты ответа">';
        item.options.forEach(function (option) {
          var optionClass = "calendar-option";
          if (answer) {
            if (option === item.correct) optionClass += " is-correct";
            else if (option === answer) optionClass += " is-wrong";
          }
          var optionTab = opened && !answer ? "0" : "-1";
          html += '<button class="' + optionClass + '" type="button" data-calendar-option="' +
            escapeHtml(option) + '" tabindex="' + optionTab + '"' + (answer ? " disabled" : "") + '>' +
            escapeHtml(option) + '</button>';
        });
        html += '</div>';
      }
      html += '</div>';
      html += '</div>';
      html += '</div>';
    });
    grid.innerHTML = html;
  }

  function openCalendar() {
    if (!calendarItems.length) return;
    var overlay = document.querySelector("[data-calendar-overlay]");
    if (!overlay) return;
    resetCalendarTilt();
    renderCalendar();
    var hint = overlay.querySelector("[data-calendar-hint]");
    if (hint) hint.textContent = "";
    openOverlay(overlay);
  }

  function updateCalendarCardFlipState(card, isOpen) {
    var front = card.querySelector("[data-calendar-flip]");
    if (front) front.setAttribute("aria-expanded", isOpen ? "true" : "false");
    var back = card.querySelector(".calendar-card__back");
    if (back) {
      if (isOpen) back.removeAttribute("aria-hidden");
      else back.setAttribute("aria-hidden", "true");
    }
    card.querySelectorAll("[data-calendar-option]").forEach(function (button) {
      if (button.disabled) button.setAttribute("tabindex", "-1");
      else button.setAttribute("tabindex", isOpen ? "0" : "-1");
    });
  }

  function onCalendarOptionClick(card, button) {
    if (card.classList.contains("is-locked")) return;
    var date = card.getAttribute("data-date");
    if (!date) return;
    var item = calendarItemByDate(date);
    if (!calendarIsQuiz(item) || calendarAnswerFor(item)) return;
    var choice = button.getAttribute("data-calendar-option");
    if (!choice) return;
    calendarAnswers[date] = { choice: choice, question: item.text || "" };
    saveCalendarAnswers();
    card.querySelectorAll("[data-calendar-option]").forEach(function (node) {
      node.disabled = true;
      node.setAttribute("tabindex", "-1");
      node.classList.remove("is-correct", "is-wrong");
      var value = node.getAttribute("data-calendar-option");
      if (value === item.correct) node.classList.add("is-correct");
      else if (value === choice) node.classList.add("is-wrong");
    });
  }

  function onCalendarGridClick(event) {
    var card = event.target.closest ? event.target.closest("[data-calendar-card]") : null;
    if (!card) return;
    var option = event.target.closest ? event.target.closest("[data-calendar-option]") : null;
    if (option) {
      onCalendarOptionClick(card, option);
      return;
    }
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
    if (calendarOpened[date] || card.classList.contains("is-open")) {
      if (hint) hint.textContent = "";
      return;
    }
    card.classList.add("is-open");
    updateCalendarCardFlipState(card, true);
    calendarOpened[date] = true;
    saveCalendarOpened();
    spawnCalendarSparks(card);
    updateCalendarProgressUi();
    renderCalendarBanner();
    if (hint) hint.textContent = "";
  }

  function resetCalendarTilt() {
    if (!calendarTiltCard) return;
    calendarTiltCard.style.removeProperty("--tilt-x");
    calendarTiltCard.style.removeProperty("--tilt-y");
    calendarTiltCard = null;
  }

  function onCalendarGridPointerMove(event) {
    if (event.pointerType === "touch") return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var card = event.target.closest ? event.target.closest("[data-calendar-card]") : null;
    if (!card || card.classList.contains("is-locked")) {
      resetCalendarTilt();
      return;
    }
    if (calendarTiltCard && calendarTiltCard !== card) resetCalendarTilt();
    var rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var px = (event.clientX - rect.left) / rect.width - 0.5;
    var py = (event.clientY - rect.top) / rect.height - 0.5;
    card.style.setProperty("--tilt-x", (-py * 5).toFixed(2) + "deg");
    card.style.setProperty("--tilt-y", (px * 5).toFixed(2) + "deg");
    calendarTiltCard = card;
  }

  // ----- Routes ----------------------------------------------------------

  function normalizeRoute(value) {
    var raw = String(value || "").replace(/^#\/?/, "").toLowerCase();
    if (
      raw === "final" ||
      raw === "plan" ||
      raw === "results" ||
      raw === "results/chance" ||
      raw === "results/valorant" ||
      raw === "results/communication" ||
      raw === "results/summary" ||
      raw === "results/thanks" ||
      raw === "photo" ||
      raw === "gallery" ||
      raw === "calendar"
    ) {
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
    if (document.body.classList.contains("is-plan")) return "plan";
    if (arrived) {
      if (resultsChanceOpen) return "results/chance";
      if (resultsThanksOpen) return "results/thanks";
      if (resultsSummaryOpen) return "results/summary";
      if (resultsOpen) return resultsChapter ? "results/" + resultsChapter : "results";
      return "final";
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
    if (route === "results/thanks") {
      if (!arrived) return "";
      return resultsSummaryUnlocked() ? "results/thanks" : "results";
    }
    if (route === "results/summary") {
      if (!arrived) return "";
      return resultsSummaryUnlocked() ? "results/summary" : "results";
    }
    if (route === "plan") return "plan";
    if (route === "results" || route === "photo" || route === "gallery" ||
        route === "results/chance" || route === "results/valorant" || route === "results/communication") {
      return arrived ? route : "";
    }
    if (route === "final") {
      return arrived ? "final" : "";
    }
    return arrived ? "final" : "";
  }

  function applyTargetRoute(target) {
    if (target === "calendar") {
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (resultsOpen) hideResults(false);
      var calendarOverlay = document.querySelector("[data-calendar-overlay]");
      if (calendarOverlay && calendarOverlay.hidden) openCalendar();
      return;
    }
    if (target === "plan") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (resultsOpen) hideResults(false);
      if (!document.body.classList.contains("is-plan")) showPlan();
      return;
    }
    if (!arrived) {
      getVisibleOverlays().forEach(function (el) {
        hideOverlay(el);
      });
      return;
    }
    if (target === "results") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (!resultsOpen || resultsChapter !== null || resultsSummaryOpen || resultsChanceOpen) {
        showResultsPicker();
      }
      return;
    }
    if (target === "results/chance") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (!resultsChanceOpen) showResultsChance();
      return;
    }
    if (target === "results/thanks") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (!resultsThanksOpen) showResultsThanks();
      return;
    }
    if (target === "results/summary") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (!resultsSummaryOpen) showResultsSummary();
      return;
    }
    if (target === "results/valorant" || target === "results/communication") {
      if (activeOverlay) hideOverlay(activeOverlay);
      if (document.body.classList.contains("is-plan")) hidePlan();
      var chapterKey = target.split("/")[1];
      if (!resultsOpen || resultsSummaryOpen || resultsChapter !== chapterKey) {
        showResultsChapter(chapterKey);
      }
      return;
    }
    if (target === "photo") {
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (resultsOpen) hideResults(false);
      if (activeOverlay && activeOverlay.matches("[data-photo-overlay]")) return;
      openPhotoBooth();
      return;
    }
    if (target === "gallery") {
      if (document.body.classList.contains("is-plan")) hidePlan();
      if (resultsOpen) hideResults(false);
      if (activeOverlay && activeOverlay.matches("[data-gallery-overlay]")) return;
      openGallery();
      return;
    }
    if (activeOverlay) hideOverlay(activeOverlay);
    if (document.body.classList.contains("is-plan")) hidePlan();
    if (resultsOpen) hideResults();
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
    photoSaving = true;
    var save = document.querySelector("[data-photo-save]");
    if (save) {
      save.disabled = true;
      save.textContent = "Сохраняю…";
    }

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
        headers: { "Content-Type": "application/json" },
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
          var timeText = meetingEpoch !== null && isFinite(meetingEpoch) ? formatMeetingTime(meetingEpoch) + " МСК" : "—";
          setPhotoHint("Сохранено в галерею. Время встречи — " + timeText + ".");
          return;
        }
        if (save) {
          save.disabled = false;
          save.textContent = "Сохранить";
        }
        if (result.response.status === 413) setPhotoHint("Фото слишком большое. Пересними кадр.");
        else setPhotoHint("Не удалось сохранить. Попробуй ещё раз.");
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

  function refreshFirstShotFromServer() {
    window.fetch("/api/photos", { cache: "no-store" }).then(function (response) {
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
    refreshFirstShotFromServer();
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

  function showGalleryError(message) {
    revokeGalleryUrls();
    var grid = document.querySelector("[data-gallery-grid]");
    var empty = document.querySelector("[data-gallery-empty]");
    var firstLine = document.querySelector("[data-gallery-first]");
    if (grid) grid.innerHTML = "";
    if (empty) {
      empty.textContent = message;
      empty.hidden = false;
    }
    if (firstLine) firstLine.hidden = true;
  }

  function openGallery() {
    var overlay = document.querySelector("[data-gallery-overlay]");
    if (!overlay) return;
    openOverlay(overlay);
    loadGallery();
  }

  function deletePhoto(id, card) {
    if (!window.confirm("Удалить это фото из галереи?")) return;
    window.fetch("/api/photos/" + id, {
      method: "DELETE",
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

  function loadGallery() {
    var grid = document.querySelector("[data-gallery-grid]");
    var empty = document.querySelector("[data-gallery-empty]");
    var firstLine = document.querySelector("[data-gallery-first]");
    if (empty) empty.hidden = true;
    if (grid) grid.innerHTML = "<p class=\"gallery-loading\">Загружаю…</p>";

    window.fetch("/api/photos", { cache: "no-store" }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { response: response, data: data };
      });
    }).then(function (result) {
      if (!result.response.ok) {
        showGalleryError("Не удалось открыть галерею.");
        return;
      }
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
          deletePhoto(photo.id, card);
        });
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "gallery-card__edit";
        edit.textContent = "Оформить";
        edit.setAttribute("data-pe-open", String(photo.url || ""));
        edit.addEventListener("click", function () {
          document.dispatchEvent(new CustomEvent("vstrecha:polaroid-open", {
            detail: {
              src: photo.url,
              caption: caption.textContent,
              note: formatPhotoDate()
            }
          }));
        });
        meta.appendChild(caption);
        meta.appendChild(del);
        card.appendChild(media);
        media.appendChild(edit);
        card.appendChild(meta);
        if (grid) grid.appendChild(card);
        window.fetch(photo.url, { cache: "no-store" }).then(function (response) {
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
      showGalleryError("Нет связи с сервером. Попробуй ещё раз.");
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
    if (!tools) {
      var host = document.querySelector("main.page .panel");
      if (!host) return;
      tools = document.createElement("div");
      tools.className = "stage-tools";
      tools.setAttribute("data-stage-tools", "");
      tools.innerHTML =
        '<span class="stage-tools__label">Stage-тест</span>' +
        '<button class="stage-tools__btn" type="button" data-stage-reset>Сбросить таймер</button>' +
        '<button class="stage-tools__btn" type="button" data-stage-restore>Вернуть таймер</button>' +
        '<span class="stage-tools__status" data-stage-status></span>';
      host.appendChild(tools);
    }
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
    window.addEventListener("vstrecha:themechange", function () {
      if (resultsSummaryOpen) loadSummaryPreview();
    });
    setStaticText();
    loadResultsSeenChapters();

    calendarItems = getCalendarItems();
    loadCalendarOpened();
    loadCalendarAnswers();
    pruneCalendarAnswers();
    renderCalendarBanner();
    if (!calendarItems.length) {
      document.querySelectorAll("[data-calendar-open], [data-today-open]").forEach(function (node) {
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
    var resultsOpenBtn = document.querySelector("[data-results-open]");
    if (resultsOpenBtn) {
      resultsOpenBtn.addEventListener("click", function () {
        if (showResultsChance()) setRoute("results/chance");
      });
    }
    document.querySelectorAll("[data-results-chapter]").forEach(function (node) {
      node.addEventListener("click", function () {
        var chapterKey = node.getAttribute("data-results-chapter");
        if (showResultsChapter(chapterKey)) {
          setRoute("results/" + chapterKey);
        }
      });
    });
    document.querySelectorAll("[data-results-picker-close]").forEach(function (node) {
      node.addEventListener("click", function () {
        hideResults();
        setRoute("final", true);
      });
    });
    document.querySelectorAll("[data-results-picker-plan]").forEach(function (node) {
      node.addEventListener("click", function () {
        showPlan(true);
        setRoute("plan");
      });
    });
    document.querySelectorAll("[data-results-picker-summary], [data-results-summary-open]").forEach(function (node) {
      node.addEventListener("click", function () {
        if (showResultsThanks()) setRoute("results/thanks");
      });
    });
    var thanksBack = document.querySelector("[data-thanks-back]");
    if (thanksBack) {
      thanksBack.addEventListener("click", function () {
        showResultsPicker();
        setRoute("results", true);
      });
    }
    var thanksOpenSummary = document.querySelector("[data-thanks-open-summary]");
    if (thanksOpenSummary) {
      thanksOpenSummary.addEventListener("click", function () {
        if (showResultsSummary()) setRoute("results/summary");
      });
    }
    document.querySelectorAll("[data-chance-back]").forEach(function (node) {
      node.addEventListener("click", function () {
        hideResults();
        setRoute("final", true);
      });
    });
    document.querySelectorAll("[data-chance-open-results]").forEach(function (node) {
      node.addEventListener("click", function () {
        showResultsPicker();
        setRoute("results");
      });
    });
    var summaryBack = document.querySelector("[data-summary-back]");
    if (summaryBack) {
      summaryBack.addEventListener("click", function () {
        showResultsPicker();
        setRoute("results", true);
      });
    }
    var summaryDownload = document.querySelector("[data-summary-download]");
    if (summaryDownload) summaryDownload.addEventListener("click", downloadSummary);
    var resultsCloseBtn = document.querySelector("[data-results-close]");
    if (resultsCloseBtn) {
      resultsCloseBtn.addEventListener("click", function () {
        showResultsPicker();
        setRoute("results", true);
      });
    }
    var resultsPrev = document.querySelector("[data-results-prev]");
    if (resultsPrev) {
      resultsPrev.addEventListener("click", function () {
        goResultsSlide(resultsIndex - 1);
      });
    }
    var resultsNext = document.querySelector("[data-results-next]");
    if (resultsNext) {
      resultsNext.addEventListener("click", function () {
        goResultsSlide(resultsIndex + 1);
      });
    }
    var resultsTrack = document.querySelector("[data-results-track]");
    if (resultsTrack) {
      resultsTrack.addEventListener("scroll", function () {
        if (resultsScrollRaf) return;
        resultsScrollRaf = window.requestAnimationFrame(function () {
          resultsScrollRaf = null;
          syncResultsIndexFromScroll();
        });
      });
      resultsTrack.addEventListener("touchstart", function (event) {
        if (!resultsOpen || !resultsChapter || !event.touches || event.touches.length !== 1) return;
        var touch = event.touches[0];
        resultsTouchStartX = touch.clientX;
        resultsTouchStartY = touch.clientY;
        resultsTouchAxis = null;
        resultsSwipeHandled = false;
      }, { passive: true });
      resultsTrack.addEventListener("touchmove", function (event) {
        if (!resultsOpen || !resultsChapter || !event.touches || event.touches.length !== 1) return;
        var touch = event.touches[0];
        var dx = touch.clientX - resultsTouchStartX;
        var dy = touch.clientY - resultsTouchStartY;
        if (!resultsTouchAxis && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
          resultsTouchAxis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        }
        if (resultsTouchAxis === "x" && event.cancelable) {
          event.preventDefault();
        }
      }, { passive: false });
      resultsTrack.addEventListener("touchend", function (event) {
        if (!resultsOpen || !resultsChapter || resultsTouchAxis !== "x") return;
        var touch = event.changedTouches && event.changedTouches[0];
        if (!touch) return;
        var dx = touch.clientX - resultsTouchStartX;
        var dy = touch.clientY - resultsTouchStartY;
        var threshold = Math.max(40, resultsTrack.clientWidth * 0.12);
        if (Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) * 1.2) {
          resultsSwipeHandled = true;
          goResultsSlide(resultsIndex + (dx < 0 ? 1 : -1));
        }
      }, { passive: true });
      resultsTrack.addEventListener("click", function (event) {
        if (resultsSwipeHandled) {
          event.preventDefault();
          event.stopPropagation();
          resultsSwipeHandled = false;
          return;
        }
        var target = event.target && event.target.closest ? event.target.closest("[data-results-plan]") : null;
        if (target) {
          showPlan(true);
          setRoute("plan");
        }
      });
    }
    var resultsDots = document.querySelector("[data-results-dots]");
    if (resultsDots) {
      resultsDots.addEventListener("click", function (event) {
        var dot = event.target && event.target.closest ? event.target.closest("[data-results-dot]") : null;
        if (dot) goResultsSlide(Number(dot.getAttribute("data-results-dot")));
      });
    }
    window.addEventListener("resize", function () {
      if (!resultsOpen || !resultsChapter) return;
      var track = document.querySelector("[data-results-track]");
      if (!track) return;
      track.scrollLeft = resultsIndex * track.clientWidth;
      updateResultsUi();
    });
    var planBack = document.querySelector("[data-plan-back]");
    if (planBack) {
      planBack.addEventListener("click", function () {
        var returnToResults = planReturnToResults;
        closePlanFromBack();
        setRoute(returnToResults ? "results" : (arrived ? "final" : ""), true);
      });
    }
    document.querySelectorAll("[data-plan-open-home]").forEach(function (node) {
      node.addEventListener("click", function () {
        showPlan();
        setRoute("plan");
      });
    });
    document.querySelectorAll("[data-home-open]").forEach(function (node) {
      node.addEventListener("click", function () {
        if (document.body.classList.contains("is-plan")) {
          planReturnToResults = false;
          hidePlan();
        }
        setRoute(arrived ? "final" : "", true);
      });
    });

    document.querySelectorAll("[data-calendar-open], [data-today-open]").forEach(function (node) {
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
    document.querySelectorAll("[data-pe-open-booth]").forEach(function (node) {
      node.addEventListener("click", function () {
        if (!photoDataUrl) {
          setPhotoHint("Сначала сделай кадр — потом его можно оформить.");
          return;
        }
        document.dispatchEvent(new CustomEvent("vstrecha:polaroid-open", {
          detail: { src: photoDataUrl, caption: workshopCaptionText(), note: formatPhotoDate() }
        }));
      });
    });
    document.addEventListener("vstrecha:photos-changed", function () {
      var galleryOverlay = document.querySelector("[data-gallery-overlay]");
      if (galleryOverlay && !galleryOverlay.hidden) loadGallery();
      var photoOverlay = document.querySelector("[data-photo-overlay]");
      if (photoOverlay && !photoOverlay.hidden) refreshFirstShotFromServer();
    });

    var calendarGrid = document.querySelector("[data-calendar-grid]");
    if (calendarGrid) {
      calendarGrid.addEventListener("click", onCalendarGridClick);
      calendarGrid.addEventListener("pointermove", onCalendarGridPointerMove);
      calendarGrid.addEventListener("pointerleave", resetCalendarTilt);
    }

    var capture = document.querySelector("[data-photo-capture]");
    if (capture) capture.addEventListener("click", onPhotoCaptureClick);
    var retake = document.querySelector("[data-photo-retake]");
    if (retake) retake.addEventListener("click", onPhotoRetake);
    var save = document.querySelector("[data-photo-save]");
    if (save) save.addEventListener("click", savePhoto);
    var fileInput = document.querySelector("[data-photo-file]");
    if (fileInput) fileInput.addEventListener("change", onPhotoFileChange);

    document.querySelectorAll("[data-overlay-close]").forEach(function (node) {
      node.addEventListener("click", function () {
        var overlay = node.closest ? node.closest(".overlay") : null;
        if (overlay) dismissOverlay(overlay);
      });
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (activeOverlay) {
          dismissOverlay(activeOverlay);
          return;
        }
        if (document.body.classList.contains("is-plan")) {
          var backToResults = planReturnToResults;
          closePlanFromBack();
          setRoute(backToResults ? "results" : (arrived ? "final" : ""), true);
          return;
        }
        if (resultsChanceOpen) {
          hideResults();
          setRoute("final", true);
          return;
        }
        if (resultsThanksOpen) {
          showResultsPicker();
          setRoute("results", true);
          return;
        }
        if (resultsSummaryOpen) {
          showResultsPicker();
          setRoute("results", true);
          return;
        }
        if (resultsOpen) {
          if (resultsChapter) {
            showResultsPicker();
            setRoute("results", true);
          } else {
            hideResults();
            setRoute("final", true);
          }
        }
        return;
      }
      if (!resultsOpen || !resultsChapter) return;
      var target = event.target;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goResultsSlide(resultsIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goResultsSlide(resultsIndex + 1);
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
      } else if (preview === "results") {
        unlockMeeting();
        showFinal();
        showResultsPicker();
      } else if (preview === "results-valorant") {
        unlockMeeting();
        showFinal();
        showResultsChapter("valorant");
      } else if (preview === "results-communication") {
        unlockMeeting();
        showFinal();
        showResultsChapter("communication");
      } else if (preview === "results-chance") {
        unlockMeeting();
        showFinal();
        showResultsChance();
      } else if (preview === "results-thanks") {
        unlockMeeting();
        showFinal();
        markResultsChapterSeen("valorant");
        markResultsChapterSeen("communication");
        showResultsThanks();
      } else if (preview === "results-summary") {
        unlockMeeting();
        showFinal();
        markResultsChapterSeen("valorant");
        markResultsChapterSeen("communication");
        showResultsSummary();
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
