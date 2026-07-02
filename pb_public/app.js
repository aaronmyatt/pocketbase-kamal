// ── App bootstrap ──
//
// Single entry point. Mithril's m.route() takes ownership of #app
// and re-renders the matching page component on every navigation,
// so we don't need a separate m.mount() call — m.route() effectively
// IS mount + a route dispatcher rolled into one.
//
// Why this file is tiny:
//   • State + actions are defined in /state.js (loaded before us).
//   • Route table + auth guards live in /shared/hashRouter.js.
//   • All we do here is kick off the router after every component
//     and every action has been registered on $$.
//
// Refs:
//   • m.route()       — https://mithril.js.org/route.html
//   • Why not m.mount — https://mithril.js.org/route.html#signature
//   • Redraw model    — https://mithril.js.org/redraw.html

// Start the router. This mounts the SPA on #app, decides the initial
// route from $$.state.user (already hydrated by state.js's auth
// bootstrap IIFE), and registers the auth guards in hashRouter.js.
$$.hashRouter.start();
