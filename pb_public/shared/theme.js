// ── Theme Manager ──
// Light / dark / auto theme switching driven by a [data-theme] attribute
// on <html>. Runs synchronously from <head> so the first paint already
// has the correct colours (no FOUC flash).
//
// Modes the user can cycle through:
//   "auto"  — follow OS preference via matchMedia
//   "light" — force light
//   "dark"  — force dark
//
// Persisted under localStorage key "pb-theme" so the preference survives
// reloads.  Exposes `window.$$.theme.{current, preference, set, toggle}`
// for use by topbar buttons in the Layout component.
//
// Refs:
//   matchMedia    – https://developer.mozilla.org/en-US/docs/Web/API/Window/matchMedia
//   prefers-color – https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme
//   dataset       – https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/dataset

(function () {
  "use strict";

  const STORAGE_KEY = "pb-theme";
  const MODES = ["auto", "light", "dark"];

  // ── System dark-mode listener ──
  const darkMq = globalThis.matchMedia("(prefers-color-scheme: dark)");

  // ── Resolve a preference string to a concrete theme ──
  // "auto" is decided by the OS query; explicit values pass through.
  function resolve(pref) {
    if (pref === "dark") return "dark";
    if (pref === "light") return "light";
    return darkMq.matches ? "dark" : "light";
  }

  // ── Apply a theme to the DOM ──
  // CSS rules in shared/base.css listen for [data-theme="dark"] to swap
  // colour tokens. Default (no attribute / "light") uses the :root tokens.
  function apply(theme) {
    document.documentElement.dataset.theme = theme;
  }

  // ── Read persisted preference ──
  // Wrapped in try/catch because localStorage can throw in private mode
  // or when storage is disabled by the user.
  let savedPref = null;
  try {
    savedPref = localStorage.getItem(STORAGE_KEY);
  } catch (_e) { /* ignore */ }
  if (MODES.indexOf(savedPref) === -1) savedPref = "auto";

  let currentPref = savedPref;
  let currentTheme = resolve(currentPref);
  apply(currentTheme);

  // Live-update when the OS toggles dark mode and we're in "auto".
  darkMq.addEventListener("change", function () {
    if (currentPref === "auto") {
      currentTheme = resolve("auto");
      apply(currentTheme);
    }
  });

  // ── Public API ──
  globalThis.$$ = globalThis.$$ || {};
  globalThis.$$.theme = {
    get current() { return currentTheme; },     // "light" | "dark"
    get preference() { return currentPref; },   // "auto" | "light" | "dark"

    /**
     * Set the preference explicitly and persist it.
     * @param {"auto"|"light"|"dark"} pref
     */
    set: function (pref) {
      if (MODES.indexOf(pref) === -1) pref = "auto";
      currentPref = pref;
      currentTheme = resolve(pref);
      apply(currentTheme);
      try { localStorage.setItem(STORAGE_KEY, pref); } catch (_e) { /* ignore */ }
    },

    /**
     * Cycle auto → light → dark → auto …
     * @return {string} the new preference
     */
    toggle: function () {
      const idx = MODES.indexOf(currentPref);
      const next = MODES[(idx + 1) % MODES.length];
      this.set(next);
      return next;
    },
  };
})();
