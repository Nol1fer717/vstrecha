(function () {
  var STORAGE_KEY = "countdownTheme";
  var media = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
  var manualTheme = readSavedTheme();
  var currentTheme = "light";

  function readSavedTheme() {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      return saved === "dark" || saved === "light" ? saved : null;
    } catch (error) {
      return null;
    }
  }

  function systemTheme() {
    return media && media.matches ? "dark" : "light";
  }

  function syncToggle() {
    var toggle = document.querySelector("[data-theme-toggle]");
    if (!toggle) return;
    var nextTheme = currentTheme === "dark" ? "light" : "dark";
    var label = nextTheme === "dark" ? "Включить тёмную тему" : "Включить светлую тему";
    toggle.setAttribute("aria-label", label);
    toggle.setAttribute("title", label);
    var icon = toggle.querySelector("[data-theme-icon]");
    if (icon) icon.setAttribute("href", nextTheme === "dark" ? "#icon-moon" : "#icon-sun");
  }

  function applyTheme(theme, persist) {
    currentTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", currentTheme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", currentTheme === "dark" ? "#17131d" : "#eee6f2");
    if (persist) {
      manualTheme = currentTheme;
      try { window.localStorage.setItem(STORAGE_KEY, currentTheme); } catch (error) {}
    }
    syncToggle();
    window.dispatchEvent(new CustomEvent("vstrecha:themechange", {
      detail: { theme: currentTheme }
    }));
  }

  function onSystemThemeChange(event) {
    if (manualTheme !== null) return;
    applyTheme(event.matches ? "dark" : "light", false);
  }

  applyTheme(manualTheme || systemTheme(), false);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      syncToggle();
      var toggle = document.querySelector("[data-theme-toggle]");
      if (toggle) {
        toggle.addEventListener("click", function () {
          applyTheme(currentTheme === "dark" ? "light" : "dark", true);
        });
      }
    });
  }

  if (media) {
    if (typeof media.addEventListener === "function") media.addEventListener("change", onSystemThemeChange);
    else if (typeof media.addListener === "function") media.addListener(onSystemThemeChange);
  }
})();
