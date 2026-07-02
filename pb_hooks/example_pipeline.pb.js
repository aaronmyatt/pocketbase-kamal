/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  example_pipeline.pb.js — demonstration of the Pipeline pattern
// ─────────────────────────────────────────────────────────────────
//
//  STATUS: INACTIVE BY DEFAULT.
//  Set PB_DEMO_PIPELINE=1 (locally or in config/deploy.yml) to activate.
//
//  WHY THIS FILE EXISTS
//  --------------------
//  Pipelines are this template's preferred medium for extending hooks
//  and frontend logic. A pipeline composes small, named stages over a
//  single input object — each stage reads / writes paths via `$p`
//  (JSON Pointers) so the input contract stays explicit and the order
//  of operations is one-line-editable.
//
//  This file demonstrates the shape using the post-OTP-auth hook:
//  the inline body from main.pb.js becomes a 3-stage pipeline whose
//  stages are individually testable and re-orderable. Use this as the
//  template for your own hooks.
//
//  Refs:
//   • Pipeline runner  — pb_hooks/_lib/pipeline.js
//   • Pointers ($p)    — pb_hooks/_lib/jsonpointer.js
//   • Source repo      — https://github.com/aaronmyatt/pdPipe
//   • JSVM event hooks — https://pocketbase.io/docs/js-event-hooks/
//
//  CONVENTIONS (mirror of the SPA's shared/pipelines.js)
//  -----------------------------------------------------
//   • Stages take a single input object and return it (or a Promise).
//   • Stages collect failures under `/errors` (an array) via $p.set,
//     rather than throwing — so a multi-stage flow can keep going (or
//     short-circuit explicitly) instead of aborting on the first hiccup.
//   • Side effects are described in the stage name + comment so the
//     pipeline reads as a sequence of business steps.

const Pipeline = require(`${__hooks}/_lib/pipeline.js`);
const $p       = require(`${__hooks}/_lib/jsonpointer.js`);

// ── Stage helpers ────────────────────────────────────────────────
// Each stage is a tiny named function. Promote them to module-level
// so they're easy to unit test in isolation (`Pipeline.process` is
// itself a 1-arg, 1-return shape).

function appendError(input, stage, error) {
  // Mirrors the SPA's appendError so input-shape conventions match
  // between the two runtimes. Easier to copy-paste pipelines between.
  const errors = $p.get(input, "/errors") || [];
  errors.push({
    stage: stage,
    message: (error && error.message) || String(error),
  });
  $p.set(input, "/errors", errors);
  return input;
}

/**
 * Log the OTP login in an append-only audit trail. Avoid logging the
 * code itself — only stable record metadata.
 */
function logAuth(input) {
  try {
    const userId = $p.get(input, "/user/id");
    const email  = $p.get(input, "/user/email");
    console.log(`[example_pipeline] auth ok user=${userId} email=${email}`);
  } catch (err) {
    return appendError(input, "logAuth", err);
  }
  return input;
}

/**
 * Stamp `/lastSeenAt` on the record (requires a `lastSeenAt` text
 * field on the users collection — adjust to suit your schema).
 *
 * Demonstrates writing back to a PocketBase record from inside a
 * pipeline. The user record was already saved by PB to log them in;
 * this is an extra update fired from within our hook.
 */
function updateLastSeen(input) {
  try {
    const user = $p.get(input, "/user");
    if (!user) return input;
    // Only flip the field if it actually exists in the collection;
    // otherwise PB will throw. This makes the stage safe to enable
    // before you add the field to your schema.
    if (typeof user.get === "function" && user.get("lastSeenAt") !== undefined) {
      user.set("lastSeenAt", new Date().toISOString());
      $app.save(user);
      $p.set(input, "/lastSeenAt", user.get("lastSeenAt"));
    }
  } catch (err) {
    return appendError(input, "updateLastSeen", err);
  }
  return input;
}

/**
 * If the previous stages decided this is the user's first OTP login
 * (created and updated timestamps within a few seconds), emit a
 * welcome event. Real implementations would enqueue a job or write
 * an audit record here — we just log so the demo stays self-contained.
 */
function welcomeIfFirstLogin(input) {
  try {
    const user = $p.get(input, "/user");
    if (!user || typeof user.get !== "function") return input;
    const created = new Date(user.get("created")).getTime();
    const now = Date.now();
    if (now - created < 30_000) {
      console.log(`[example_pipeline] welcome user=${user.id}`);
      $p.set(input, "/welcome/sent", true);
    }
  } catch (err) {
    return appendError(input, "welcomeIfFirstLogin", err);
  }
  return input;
}

// ── Hook registration ────────────────────────────────────────────
// Guarded by an env var so this demo doesn't fire alongside the
// real hook in main.pb.js. Flip the env var on per-environment in
// config/deploy.yml's `env.clear` block.
if ($os.getenv("PB_DEMO_PIPELINE") === "1") {
  onRecordAuthWithOTPRequest((e) => {
    if (e.collection.name !== "users") return e.next();

    // Build the pipeline once per request. Two reasons:
    //   1. Stage list might evolve (feature flags, A/B branches).
    //   2. defaultArgs can be derived from the event (e.g. request id).
    const pipeline = new Pipeline()
      .pipe(logAuth)
      .pipe(updateLastSeen)
      .pipe(welcomeIfFirstLogin);

    // Fire-and-forget — we don't want post-auth side effects to delay
    // the response to the client. Surface any pipeline-level errors in
    // the server log so they're discoverable during dev.
    pipeline
      .process({ user: e.record, requestedAt: new Date().toISOString() })
      .then((output) => {
        const errors = $p.get(output, "/errors") || [];
        if (errors.length) {
          console.log("[example_pipeline] stage errors:", JSON.stringify(errors));
        }
      })
      .catch((err) => console.log("[example_pipeline] failed:", err.message));

    e.next();
  });
} else {
  // Tiny breadcrumb so the file shows up in startup logs but is
  // obviously inert. Helps the next reader find it.
  console.log("[example_pipeline] inactive (set PB_DEMO_PIPELINE=1 to enable)");
}
