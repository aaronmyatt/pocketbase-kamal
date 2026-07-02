// ─────────────────────────────────────────────────────────────────
//  shared/pipelines.js — reusable, named pipelines for the SPA
// ─────────────────────────────────────────────────────────────────
//
//  PREFERRED EXTENSION PATTERN
//  ---------------------------
//  When you add new features to this template, the recommended shape
//  is a pipeline of small, named stages. Pipelines:
//
//   • Make each step in a flow independently inspectable.
//   • Let you reorder, branch, or skip stages with one-line edits.
//   • Force a uniform "input object" contract so refactors don't
//     ripple through five layers of arguments.
//   • Co-operate cleanly with `$p` (RFC 6901 JSON Pointers) for
//     reading / writing nested paths in the input — see
//     shared/jsonpointer.js.
//
//  This file holds the pipelines used by state.js. Add your own here
//  rather than scattering Promise chains across components.
//
//  Refs:
//   • Pipeline runner — shared/pipeline.js
//   • Pointers ($p)   — shared/jsonpointer.js
//   • Source repo     — https://github.com/aaronmyatt/pdPipe
//
//  CONVENTIONS
//  -----------
//   • Every pipeline takes a single `input` object and returns it
//     (or a Promise of it). Stages mutate fields on that object via
//     `$p.set` and read via `$p.get` so a casual reader can spot
//     exactly which paths each stage touches.
//   • Errors are accumulated under `/errors` (an array of {stage, error})
//     rather than thrown — downstream stages can decide whether to
//     continue or short-circuit. This mirrors the convention from the
//     pdPipe ecosystem.
//   • `$$.pipelines.run(name, input)` is the canonical entry point so
//     telemetry / tracing hooks can wrap one call site if you ever
//     add them.
//
//  REPL examples (paste into devtools while logged in):
  //    await $$.pipelines.createNote({ title: "from console" })
  //    await $$.pipelines.loadNotes({})

(function () {
  globalThis.$$ = globalThis.$$ || {};
  $$.pipelines = $$.pipelines || {};

  // ── Shared helper: appendError ──
  // Pushes a structured error into the input under `/errors` without
  // clobbering an existing array. Stages use this instead of `throw`
  // so the pipeline can keep running (or report all failures at once)
  // when that makes sense.
  function appendError(input, stage, error) {
    var existing = $p.get(input, "/errors") || [];
    existing.push({
      stage: stage,
      message: (error && error.message) || String(error),
      // Server-side PocketBase errors expose `.response.message` and
      // `.response.data` — capture both for surfaced diagnostics.
      response: error && error.response ? error.response : null,
    });
    $p.set(input, "/errors", existing);
    return input;
  }

  // ── Shared stage: requireAuth ──
  // Refuses to continue when no user is signed in. Most app flows
  // start with this guard, so we factor it out.
  function requireAuth(input) {
    var user = $p.get(input, "/user") || $$.state.user;
    if (!user) return appendError(input, "requireAuth", new Error("Not signed in"));
    $p.set(input, "/user", user);
    return input;
  }

  // ── Shared helper: errorMessage ──
  // PocketBase's JS SDK packs error detail into err.response.{message,
  // data.error,…} — exact key varies by PB version and endpoint. Walk
  // the likely paths and return the most specific string available.
  // Ref: https://github.com/pocketbase/js-sdk#error-handling
  function errorMessage(err) {
    if (!err) return "";
    var r = err.response;
    if (r) {
      if (typeof r === "string") return r;
      if (r.message) return r.message;
      if (r.data && r.data.error) return r.data.error;
    }
    return err.message || "";
  }

  // ── Shared helper: randomPassword ──
  // Auth collections require a password even when the only login path
  // is OTP. Generate a strong random one the user never sees — OTP is
  // proof-of-ownership and the verified-gate migration stops the
  // unverified row from doing anything until OTP completes.
  // Ref: https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues
  function randomPassword() {
    var buf = new Uint8Array(32);
    crypto.getRandomValues(buf);
    return Array.from(buf, function (b) {
      return b.toString(16).padStart(2, "0");
    }).join("");
  }

  // ── requestOtp ─────────────────────────────────────────────────
  // Stages:
  //   1. setSending             — flip UI flags
  //   2. ensureUserExists       — POST /users/records with a random
  //                                password. Ignore "email already
  //                                exists" 400; surface any other error.
  //   3. tryRequestOtp          — call PB requestOTP unconditionally
  //   4. commit                 — translate /otp/{result,error} into the
  //                                $$.state.otp* fields the Login view binds to
  //
  //  WHY CREATE FIRST (not "try OTP, then auto-register on 400")?
  //  PocketBase 0.22+ ships with anti-enumeration on `/request-otp`:
  //  the endpoint returns a 200 with a fake `otpId` for unknown
  //  emails so attackers can't probe "is X registered here?". The
  //  real "missing or invalid users OTP auth record" message only
  //  appears in the server log — the SDK never sees an error. So the
  //  detect-then-register approach silently no-ops.
  //
  //  Instead: always attempt registration. If the row exists PB returns
  //  a 400 with `data.email.code === "validation_not_unique"` which
  //  we swallow. Any OTHER 400 (invalid email shape, hook-gate reject,
  //  weak-password rule, …) propagates so the user sees a real error.
  //
  //  Cost: one extra POST per OTP request for already-known users.
  //  Worth it for the "OTP works on first try" UX.
  //
  //  Refs:
  //   • OTP auth                — https://pocketbase.io/docs/authentication/#authenticate-with-otp
  //   • Anti-enumeration policy — https://pocketbase.io/docs/api-records/#request-otp
  //   • Validation error shape  — https://github.com/pocketbase/js-sdk#error-handling
  //   • Verified gate           — pb_migrations/1715000100_users_verified_gate.js
  $$.pipelines.requestOtp = function (input) {
    return new $$.Pipeline()
      .pipe(function setSending(i) {
        $$.state.otpSending = true;
        $$.state.otpError = null;
        m.redraw();
        return i;
      })
      .pipe(function ensureUserExists(i) {
        var email = $p.get(i, "/email");
        if (!email) {
          $p.set(i, "/otp/error", new Error("Email required"));
          return i;
        }
        var password = randomPassword();
        return $$.pb.collection("users").create({
          email: email,
          password: password,
          passwordConfirm: password,
        }).then(function (record) {
          // Brand new row — record this so the UI can show a "we just
          // created your account" toast if it wants to.
          $p.set(i, "/otp/autoRegistered", true);
          $p.set(i, "/otp/createdUserId", record.id);
          return i;
        }).catch(function (err) {
          // ── Swallow "email already exists" ──
          // PB returns 400 with:
          //   data: { email: { code: "validation_not_unique", … } }
          // for a duplicate email. That's the expected case on the
          // 2nd+ OTP request for the same address — proceed to the
          // OTP step. Anything else is real and should surface.
          let emailErr = $p.get(err, "/response/data/email");
          let isDuplicate = $p.get(emailErr, "/code") === "validation_not_unique";
          if (isDuplicate) return i;
          $p.set(i, "/otp/error", err);
          return i;
        });
      })
      .pipe(function tryRequestOtp(i) {
        if ($p.get(i, "/otp/error")) return i; // upstream failed; skip

        let email = $p.get(i, "/email");
        return $$.pb.collection("users").requestOTP(email)
          .then(function (res) { $p.set(i, "/otp/result", res); return i; })
          .catch(function (err) { $p.set(i, "/otp/error", err);  return i; });
      })
      .pipe(function commit(i) {
        $$.state.otpSending = false;
        let err = $p.get(i, "/otp/error");
        let result = $p.get(i, "/otp/result");

        if (err) {
          $$.state.otpError = errorMessage(err) || "Could not send OTP";
        } else if (result) {
          $$.state.otpId = result.otpId;
          $$.state.otpStep = "code";
          // 30s "Resend" cooldown — matches PB's default per-collection
          // OTP throttle. Tighten if you've changed the server setting.
          $$.state.otpCooldownUntil = Date.now() + 30_000;
        }
        m.redraw();
        return i;
      })
      .process(input || {});
  };

  // ── createNote ─────────────────────────────────────────────────
  // Stages:
  //   1. requireAuth          — abort if no user
  //   2. validate             — trim + non-empty check on /title
  //   3. callApi              — POST through the PocketBase SDK
  //   4. clearForm            — reset the controlled input
  // Realtime delivers the inserted record into $$.state.notes — we
  // deliberately don't append optimistically (see state.js header).
  $$.pipelines.createNote = function (input) {
    return new $$.Pipeline()
      .pipe(requireAuth)
      .pipe(function validate(i) {
        // Read title via pointer so any caller can pass the field on
        // any path — { title } here, but also { form: { title } } if
        // a wrapper pipeline reshapes the input.
        let title = ($p.get(i, "/title") || "").trim();
        if (!title) return appendError(i, "validate", new Error("Title required"));
        $p.set(i, "/title", title);
        return i;
      })
      .pipe(function callApi(i) {
        if (($p.get(i, "/errors") || []).length) return i;
        return $$.pb.collection("notes").create({
          title: $p.get(i, "/title"),
          user:  $p.get(i, "/user/id"),
        }).then(function (record) {
          $p.set(i, "/result/record", record);
          return i;
        }).catch(function (err) {
          return appendError(i, "callApi", err);
        });
      })
      .pipe(function clearForm(i) {
        // Only clear the input on success so the user can fix typos
        // after a validation error without retyping.
        if ((($p.get(i, "/errors") || []).length) === 0) {
          $$.state.newNoteTitle = "";
        }
        return i;
      })
      .process(input || {});
  };

  // ── loadNotes ─────────────────────────────────────────────────
  // Stages:
  //   1. requireAuth
  //   2. setLoading          — flip the UI flag
  //   3. fetch               — getFullList scoped to the current user
  //   4. commit              — write into $$.state.notes
  //   5. unsetLoading        — always, even on error
  $$.pipelines.loadNotes = function (input) {
    return new $$.Pipeline()
      .pipe(requireAuth)
      .pipe(function setLoading(i) {
        $$.state.notesLoading = true;
        $$.state.notesError = null;
        m.redraw();
        return i;
      })
      .pipe(function fetch(i) {
        if (($p.get(i, "/errors") || []).length) return i;
        let userId = $p.get(i, "/user/id");
        return $$.pb.collection("notes").getFullList({
          filter: `user = "${userId}"`,
          sort:   "-created",
        }).then(function (records) {
          $p.set(i, "/result/records", records);
          return i;
        }).catch(function (err) {
          return appendError(i, "fetch", err);
        });
      })
      .pipe(function commit(i) {
        let records = $p.get(i, "/result/records");
        if (records) $$.state.notes = records;

        let firstErr = ($p.get(i, "/errors") || [])[0];
        if (firstErr) {
          $$.state.notesError = $p.get(firstErr, "/response/message") || $p.get(firstErr, "/message") || "Could not load notes";
        }
        return i;
      })
      .pipe(function unsetLoading(i) {
        $$.state.notesLoading = false;
        m.redraw();
        return i;
      })
      .process(input || {});
  };

  // ── run(name, input) — single entry point ──
  // Convenience wrapper so callers don't need to remember the exact
  // function path. Useful if you later want to add telemetry, dev-mode
  // tracing, or a uniform error sink — change this one function and
  // every pipeline call gets the new behaviour.
  $$.pipelines.run = function (name, input) {
    let fn = $$.pipelines[name];
    if (typeof fn !== "function") {
      return Promise.reject(new Error("Unknown pipeline: " + name));
    }
    return fn(input);
  };
})();
