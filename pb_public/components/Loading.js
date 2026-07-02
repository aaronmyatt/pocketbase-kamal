// Loading — tiny placeholder shown during the very first paint, before
// the authStore sync completes. After that the Layout switches to the
// real page components.
$$.components.Loading = {
  view: function () {
    return m("div.main", m("p.muted", "Loading\u2026"));
  },
};
