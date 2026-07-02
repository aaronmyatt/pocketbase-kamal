// ── PocketBase client singleton ──
// Creates a single `PocketBase` instance the rest of the app talks to.
// The SDK reads/writes the auth token in localStorage automatically, so
// auth survives reloads with no extra plumbing.
//
// We point the SDK at the SAME origin the SPA was loaded from, which is
// always correct in this template (the SPA is served by PocketBase
// itself from pb_public/). For local dev against a remote API, change
// the URL to e.g. "http://127.0.0.1:8090".
//
// Refs:
//   SDK              – https://github.com/pocketbase/js-sdk
//   Auth store       – https://github.com/pocketbase/js-sdk#authstore
//   OTP API          – https://pocketbase.io/docs/authentication/#authenticate-with-otp
//
// REPL examples (paste into devtools console):
//   $$.pb.authStore.isValid                       // true if logged in
//   await $$.pb.collection("users").requestOTP({email: "you@example.com"})
//   $$.pb.authStore.clear()                       // log out

(function () {
  globalThis.$$ = globalThis.$$ || {};

  // ── Resolve the API base URL ──
  // Same-origin in production; allow overriding via a global so a separate
  // dev page (e.g. webpack-dev-server) can target a remote PB instance.
  //   window.PB_URL = "http://127.0.0.1:8090";
  const baseUrl = globalThis.PB_URL || globalThis.location.origin;

  // ── Construct the client ──
  // `PocketBase` is the UMD global exposed by /dist/pocketbase.umd.js.
  // The default LocalAuthStore persists `pb_auth` in localStorage.
  // Ref: https://github.com/pocketbase/js-sdk#authstore
  const pb = new globalThis.PocketBase(baseUrl);

  // Expose on the shared namespace so state.js / components / devtools
  // can all reach the same instance.
  globalThis.$$.pb = pb;
})();
