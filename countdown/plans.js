(function () {
  "use strict";

  var STORAGE_KEY = "countdownPlanFavorites";
  var favorites = [];
  var activeFilter = "all";
  var lastChoice = { food: "", fun: "" };

  function readFavorites() {
    try {
      var value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
      favorites = Array.isArray(value) ? value.filter(function (id) {
        return typeof id === "string" && document.querySelector('[data-plan-item="' + id + '"]');
      }) : [];
    } catch (error) {
      favorites = [];
    }
  }

  function saveFavorites() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
    } catch (error) {}
  }

  function isFavorite(id) {
    return favorites.indexOf(id) !== -1;
  }

  function renderFavorites() {
    document.querySelectorAll("[data-plan-favorite]").forEach(function (button) {
      var id = button.getAttribute("data-plan-favorite");
      var selected = isFavorite(id);
      var item = button.closest("[data-plan-item]");
      button.setAttribute("aria-pressed", selected ? "true" : "false");
      button.setAttribute("aria-label", (selected ? "Убрать из наших планов: " : "Добавить в наши планы: ") + item.querySelector(".plan__name").firstChild.textContent.trim());
      if (item) item.classList.toggle("is-favorite", selected);
      var label = button.querySelector(".plan__favorite > span");
      if (label) label.textContent = selected ? "выбрано" : "хочу";
    });
    document.querySelectorAll("[data-plan-saved-count]").forEach(function (node) {
      node.textContent = String(favorites.length);
    });
  }

  function applyFilter(filter) {
    activeFilter = filter;
    document.querySelectorAll("[data-plan-filter]").forEach(function (button) {
      var active = button.getAttribute("data-plan-filter") === filter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });

    var visibleCount = 0;
    document.querySelectorAll("[data-plan-item]").forEach(function (item) {
      var type = item.getAttribute("data-plan-type");
      var id = item.getAttribute("data-plan-item");
      var visible = filter === "all" || filter === type || (filter === "favorites" && isFavorite(id));
      item.hidden = !visible;
      if (visible) visibleCount += 1;
    });

    document.querySelectorAll("[data-plan-category]").forEach(function (column) {
      var hasVisibleItems = Array.prototype.some.call(column.querySelectorAll("[data-plan-item]"), function (item) {
        return !item.hidden;
      });
      column.hidden = !hasVisibleItems;
    });

    var grid = document.querySelector(".plan__grid");
    if (grid) grid.hidden = visibleCount === 0;
    var empty = document.querySelector("[data-plan-empty]");
    if (empty) empty.hidden = visibleCount !== 0;
  }

  function toggleFavorite(id) {
    var index = favorites.indexOf(id);
    if (index === -1) {
      favorites.push(id);
    } else {
      favorites.splice(index, 1);
    }
    saveFavorites();
    renderFavorites();
    if (activeFilter === "favorites") applyFilter(activeFilter);
  }

  function randomItem(items) {
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      var values = new Uint32Array(1);
      window.crypto.getRandomValues(values);
      return items[values[0] % items.length];
    }
    return items[Math.floor(Math.random() * items.length)];
  }

  function namesForType(type) {
    var preferred = favorites.map(function (id) {
      return document.querySelector('[data-plan-item="' + id + '"][data-plan-type="' + type + '"]');
    }).filter(Boolean);
    var source = preferred.length ? preferred : Array.prototype.slice.call(document.querySelectorAll('[data-plan-item][data-plan-type="' + type + '"]'));
    return source.map(function (item) {
      return item.querySelector(".plan__name").firstChild.textContent.trim();
    });
  }

  function chooseForUs() {
    ["food", "fun"].forEach(function (type) {
      var names = namesForType(type);
      if (!names.length) return;
      var candidates = names.length > 1 ? names.filter(function (name) { return name !== lastChoice[type]; }) : names;
      var choice = randomItem(candidates);
      lastChoice[type] = choice;
      document.querySelector("[data-plan-random-" + type + "]").textContent = choice;
    });

    var results = document.querySelector(".plan-picker__results");
    if (results) {
      results.classList.remove("is-changing");
      void results.offsetWidth;
      results.classList.add("is-changing");
    }

    var buttonLabel = document.querySelector("[data-plan-shuffle] span");
    if (buttonLabel) {
      buttonLabel.textContent = "Есть идея!";
      window.setTimeout(function () {
        buttonLabel.textContent = "Ещё вариант";
      }, 900);
    }
  }

  function moscowDateParts() {
    try {
      var parts = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: (window.COUNTDOWN_CONFIG || {}).timeZone || "Europe/Moscow"
      }).formatToParts(new Date());
      var values = {};
      parts.forEach(function (part) { values[part.type] = part.value; });
      return values.year + "-" + values.month + "-" + values.day;
    } catch (error) {
      return "";
    }
  }

  function renderTodayCard() {
    var config = window.COUNTDOWN_CONFIG || {};
    var items = Array.isArray(config.calendar) ? config.calendar : [];
    if (!items.length) return;
    var today = moscowDateParts();
    var current = items[0];
    items.forEach(function (item) {
      if (item.date <= today) current = item;
    });
    if (today > items[items.length - 1].date) current = items[items.length - 1];

    var dateNode = document.querySelector("[data-today-date]");
    var textNode = document.querySelector("[data-today-text]");
    if (dateNode) {
      try {
        var label = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(current.date + "T00:00:00Z"));
        dateNode.textContent = label + (current.date === today ? " · сегодня" : " · календарь");
      } catch (error) {
        dateNode.textContent = "Календарь ожидания";
      }
    }
    if (textNode) textNode.textContent = current.text;
  }

  function init() {
    readFavorites();
    renderFavorites();
    renderTodayCard();

    document.querySelectorAll("[data-plan-favorite]").forEach(function (button) {
      button.addEventListener("click", function () {
        toggleFavorite(button.getAttribute("data-plan-favorite"));
      });
    });
    document.querySelectorAll("[data-plan-filter]").forEach(function (button) {
      button.addEventListener("click", function () {
        applyFilter(button.getAttribute("data-plan-filter"));
      });
    });
    var shuffle = document.querySelector("[data-plan-shuffle]");
    if (shuffle) shuffle.addEventListener("click", chooseForUs);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
