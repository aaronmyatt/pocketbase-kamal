// Layout — outer shell shared by every page. Renders the topbar and
// delegates the main column to whichever page component the router
// matched.
//
// The page component is delivered as a child vnode by the router's
// `render` hook in shared/hashRouter.js — see the `page()` helper
// there. We render `vnode.children` rather than switching on
// $$.state.page so the routing logic stays in one place.
//
// Adding a new page:
//   1. Create components/MyPage.js exporting $$.components.MyPage
//   2. Include it in index.html (any order — components attach to $$)
//   3. Add a route entry in shared/hashRouter.js
//
// Ref: https://mithril.js.org/components.html
// Ref: https://mithril.js.org/route.html#routeresolverrender
$$.components.Layout = {
  view: function (vnode) {
    return m("div.app-shell", [
      m("div.topbar", [
        m("h1", "PocketBase App"),
        m("span.spacer"),

        // Show the signed-in user's email + logout button only when
        // authenticated.
        $$.state.user && m("span.muted", $$.state.user.email),
        $$.state.user && m(
          "button.btn-primary",
          {
            style: "padding: var(--size-1) var(--size-3);",
            onclick: $$.actions.logout,
          },
          "Sign out",
        ),

        // ── Theme cycle button ──
        // ◐ auto · ☀ light · ☾ dark — mirrors the pipedown dashboard.
        m(
          "button.theme-toggle",
          {
            title: "Theme: " + $$.theme.preference,
            onclick: function () { $$.theme.toggle(); },
          },
          $$.theme.preference === "light"
            ? "☀"
            : $$.theme.preference === "dark"
              ? "☾"
              : "◐",
        ),
      ]),

      // The router passes the matched page component as the single
      // child of this Layout. `vnode.children` is a Mithril vnode
      // (not an array) for single-child components.
      // Ref: https://mithril.js.org/vnodes.html#structure
      m("main.main", vnode.children),
    ]);
  },
};
