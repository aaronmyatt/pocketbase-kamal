/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  main.pb.js — primary hook entrypoint
// ─────────────────────────────────────────────────────────────────
//
//  Runtime environment
//  -------------------
//  These hooks execute inside PocketBase's embedded **Goja** JS VM, not
//  Node. That means:
//   • Most ES2020 syntax works (let/const, classes, destructuring,
//     template literals, optional chaining…).
//   • No Node stdlib — no `fs`, no `process`, no `Buffer`. Use the PB
//     `$os`, `$filesystem`, `$apis`, `$http`, `$security` globals
//     instead.
//   • `require()` is supported for relative paths inside pb_hooks/ so
//     you can split logic across files (see _lib/pipeline.js).
//   • Files matching `*.pb.js` are auto-loaded at boot. Files in
//     `_lib/` (or any path without that extension) are not auto-loaded
//     and must be `require()`d explicitly.
//   • The triple-slash `<reference path=...>` directive above is for
//     editor autocomplete only — PocketBase ignores it at runtime.
//     The referenced file is regenerated on each boot via
//     `pocketbase generate-types` (or just by running the binary).
//     Ref: https://www.typescriptlang.org/docs/handbook/triple-slash-directives.html
//
//  Refs:
//    Hooks overview   — https://pocketbase.io/docs/js-overview/
//    Routing API      — https://pocketbase.io/docs/js-routing/
//    Event hooks      — https://pocketbase.io/docs/js-event-hooks/
//    Sending mail     — https://pocketbase.io/docs/js-sending-emails/
//    JSVM reference   — https://pocketbase.io/jsvm/
//
//  Conventions used in this template
//  ---------------------------------
//   • Split feature-specific hooks into their own *.pb.js file —
//     keep this main file slim. See smtp.pb.js, otp_gate.pb.js,
//     example_pipeline.pb.js for shape.
//   • Use the Pipeline pattern (pb_hooks/_lib/pipeline.js) when a
//     hook does more than one thing.
//   • Every event hook callback MUST call `e.next()` (or return a
//     thrown error) before exiting, otherwise the request hangs.
// ─────────────────────────────────────────────────────────────────

// ── Custom route: GET /api/version ──
// `routerAdd(method, path, handler)` registers an HTTP route that
// composes with PocketBase's built-in /api/* routes. Useful for
// health probes, debug endpoints, or thin proxies.
//
// The handler receives a `RequestEvent` (here `e`) with:
//   e.request / e.response          raw HTTP objects
//   e.json(status, payload)         shortcut for JSON responses
//   e.string / e.html / e.redirect  other response helpers
//   e.requestInfo()                 normalised view of the request
// Ref: https://pocketbase.io/docs/js-routing/
// Curl:  curl https://your.domain/api/version
routerAdd("GET", "/api/version", (e) => {
  return e.json(200, {
    name: "pocketbase-template",
    // $app.version() returns the running PocketBase version string.
    // Guarded with `?` because the property name changed between
    // 0.22 and 0.23 — defensive against future renames.
    // Ref: https://pocketbase.io/jsvm/interfaces/core.App.html
    pocketbase: $app.version ? $app.version() : "unknown",
    // ISO timestamp so this endpoint doubles as a server-time probe
    // (catches host clock drift before it bites token expirations).
    // Ref: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/toISOString
    now: new Date().toISOString(),
  });
});

// ── Event hook: log every successful OTP login ──
// Demonstrates the simplest possible event hook. Replace with
// audit-log writes, anomaly detection, an "is this device new?"
// check, etc. For a richer multi-stage example see
// pb_hooks/example_pipeline.pb.js.
//
// IMPORTANT: PocketBase's event hooks are **synchronous middleware**.
// Skipping `e.next()` does NOT cancel the request gracefully — it
// just deadlocks it. Always call e.next() or throw.
// Ref: https://pocketbase.io/docs/js-event-hooks/#on-record-auth-with-otp-request
onRecordAuthWithOTPRequest((e) => {
  // e.record  → the authenticated user record (already saved)
  // e.collection → the auth collection
  // NEVER log the OTP code itself — it grants account access for the
  // duration of its TTL even after one successful use, in some races.
  console.log("[otp] login for user", e.record.id);
  // Forward control to the next handler. If you throw instead, the
  // client sees the corresponding HTTP error.
  e.next();
});