(function () {
  "use strict";

  var FAVORITES_KEY = "countdownPlanFavorites";
  var CUSTOM_KEY = "countdownPlanCustom";
  var DELETED_KEY = "countdownPlanDeleted";
  var SPB_CUSTOM_KEY = "countdownSpbCustom";
  var SPB_DELETED_KEY = "countdownSpbDeleted";
  var favorites = [];
  var customPlans = [];
  var deletedIds = [];
  var spbCustomPlans = [];
  var spbDeletedIds = [];
  var activeFilter = "all";
  var lastChoice = { food: "", fun: "" };
  var lastDeleted = null;
  var lastSpbDeleted = null;
  var toastTimer = null;
  var undoAction = null;
  var serverRevision = 0;
  var syncBusy = false;
  var pendingSync = false;
  var syncPoll = null;

  function readArray(key) {
    try {
      var value = JSON.parse(window.localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value : [];
    } catch (error) {
      return [];
    }
  }

  function writeArray(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {}
  }

  function setSyncStatus(state, text) {
    var node = document.querySelector("[data-plan-sync]");
    if (!node) return;
    node.setAttribute("data-state", state);
    node.textContent = text;
  }

  function sharedState() {
    return {
      favorites: favorites.slice(),
      custom: customPlans.slice(),
      deleted: deletedIds.slice(),
      spbCustom: spbCustomPlans.slice(),
      spbDeleted: spbDeletedIds.slice()
    };
  }

  function cacheSharedState() {
    writeArray(FAVORITES_KEY, favorites);
    writeArray(CUSTOM_KEY, customPlans);
    writeArray(DELETED_KEY, deletedIds);
    writeArray(SPB_CUSTOM_KEY, spbCustomPlans);
    writeArray(SPB_DELETED_KEY, spbDeletedIds);
  }

  function hasLocalSharedChanges() {
    return favorites.length + customPlans.length + deletedIds.length +
      spbCustomPlans.length + spbDeletedIds.length > 0;
  }

  function applySharedState(state) {
    serverRevision = Number(state.revision) || 0;
    customPlans = Array.isArray(state.custom) ? state.custom.slice() : [];
    deletedIds = Array.isArray(state.deleted) ? state.deleted.slice() : [];
    spbCustomPlans = Array.isArray(state.spbCustom) ? state.spbCustom.slice() : [];
    spbDeletedIds = Array.isArray(state.spbDeleted) ? state.spbDeleted.slice() : [];
    favorites = Array.isArray(state.favorites) ? state.favorites.slice() : [];
    lastDeleted = null;
    lastSpbDeleted = null;

    document.querySelectorAll("[data-plan-item]").forEach(function (item) {
      if (item.getAttribute("data-plan-custom") === "true") item.remove();
      else {
        item.removeAttribute("data-plan-deleted");
        item.hidden = false;
      }
    });
    document.querySelectorAll("[data-spb-item]").forEach(function (item) {
      if (item.getAttribute("data-spb-custom") === "true") item.remove();
      else {
        item.removeAttribute("data-spb-deleted");
        item.hidden = false;
      }
    });
    cacheSharedState();
    renderStoredPlans();
    renderStoredSpbPlans();
    ensureDeleteButtons();
    var validIds = activePlanItems().map(function (item) { return item.getAttribute("data-plan-item"); });
    favorites = favorites.filter(function (id) { return validIds.indexOf(id) !== -1; });
    writeArray(FAVORITES_KEY, favorites);
    renderFavorites();
    applyFilter(activeFilter);
    notifyPlansChanged();
  }

  function saveSharedPlans() {
    if (syncBusy) return Promise.resolve();
    syncBusy = true;
    pendingSync = true;
    setSyncStatus("saving", "Общие планы · сохраняем…");
    var payload = sharedState();
    payload.baseRevision = serverRevision;
    return window.fetch("/api/plans", {
      method: "PUT",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { response: response, data: data };
      });
    }).then(function (result) {
      if (result.response.status === 409) {
        pendingSync = false;
        applySharedState(result.data || {});
        setSyncStatus("conflict", "Планы изменились на другом устройстве · повтори действие");
        showToast("Планы обновились на другом устройстве. Повтори действие.", null);
        return;
      }
      if (!result.response.ok) throw new Error("plans_save");
      serverRevision = Number(result.data.revision) || serverRevision + 1;
      pendingSync = false;
      setSyncStatus("saved", "Общие планы · сохранено на сервере");
    }).catch(function () {
      setSyncStatus("error", "Нет связи · изменения пока только в кэше");
    }).then(function () {
      syncBusy = false;
    });
  }

  function refreshSharedPlans(initial) {
    if (syncBusy) return Promise.resolve();
    if (pendingSync) return saveSharedPlans();
    return window.fetch("/api/plans", { cache: "no-store" }).then(function (response) {
      if (!response.ok) throw new Error("plans_load");
      return response.json();
    }).then(function (state) {
      if (syncBusy) return;
      if (initial && !state.initialized && hasLocalSharedChanges()) {
        saveSharedPlans();
        return;
      }
      if (initial || (Number(state.revision) || 0) !== serverRevision) applySharedState(state);
      setSyncStatus("ready", "Общие планы · синхронизировано");
    }).catch(function () {
      if (initial) setSyncStatus("error", "Нет связи · используем локальный кэш");
    });
  }

  function isDeleted(item) {
    return item.getAttribute("data-plan-deleted") === "true";
  }

  function activePlanItems() {
    return Array.prototype.filter.call(document.querySelectorAll("[data-plan-item]"), function (item) {
      return !isDeleted(item);
    });
  }

  function itemName(item) {
    return item.querySelector(".plan__name").firstChild.textContent.trim();
  }

  function icon(symbol) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", symbol);
    svg.appendChild(use);
    return svg;
  }

  function makeDeleteButton(id, name) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "plan__delete";
    button.setAttribute("data-plan-delete", id);
    button.setAttribute("aria-label", "Удалить из планов: " + name);
    button.title = "Удалить";
    button.appendChild(icon("#icon-trash"));
    return button;
  }

  function ensureDeleteButtons() {
    document.querySelectorAll("[data-plan-item]").forEach(function (item) {
      if (item.querySelector("[data-plan-delete]")) return;
      item.appendChild(makeDeleteButton(item.getAttribute("data-plan-item"), itemName(item)));
    });
  }

  function createPlanElement(plan) {
    var item = document.createElement("li");
    item.setAttribute("data-plan-item", plan.id);
    item.setAttribute("data-plan-type", plan.type);
    item.setAttribute("data-plan-custom", "true");

    var favorite = document.createElement("button");
    favorite.type = "button";
    favorite.setAttribute("data-plan-favorite", plan.id);
    favorite.setAttribute("aria-pressed", "false");

    var name = document.createElement("span");
    name.className = "plan__name";
    name.appendChild(document.createTextNode(plan.name));
    if (plan.note) {
      var note = document.createElement("small");
      note.textContent = plan.note;
      name.appendChild(note);
    }

    var marker = document.createElement("span");
    marker.className = "plan__favorite";
    marker.appendChild(icon("#icon-star"));
    var label = document.createElement("span");
    label.textContent = "хочу";
    marker.appendChild(label);

    favorite.appendChild(name);
    favorite.appendChild(marker);
    item.appendChild(favorite);
    item.appendChild(makeDeleteButton(plan.id, plan.name));
    return item;
  }

  function makeSpbDeleteButton(id, name) {
    var button = makeDeleteButton(id, name);
    button.removeAttribute("data-plan-delete");
    button.setAttribute("data-spb-delete", id);
    return button;
  }

  function spbItemName(item) {
    return item.querySelector(".plan__name").firstChild.textContent.trim();
  }

  function activeSpbItems() {
    return Array.prototype.filter.call(document.querySelectorAll("[data-spb-item]"), function (item) {
      return item.getAttribute("data-spb-deleted") !== "true";
    });
  }

  function createSpbElement(plan) {
    var item = document.createElement("li");
    item.setAttribute("data-spb-item", plan.id);
    item.setAttribute("data-spb-type", plan.type);
    item.setAttribute("data-spb-custom", "true");
    var entry = document.createElement("div");
    entry.className = "spb-plan__entry";
    var name = document.createElement("span");
    name.className = "plan__name";
    name.appendChild(document.createTextNode(plan.name));
    if (plan.note) {
      var note = document.createElement("small");
      note.textContent = plan.note;
      name.appendChild(note);
    }
    entry.appendChild(name);
    item.appendChild(entry);
    item.appendChild(makeSpbDeleteButton(plan.id, plan.name));
    return item;
  }

  function updateSpbEmpty() {
    var empty = document.querySelector("[data-spb-empty]");
    if (empty) empty.hidden = activeSpbItems().length !== 0;
  }

  function ensureSpbDeleteButtons() {
    document.querySelectorAll("[data-spb-item]").forEach(function (item) {
      if (!item.querySelector("[data-spb-delete]")) {
        item.appendChild(makeSpbDeleteButton(item.getAttribute("data-spb-item"), spbItemName(item)));
      }
    });
  }

  function renderStoredSpbPlans() {
    var list = document.querySelector("[data-spb-list]");
    spbCustomPlans.forEach(function (plan) {
      if (!list || !plan || !plan.id || !plan.name || (plan.type !== "food" && plan.type !== "fun")) return;
      if (document.querySelector('[data-spb-item="' + plan.id + '"]')) return;
      list.appendChild(createSpbElement(plan));
    });
    document.querySelectorAll("[data-spb-item]").forEach(function (item) {
      if (spbDeletedIds.indexOf(item.getAttribute("data-spb-item")) !== -1) {
        item.setAttribute("data-spb-deleted", "true");
        item.hidden = true;
      }
    });
    ensureSpbDeleteButtons();
    updateSpbEmpty();
  }

  function renderStoredPlans() {
    customPlans.forEach(function (plan) {
      if (!plan || !plan.id || !plan.name || (plan.type !== "food" && plan.type !== "fun")) return;
      if (document.querySelector('[data-plan-item="' + plan.id + '"]')) return;
      var column = document.querySelector('[data-plan-category="' + plan.type + '"] .plan__list');
      if (column) column.appendChild(createPlanElement(plan));
    });

    document.querySelectorAll("[data-plan-item]").forEach(function (item) {
      var deleted = deletedIds.indexOf(item.getAttribute("data-plan-item")) !== -1;
      if (deleted) {
        item.setAttribute("data-plan-deleted", "true");
        item.hidden = true;
      }
    });
  }

  function notifyPlansChanged() {
    document.dispatchEvent(new CustomEvent("plans:changed"));
  }

  function readFavorites() {
    var validIds = activePlanItems().map(function (item) {
      return item.getAttribute("data-plan-item");
    });
    favorites = readArray(FAVORITES_KEY).filter(function (id) {
      return typeof id === "string" && validIds.indexOf(id) !== -1;
    });
    writeArray(FAVORITES_KEY, favorites);
  }

  function isFavorite(id) {
    return favorites.indexOf(id) !== -1;
  }

  function renderFavorites() {
    document.querySelectorAll("[data-plan-favorite]").forEach(function (button) {
      var id = button.getAttribute("data-plan-favorite");
      var item = button.closest("[data-plan-item]");
      if (!item) return;
      var selected = isFavorite(id);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
      button.setAttribute("aria-label", (selected ? "Убрать из наших планов: " : "Добавить в наши планы: ") + itemName(item));
      item.classList.toggle("is-favorite", selected);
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
      var visible = !isDeleted(item) && (filter === "all" || filter === type || (filter === "favorites" && isFavorite(id)));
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
    if (empty) {
      empty.hidden = visibleCount !== 0;
      empty.textContent = filter === "favorites" ? "Здесь появятся места, которые вы отметите звездой." : "Список пуст. Добавьте новое место.";
    }
  }

  function toggleFavorite(id) {
    var index = favorites.indexOf(id);
    if (index === -1) {
      favorites.push(id);
    } else {
      favorites.splice(index, 1);
    }
    writeArray(FAVORITES_KEY, favorites);
    renderFavorites();
    if (activeFilter === "favorites") applyFilter(activeFilter);
    saveSharedPlans();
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
    }).filter(function (item) {
      return item && !isDeleted(item);
    });
    var source = preferred.length ? preferred : activePlanItems().filter(function (item) {
      return item.getAttribute("data-plan-type") === type;
    });
    return source.map(itemName);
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

  function setupSidePlansRotation() {
    var container = document.querySelector("[data-side-plans]");
    var buttons = container ? Array.prototype.slice.call(container.querySelectorAll("[data-side-plan]")) : [];
    if (!container || buttons.length < 2) return;

    var index = 0;
    var timer = null;
    var hovered = false;
    var focused = false;
    var onScreen = true;
    var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

    function readItems() {
      return activePlanItems().map(function (item) {
        var sourceIndex = Array.prototype.indexOf.call(document.querySelectorAll("[data-plan-item]"), item);
        var detailNode = item.querySelector(".plan__name small");
        return {
          index: sourceIndex,
          name: itemName(item),
          detail: detailNode ? detailNode.textContent.trim() : (item.getAttribute("data-plan-type") === "food" ? "Из нашего списка еды" : "Из наших развлечений")
        };
      });
    }

    function render(animate) {
      var items = readItems();
      var empty = container.querySelector("[data-side-plans-empty]");
      if (empty) empty.hidden = items.length !== 0;
      buttons.forEach(function (button, slot) {
        button.hidden = slot >= items.length;
      });
      if (!items.length) return;
      index = index % items.length;
      buttons.forEach(function (button, slot) {
        if (slot >= items.length) return;
        var item = items[(index + slot) % items.length];
        button.querySelector(".side-plan__number").textContent = String(item.index + 1).padStart(2, "0");
        button.querySelector("strong").textContent = item.name;
        button.querySelector("small").textContent = item.detail;
        button.setAttribute("data-side-plan-index", String(item.index));
        button.setAttribute("aria-label", "Открыть наши планы: " + item.name);
        button.title = item.name + " — " + item.detail;
        if (animate) {
          button.classList.remove("is-changing");
          void button.offsetWidth;
          button.style.animationDelay = (slot * 45) + "ms";
          button.classList.add("is-changing");
        }
      });
    }

    function stop() {
      if (timer) window.clearInterval(timer);
      timer = null;
    }

    function start() {
      stop();
      if (hovered || focused || !onScreen || document.hidden || motionQuery.matches || readItems().length <= buttons.length) return;
      timer = window.setInterval(function () {
        if (document.body.classList.contains("is-plan")) return;
        index = (index + buttons.length) % readItems().length;
        render(true);
      }, 4000);
    }

    container.addEventListener("mouseenter", function () { hovered = true; stop(); });
    container.addEventListener("mouseleave", function () { hovered = false; start(); });
    container.addEventListener("focusin", function () { focused = true; stop(); });
    container.addEventListener("focusout", function (event) {
      if (event.relatedTarget && container.contains(event.relatedTarget)) return;
      focused = false;
      start();
    });
    document.addEventListener("visibilitychange", start);
    document.addEventListener("plans:changed", function () {
      index = 0;
      render(false);
      start();
    });
    if (window.IntersectionObserver) {
      var observer = new IntersectionObserver(function (entries) {
        onScreen = entries[0].isIntersecting;
        if (onScreen) start(); else stop();
      }, { threshold: 0.15 });
      observer.observe(container);
    }
    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", start);
    } else if (typeof motionQuery.addListener === "function") {
      motionQuery.addListener(start);
    }

    render(false);
    start();
  }

  function showToast(text, action) {
    var toast = document.querySelector("[data-plan-toast]");
    if (!toast) return;
    if (toastTimer) window.clearTimeout(toastTimer);
    undoAction = typeof action === "function" ? action : null;
    toast.querySelector("[data-plan-toast-text]").textContent = text;
    toast.querySelector("[data-plan-undo]").hidden = !undoAction;
    toast.hidden = false;
    toastTimer = window.setTimeout(function () {
      toast.hidden = true;
      lastDeleted = null;
      lastSpbDeleted = null;
      undoAction = null;
    }, 6000);
  }

  function deletePlan(id) {
    var item = document.querySelector('[data-plan-item="' + id + '"]');
    if (!item || isDeleted(item)) return;
    var isCustom = item.getAttribute("data-plan-custom") === "true";
    lastDeleted = {
      id: id,
      name: itemName(item),
      type: item.getAttribute("data-plan-type"),
      note: (item.querySelector(".plan__name small") || { textContent: "" }).textContent.trim(),
      custom: isCustom,
      favorite: isFavorite(id)
    };

    if (isCustom) {
      customPlans = customPlans.filter(function (plan) { return plan.id !== id; });
      item.remove();
    } else {
      if (deletedIds.indexOf(id) === -1) deletedIds.push(id);
      item.setAttribute("data-plan-deleted", "true");
      item.hidden = true;
    }
    favorites = favorites.filter(function (favoriteId) { return favoriteId !== id; });
    writeArray(CUSTOM_KEY, customPlans);
    writeArray(DELETED_KEY, deletedIds);
    writeArray(FAVORITES_KEY, favorites);
    renderFavorites();
    applyFilter(activeFilter);
    notifyPlansChanged();
    showToast(lastDeleted.name + " удалено", undoDelete);
    saveSharedPlans();
  }

  function undoDelete() {
    if (!lastDeleted) return;
    var deleted = lastDeleted;
    if (deleted.custom) {
      customPlans.push({ id: deleted.id, name: deleted.name, type: deleted.type, note: deleted.note });
      var column = document.querySelector('[data-plan-category="' + deleted.type + '"] .plan__list');
      if (column) column.appendChild(createPlanElement(deleted));
    } else {
      deletedIds = deletedIds.filter(function (id) { return id !== deleted.id; });
      var item = document.querySelector('[data-plan-item="' + deleted.id + '"]');
      if (item) {
        item.removeAttribute("data-plan-deleted");
        item.hidden = false;
      }
    }
    if (deleted.favorite && favorites.indexOf(deleted.id) === -1) favorites.push(deleted.id);
    writeArray(CUSTOM_KEY, customPlans);
    writeArray(DELETED_KEY, deletedIds);
    writeArray(FAVORITES_KEY, favorites);
    lastDeleted = null;
    renderFavorites();
    applyFilter(activeFilter);
    notifyPlansChanged();
    showToast(deleted.name + " восстановлено", null);
    saveSharedPlans();
  }

  function addPlan(form) {
    var nameInput = form.querySelector("[data-plan-new-name]");
    var typeInput = form.querySelector("[data-plan-new-type]");
    var noteInput = form.querySelector("[data-plan-new-note]");
    var error = form.querySelector("[data-plan-add-error]");
    var name = nameInput.value.trim();
    var type = typeInput.value;
    var note = noteInput.value.trim();
    var duplicate = activePlanItems().some(function (item) {
      return itemName(item).toLowerCase() === name.toLowerCase();
    });

    if (!name || (type !== "food" && type !== "fun")) {
      error.textContent = "Напишите название и выберите категорию.";
      error.hidden = false;
      return;
    }
    if (duplicate) {
      error.textContent = "Это место уже есть в планах.";
      error.hidden = false;
      return;
    }

    var plan = {
      id: "custom-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      name: name,
      type: type,
      note: note
    };
    customPlans.push(plan);
    writeArray(CUSTOM_KEY, customPlans);
    var column = document.querySelector('[data-plan-category="' + type + '"] .plan__list');
    var item = createPlanElement(plan);
    if (column) column.appendChild(item);
    form.reset();
    error.hidden = true;
    form.closest("details").open = false;
    renderFavorites();
    applyFilter("all");
    notifyPlansChanged();
    showToast(plan.name + " добавлено", null);
    item.scrollIntoView({ block: "nearest", behavior: "smooth" });
    saveSharedPlans();
  }

  function deleteSpbPlan(id) {
    var item = document.querySelector('[data-spb-item="' + id + '"]');
    if (!item || item.getAttribute("data-spb-deleted") === "true") return;
    var custom = item.getAttribute("data-spb-custom") === "true";
    lastSpbDeleted = {
      id: id,
      name: spbItemName(item),
      type: item.getAttribute("data-spb-type"),
      note: (item.querySelector(".plan__name small") || { textContent: "" }).textContent.trim(),
      custom: custom
    };
    if (custom) {
      spbCustomPlans = spbCustomPlans.filter(function (plan) { return plan.id !== id; });
      item.remove();
    } else {
      if (spbDeletedIds.indexOf(id) === -1) spbDeletedIds.push(id);
      item.setAttribute("data-spb-deleted", "true");
      item.hidden = true;
    }
    writeArray(SPB_CUSTOM_KEY, spbCustomPlans);
    writeArray(SPB_DELETED_KEY, spbDeletedIds);
    updateSpbEmpty();
    showToast(lastSpbDeleted.name + " удалено из Питера", undoSpbDelete);
    saveSharedPlans();
  }

  function undoSpbDelete() {
    if (!lastSpbDeleted) return;
    var deleted = lastSpbDeleted;
    if (deleted.custom) {
      spbCustomPlans.push({ id: deleted.id, name: deleted.name, type: deleted.type, note: deleted.note });
      var list = document.querySelector("[data-spb-list]");
      if (list) list.appendChild(createSpbElement(deleted));
    } else {
      spbDeletedIds = spbDeletedIds.filter(function (id) { return id !== deleted.id; });
      var item = document.querySelector('[data-spb-item="' + deleted.id + '"]');
      if (item) {
        item.removeAttribute("data-spb-deleted");
        item.hidden = false;
      }
    }
    writeArray(SPB_CUSTOM_KEY, spbCustomPlans);
    writeArray(SPB_DELETED_KEY, spbDeletedIds);
    lastSpbDeleted = null;
    updateSpbEmpty();
    showToast(deleted.name + " восстановлено", null);
    saveSharedPlans();
  }

  function addSpbPlan(form) {
    var nameInput = form.querySelector("[data-spb-new-name]");
    var typeInput = form.querySelector("[data-spb-new-type]");
    var noteInput = form.querySelector("[data-spb-new-note]");
    var error = form.querySelector("[data-spb-add-error]");
    var name = nameInput.value.trim();
    var type = typeInput.value;
    var note = noteInput.value.trim();
    var duplicate = activeSpbItems().some(function (item) {
      return spbItemName(item).toLowerCase() === name.toLowerCase();
    });
    if (!name || (type !== "food" && type !== "fun")) {
      error.textContent = "Напишите название и выберите категорию.";
      error.hidden = false;
      return;
    }
    if (duplicate) {
      error.textContent = "Это место уже есть в планах Питера.";
      error.hidden = false;
      return;
    }
    var plan = {
      id: "spb-custom-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      name: name,
      type: type,
      note: note
    };
    spbCustomPlans.push(plan);
    writeArray(SPB_CUSTOM_KEY, spbCustomPlans);
    var item = createSpbElement(plan);
    document.querySelector("[data-spb-list]").appendChild(item);
    form.reset();
    error.hidden = true;
    form.closest("details").open = false;
    updateSpbEmpty();
    showToast(plan.name + " добавлено в Питер", null);
    item.scrollIntoView({ block: "nearest", behavior: "smooth" });
    saveSharedPlans();
  }

  function setupSpbCrud() {
    var form = document.querySelector("[data-spb-add-form]");
    if (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (syncBusy) return;
        addSpbPlan(form);
      });
    }
    var list = document.querySelector("[data-spb-list]");
    if (list) {
      list.addEventListener("click", function (event) {
        if (syncBusy) return;
        var remove = event.target.closest("[data-spb-delete]");
        if (remove) deleteSpbPlan(remove.getAttribute("data-spb-delete"));
      });
    }
  }

  function setupPlanCrud() {
    var form = document.querySelector("[data-plan-add-form]");
    if (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (syncBusy) return;
        addPlan(form);
      });
    }
    var grid = document.querySelector(".plan__grid");
    if (grid) {
      grid.addEventListener("click", function (event) {
        if (syncBusy) return;
        var favorite = event.target.closest("[data-plan-favorite]");
        var remove = event.target.closest("[data-plan-delete]");
        if (favorite) toggleFavorite(favorite.getAttribute("data-plan-favorite"));
        if (remove) deletePlan(remove.getAttribute("data-plan-delete"));
      });
    }
    var undo = document.querySelector("[data-plan-undo]");
    if (undo) undo.addEventListener("click", function () {
      if (syncBusy) return;
      if (undoAction) undoAction();
    });
  }

  function init() {
    customPlans = readArray(CUSTOM_KEY);
    deletedIds = readArray(DELETED_KEY);
    spbCustomPlans = readArray(SPB_CUSTOM_KEY);
    spbDeletedIds = readArray(SPB_DELETED_KEY);
    renderStoredPlans();
    renderStoredSpbPlans();
    ensureDeleteButtons();
    readFavorites();
    renderFavorites();
    applyFilter(activeFilter);
    renderTodayCard();
    setupSidePlansRotation();
    setupPlanCrud();
    setupSpbCrud();

    document.querySelectorAll("[data-plan-filter]").forEach(function (button) {
      button.addEventListener("click", function () {
        applyFilter(button.getAttribute("data-plan-filter"));
      });
    });
    var shuffle = document.querySelector("[data-plan-shuffle]");
    if (shuffle) shuffle.addEventListener("click", chooseForUs);

    refreshSharedPlans(true);
    syncPoll = window.setInterval(function () {
      if (!document.hidden) refreshSharedPlans(false);
    }, 4000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshSharedPlans(false);
    });
    window.addEventListener("online", function () {
      if (pendingSync) saveSharedPlans();
      else refreshSharedPlans(false);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
