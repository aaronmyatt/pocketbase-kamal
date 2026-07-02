/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  Migration: require `verified = true` on the users collection
// ─────────────────────────────────────────────────────────────────
//
//  PocketBase's default `users` rules only check "is this the owner?"
//  — `@request.auth.id = id` — without considering whether the email
//  has been verified. That means a freshly self-registered (but
//  un-verified) account can immediately read / update its own record.
//
//  This template prefers a stricter default: an OTP-confirmed email
//  is the proof-of-life that unlocks self-access. PocketBase flips
//  `verified = true` automatically after a successful `authWithOTP`
//  call, so the only UX cost to the user is completing the OTP they
//  already had to do to log in.
//
//  Rules applied (each is "self + verified"):
//    listRule   – can only list themselves                 + must be verified
//    viewRule   – can only view themselves                 + must be verified
//    updateRule – can only update themselves               + must be verified
//    deleteRule – can only delete themselves               + must be verified
//
//  Rules deliberately NOT changed:
//    createRule – left open (empty string) so the SPA's "request OTP"
//                 flow can lazily create a user record. The OTP step
//                 then proves ownership before any read access is
//                 granted by the rules above.
//
//  Pattern for new collections you add later:
//    Anywhere you want "must be a confirmed human", combine your normal
//    rule with `@request.auth.verified = true`, e.g.:
//        listRule:   "@request.auth.id != '' && @request.auth.verified = true"
//        createRule: "@request.auth.id != '' && @request.auth.verified = true"
//
//  Refs:
//    • API rules        — https://pocketbase.io/docs/api-rules-and-filters/
//    • Auth records     — https://pocketbase.io/docs/authentication/
//    • JSVM migrations  — https://pocketbase.io/docs/js-migrations/

migrate(
  // ── up ── tighten rules
  (app) => {
    const users = app.findCollectionByNameOrId("users");

    // "owner of this row AND email-verified"
    const rule = "@request.auth.id = id && verified = true";

    users.listRule   = rule;
    users.viewRule   = rule;
    users.updateRule = rule;
    users.deleteRule = rule;
    // createRule intentionally left as-is (default: open). See header.

    app.save(users);
  },

  // ── down ── revert to stock self-only rules (no verified check)
  (app) => {
    const users = app.findCollectionByNameOrId("users");

    const rule = "@request.auth.id = id";
    users.listRule   = rule;
    users.viewRule   = rule;
    users.updateRule = rule;
    users.deleteRule = rule;

    app.save(users);
  },
);
