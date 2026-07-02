// ─────────────────────────────────────────────────────────────────
//  hashRouter — thin wrapper around Mithril's official m.route() API
// ─────────────────────────────────────────────────────────────────
//
//  We use Mithril's built-in router rather than rolling our own on
//  top of `hashchange`. m.route() takes ownership of a DOM node and
//  re-renders the matching component on every navigation, which is
//  exactly what an SPA shell needs.
//
//  Why hash-based (#/login) instead of pushState (/login)?
//   • Works without a server-side rewrite — PocketBase serves
//     /pb_public statically and doesn't know about client routes.
//     With hash routing every URL is really `/index.html` from the
//     server's POV, so a deep-link refresh still hits our SPA.
//   • The `m.route.prefix = "#"` line below is the one knob that
//     toggles between hash / pathname / search modes.
//
//  Refs:
//   • Mithril routing overview — https://mithril.js.org/route.html
//   • RouteResolver (onmatch + render) — https://mithril.js.org/route.html#routeresolver
//   • m.route.set / m.route.get      — https://mithril.js.org/route.html#mrouteset
//   • Why hash routing for static hosts — https://developer.mozilla.org/en-US/docs/Web/API/Location/hash
//
//  Adding a new page:
//    1. Create components/MyPage.js exposing $$.components.MyPage
//    2. Drop it into index.html (any order — components attach to $$)
//    3. Add a `"/mypage": page($$.components.MyPage, { auth: true })`
//       entry to the routes table below.

(function () {
  globalThis.$$ = globalThis.$$ || {};

  // ── page(): build a Mithril RouteResolver from a page component ──
  //
  // A RouteResolver is an object with optional `onmatch` and `render`
  // hooks; together they let us run logic (auth checks, redirects)
  // before deciding what to render. Returning `undefined` from
  // `onmatch` lets us cancel the navigation when we call
  // `m.route.set()` to redirect.
  //
  // Ref: https://mithril.js.org/route.html#routeresolver
  //
  // @param {object} Component  Mithril component (an object with a `view` fn)
  // @param {object} [opts]
  // @param {boolean} [opts.auth=false]   Require a logged-in user; bounce to /login otherwise.
  // @param {boolean} [opts.guest=false]  Require NO user; bounce to /home otherwise.
  // @return {object} RouteResolver
  function page(Component, opts) {
    const requireAuth  = !!opts?.auth;
    const requireGuest = !!opts?.guest;

    return {
      // onmatch runs before render; ideal place for auth guards.
      // It can return a component synchronously, a Promise of one,
      // or undefined (when we redirect via m.route.set).
      onmatch: function () {
        // authStore hydrates synchronously from localStorage in
        // state.js, so by the time the router is started authReady
        // is already true. We still defend against the edge case
        // (e.g. a future async authRefresh) by rendering Loading.
        if (!$$.state.authReady) return $$.components.Loading;

        if (requireAuth && !$$.state.user) {
          // Replace history entry so the back button doesn't trap
          // the user in a redirect loop.
          // Ref: https://mithril.js.org/route.html#mrouteset
          m.route.set("/login", null, { replace: true });
          return;
        }
        if (requireGuest && $$.state.user) {
          m.route.set("/home", null, { replace: true });
          return;
        }
        return Component;
      },

      // render wraps the matched component in our shared Layout. The
      // matched component is delivered to us as `vnode.tag` (because
      // onmatch resolved to a component); we re-render it as a child
      // of Layout so the topbar / theme button / sign-out stay
      // mounted across navigations and don't lose focus state.
      // Ref: https://mithril.js.org/route.html#routeresolverrender
      render: function (vnode) {
        return m($$.components.Layout, vnode);
      },
    };
  }


  // @pi✓ why is this approach preferred over just calling m.route() directly in app.js?
  // ── Public surface ──
  //
  // `start()` is called from app.js after every component has been
  // registered on $$.components. We can't call m.route() at script
  // load time because hashRouter.js is included BEFORE the component
  // files in index.html — $$.components.Login et al. don't exist yet.
  //
  // `go(path)` is a thin wrapper around m.route.set so callers (e.g.
  // state.js after login/logout) don't need to know we're hash-based.
  $$.hashRouter = {
    /**
     * Mount the SPA on `#app` and wire all routes.
     * Idempotent: a second call is a no-op (m.route() would otherwise
     * throw because the node is already owned).
     */
    start: function () {
      if ($$.hashRouter._started) return;
      $$.hashRouter._started = true;

      // Hash-based routing — see header comment for rationale.
      // Ref: https://mithril.js.org/route.html#mrouteprefix
      m.route.prefix = "#";

      const mount = document.getElementById("app");

      // Default route is decided by current auth state. If a user is
      // already signed in (token in localStorage), land on /home;
      // otherwise show /login. The route guards below will still fix
      // up bad deep-links.
      const defaultRoute = $$.state.user ? "/home" : "/login";

      m.route(mount, defaultRoute, {
        // Public — redirects authed users to /home.
        "/login": page($$.components.Login, { guest: true }),

        // Authed — redirects anonymous users to /login.
        "/home":  page($$.components.Home,  { auth: true }),

        // Catch-all. Mithril's `:rest...` is a greedy parameter that
        // matches the remainder of the path (including slashes).
        // Ref: https://mithril.js.org/route.html#variadic-routes
        "/:rest...": {
          onmatch: function () {
            m.route.set($$.state.user ? "/home" : "/login", null, { replace: true });
          },
        },
      });
    },

    /**
     * Navigate to `path` (e.g. "/home"). Wrapper around m.route.set
     * so callers don't depend on Mithril directly.
     * Ref: https://mithril.js.org/route.html#mrouteset
     */
    go: function (path, opts) {
      // Guard against pre-start calls (state.js's auth bootstrap
      // runs before app.js calls start()). In that case there's
      // nothing to navigate yet — start() will pick the right
      // default route based on $$.state.user.
      if (!$$.hashRouter._started) return;
      m.route.set(path, null, opts || {});
    },

    /**
     * Current route path (e.g. "/home"). Returns "" before start().
     * Ref: https://mithril.js.org/route.html#mrouteget
     */
    current: function () {
      return $$.hashRouter._started ? m.route.get() : "";
    },
  };
})();

// REPL examples:
//   $$.hashRouter.current()              // → "/home"
//   $$.hashRouter.go("/login")           // navigate
//   $$.hashRouter.go("/home", { replace: true })  // no history entry
