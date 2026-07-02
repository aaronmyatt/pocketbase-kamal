// ── App state, actions, and components namespace ──
// a single $$ global with sub-buckets for state / actions / utils /
// components. Avoids module bundling and keeps the entire data flow
// readable in one file.
//
// State you might add later (toasts, modals, current route params)
// belongs under $$.state; new fetch helpers / mutations under $$.actions.
//
// REPL examples:
//   $$.state.user                                 // current auth record (or null)
//   $$.actions.logout()
//   $$.actions.requestOtp("you@example.com").then(console.log)

globalThis.$$ = {
  state: {
    // ── Auth ──
    // Mirrors $$.pb.authStore so components can read a single source of
    // truth via Mithril's redraw cycle. Updated by the authStore.onChange
    // listener installed below.
    user: null,           // the authenticated record (users collection) or null
    authReady: false,     // becomes true after the first authStore sync runs

    // ── OTP login flow ──
    // The OTP flow is a two-request handshake:
    //   1. requestOTP({email})        → returns { otpId }
    //   2. authWithOTP(otpId, code)   → returns AuthRecord
    // Ref: https://pocketbase.io/docs/authentication/#authenticate-with-otp
    otpEmail: "",         // controlled input value
    otpCode: "",          // controlled input value
    otpId: null,          // populated after step 1, consumed in step 2
    otpStep: "email",     // "email" → "code" → (transition to home)
    otpSending: false,    // request in flight (disables submit button)
    otpError: null,       // last error message to surface in the UI
    otpCooldownUntil: 0,  // epoch ms — disable "Resend" until this time

    // ── Notes (sample collection / realtime demo) ──
    // Backed by the `notes` collection created in
    // pb_migrations/1715000200_notes_collection.js. Drives Home.js.
    // Delete these once you've replaced the demo with your real domain.
    notes: [],            // current user's notes, most recent first
    notesLoading: false,  // initial fetch in flight
    notesError: null,     // last error to surface inline
    newNoteTitle: "",     // controlled input for the create form
    notesUnsub: null,     // realtime unsubscribe fn; set by subscribeNotes
  },

  actions: {},
  utils: {},
  components: {},
};

// ── Auth bootstrap ──
// $$.pb.authStore is reactive: register a single listener that copies the
// current record into $$.state and triggers a Mithril redraw. We also
// hydrate once eagerly so $$.state.user reflects any token persisted in
// localStorage from a previous session.
//
// IMPORTANT: the SDK's default LocalAuthStore stores the JWT plus the
// last-known record snapshot. The snapshot is NOT refreshed against
// the server until the next API call or an explicit
// `pb.collection("users").authRefresh()`. If you need server-side
// truth on every page load, call authRefresh() in app.js after this
// bootstrap and gate the UI on its completion.
// Ref: https://github.com/pocketbase/js-sdk#authstore
// Ref: https://github.com/pocketbase/js-sdk#authrefresh
//
// NOTE: the actual bootstrap IIFE lives at the BOTTOM of this file —
// it has to run after every $$.actions.* has been defined, otherwise
// the initial `sync()` call would reach for resolveRoute / logout /
// unsubscribeNotes before they exist.

// ── Route resolution ──
// Auth-state transitions (login completes, user logs out, token expires)
// need to bounce the user between /home and /login. The route table
// itself owns the "deep-link to the wrong place" case via per-route
// onmatch guards in shared/hashRouter.js — this function only handles
// the in-session transitions triggered by authStore.onChange (see the
// sync() IIFE at the bottom of this file).
//
// We use $$.hashRouter.go() rather than m.route.set() directly so
// callers stay decoupled from Mithril; the wrapper also no-ops safely
// if it's called before $$.hashRouter.start() has run, which matters
// because authStore's initial sync fires during script load.
$$.actions.resolveRoute = function () {
  const current = $$.hashRouter.current(); // "" before start()

  if (!$$.state.user) {
    if (current !== "/login") $$.hashRouter.go("/login", { replace: true });
    return;
  }
  if (current === "/login" || current === "" || current === "/") {
    $$.hashRouter.go("/home", { replace: true });
  }
};

// ── OTP: step 1 — request an OTP for an email ──
// PocketBase emails a one-time code to the user and returns an opaque
// `otpId` we must echo back in step 2 alongside the user-entered code.
// The email template is configured in the admin UI under:
//   Settings → Mail templates → OTP login
// Ref: https://pocketbase.io/docs/authentication/#authenticate-with-otp
// Ref: https://github.com/pocketbase/js-sdk#-authentication
//
// Auto-register-then-OTP: PocketBase's `requestOTP` doesn't create
// users — it fails with "missing or invalid users OTP auth record"
// for unknown emails. The pipeline transparently bridges that gap by
// creating the user (with a random password the human never sees)
// when the first OTP request fails for that specific reason.
//
// @param {string} email
// @return {Promise<object>} resolved when the pipeline finishes;
//   surface success/failure via $$.state.otp* state, not the return value.
$$.actions.requestOtp = function (email) {
  return $$.pipelines.requestOtp({ email: email });
};

// ── OTP: step 2 — verify the code and complete login ──
// On success the SDK stores the auth token + record in localStorage and
// the authStore.onChange listener above flips $$.state.user, which in
// turn re-routes the user to /#/home.
//
// @param {string} code  the 6-8 digit code from the user's email
$$.actions.verifyOtp = function (code) {
  if (!$$.state.otpId) {
    $$.state.otpError = "Missing OTP session — request a new code.";
    return Promise.resolve();
  }
  $$.state.otpSending = true;
  $$.state.otpError = null;
  m.redraw();

  return $$.pb.collection("users")
    .authWithOTP($$.state.otpId, code)
    .then(function (auth) {
      // authStore.onChange fires synchronously inside the SDK, so by the
      // time we get here $$.state.user is already populated.
      $$.state.otpSending = false;
      $$.state.otpCode = "";
      $$.state.otpId = null;
      $$.state.otpStep = "email";
      m.redraw();
      return auth;
    })
    .catch(function (err) {
      $$.state.otpSending = false;
      $$.state.otpError = (err && err.response && err.response.message) ||
        err.message || "Invalid or expired code";
      m.redraw();
      throw err;
    });
};

// ── Log out ──
// Clears the stored token; authStore.onChange triggers the route
// resolution which sends the user back to /#/login. Also tears down
// the realtime subscription so we don't leak an open EventSource for
// a logged-out user.
$$.actions.logout = function () {
  $$.actions.unsubscribeNotes();
  $$.state.notes = [];
  $$.pb.authStore.clear();
};

// ── Reset OTP flow ──
// Used by the "use a different email" affordance on the code-entry step.
$$.actions.resetOtp = function () {
  $$.state.otpStep = "email";
  $$.state.otpCode = "";
  $$.state.otpId = null;
  $$.state.otpError = null;
};

// ─────────────────────────────────────────────────────────────────
//  Notes (sample collection / realtime demo)
// ─────────────────────────────────────────────────────────────────
//
//  This block backs the sample UI in components/Home.js. It exercises
//  the three things every PocketBase app eventually needs:
//
//    1. List records scoped to the current user (rules + a filter)
//    2. Create / delete records
//    3. Subscribe to realtime updates so other tabs / devices stay
//       in sync without manual refresh
//
//  Refs:
//   • REST records  — https://pocketbase.io/docs/api-records/
//   • Realtime API  — https://pocketbase.io/docs/api-realtime/
//   • JS SDK subs   — https://github.com/pocketbase/js-sdk#realtime-subscriptions

// ── loadNotes / createNote ──
// Thin wrappers that delegate to the named pipelines in
// shared/pipelines.js. Each pipeline composes small, named stages
// (auth check → validate → call API → commit to state) which is the
// preferred extension pattern for this template — see the README's
// "Pipelines" section and shared/pipelines.js for the rationale.
$$.actions.loadNotes = function () {
  return $$.pipelines.loadNotes({});
};

$$.actions.createNote = function (title) {
  return $$.pipelines.createNote({ title: title });
};

// ── deleteNote ──
// Realtime handles the list removal; we just fire-and-forget the API
// call and surface any error inline.
$$.actions.deleteNote = function (id) {
  if (!id) return Promise.resolve();
  return $$.pb.collection("notes").delete(id).catch(function (err) {
    $$.state.notesError = (err && err.response && err.response.message) ||
      err.message || "Failed to delete note";
    m.redraw();
  });
};

// ── subscribeNotes ──
// Opens a single SSE stream (PocketBase multiplexes all collection
// subscriptions over /api/realtime). Idempotent: bails if a
// subscription is already active for this session.
//
// The "*" topic emits create/update/delete events for every record in
// the collection the auth token is allowed to see — PocketBase v0.22+
// applies the collection's read rules on the server side, so we don't
// need to filter client-side for correctness, only for clarity.
//
// Returns nothing; cleanup is via $$.actions.unsubscribeNotes().
$$.actions.subscribeNotes = function () {
  if (!$$.state.user || $$.state.notesUnsub) return;

  // $$.pb.collection().subscribe returns a Promise resolving to an
  // `UnsubscribeFunc`. Stash it so the matching unsubscribe call can
  // tear it down even if the user logs out mid-subscribe.
  // Ref: https://github.com/pocketbase/js-sdk#realtime-subscriptions
  $$.pb.collection("notes").subscribe("*", function (e) {
    // e.action is "create" | "update" | "delete"
    // e.record is the changed record
    const action = e.action;
    const rec = e.record;

    if (action === "create") {
      // Avoid duplicates if a previous list/create raced ahead.
      if (!$$.state.notes.some(function (n) { return n.id === rec.id; })) {
        $$.state.notes = [rec].concat($$.state.notes);
      }
    } else if (action === "update") {
      $$.state.notes = $$.state.notes.map(function (n) {
        return n.id === rec.id ? rec : n;
      });
    } else if (action === "delete") {
      $$.state.notes = $$.state.notes.filter(function (n) {
        return n.id !== rec.id;
      });
    }
    m.redraw();
  }).then(function (unsubscribe) {
    $$.state.notesUnsub = unsubscribe;
  }).catch(function (err) {
    // Realtime is best-effort — if the stream fails we still have the
    // initial list. Log so it's visible during dev.
    console.warn("[notes] realtime subscribe failed:", err);
  });
};

// ── unsubscribeNotes ──
// Closes the realtime stream. Called on logout and on Home unmount so
// we don't keep an EventSource pointing at a stale auth token.
$$.actions.unsubscribeNotes = function () {
  if (typeof $$.state.notesUnsub === "function") {
    try { $$.state.notesUnsub(); } catch (_e) { /* already closed */ }
  }
  $$.state.notesUnsub = null;
};

// ─────────────────────────────────────────────────────────────────
//  Auth bootstrap — MUST stay at the bottom of this file
// ─────────────────────────────────────────────────────────────────
//
//  `sync()` reaches into $$.actions.resolveRoute (and indirectly
//  logout → unsubscribeNotes), so it can only run after every
//  $$.actions.* has been defined above. Moving this block up causes
//  a "$$.actions.resolveRoute is not a function" at script load.
//  Ref: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/function#hoisting
//       (function declarations are hoisted; property assignments
//        like $$.actions.foo = function () {} are NOT)
(function () {
  function sync() {
    const store = $$.pb.authStore;
    $$.state.user = store.isValid ? store.record : null;
    $$.state.authReady = true;
    // Recompute the page whenever auth changes — a logout should bounce
    // the user back to /#/login, a successful login should land on /#/home.
    $$.actions.resolveRoute();
    m.redraw();
  }
  // initial sync (synchronous — reads localStorage)
  sync();
  // onChange returns an unsubscribe function; we keep the subscription for
  // the lifetime of the page so we don't need to store it.
  $$.pb.authStore.onChange(sync);
})();
