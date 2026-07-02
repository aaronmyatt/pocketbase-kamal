/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  superuser.pb.js — bootstrap the first superuser from env vars
// ─────────────────────────────────────────────────────────────────
//
//  PocketBase requires an admin (superuser) to access the admin UI
//  at /_/. By default this must be created manually within 30 minutes
//  of first boot by visiting that URL. That's a fragile step that is
//  easy to forget on a fresh deploy.
//
//  This hook automates it: if PB_SUPERUSER_EMAIL and
//  PB_SUPERUSER_PASSWORD are set AND no superuser record exists yet,
//  it creates one on boot. On every subsequent boot it's a no-op.
//
//  Set these env vars in:
//    • config/deploy.yml  (production — PB_SUPERUSER_PASSWORD goes in
//      the `secret:` block, email in `clear:`)
//    • docker-compose.yml / .env  (local dev)
//
//  Refs:
//   • onBootstrap event  — https://pocketbase.io/docs/js-event-hooks/#onbootstrap
//   • Superusers         — https://pocketbase.io/docs/collections/#superusers
//   • RecordUpsert form  — https://pocketbase.io/jsvm/classes/RecordUpsertForm.html
//   • $os.getenv         — https://pocketbase.io/jsvm/modules/_os.html
//   • $app.save()        — https://pocketbase.io/docs/js-database/#updating-records
//
//  ── Env vars consumed ──
//   PB_SUPERUSER_EMAIL      (e.g. "admin@your.domain")
//   PB_SUPERUSER_PASSWORD   (strong password — store as a secret)
// ─────────────────────────────────────────────────────────────────

onBootstrap((e) => {
  // ── IMPORTANT ──
  // Always call e.next() first inside onBootstrap. PocketBase itself
  // needs to finish initialising (DB migrations, settings load, etc.)
  // before we can safely query collections or save records.
  // Ref: https://pocketbase.io/docs/js-event-hooks/#onbootstrap
  e.next();

  // ── Read env vars ──
  // If either is missing we silently skip — the admin can still be
  // created manually via the /_/ UI, which is PocketBase's default
  // behaviour. No log message so first-run output isn't noisy.
  const email = $os.getenv("PB_SUPERUSER_EMAIL");
  const password = $os.getenv("PB_SUPERUSER_PASSWORD");
  if (!email || !password) {
    // Neither set → assume the operator plans to use the manual UI.
    // One set but not the other → a config mistake, but we don't want
    // to crash the server over it; log a hint and move on.
    if (email || password) {
      console.log(
        "[superuser] PB_SUPERUSER_EMAIL and PB_SUPERUSER_PASSWORD must both be set — skipping",
      );
    }
    return;
  }

  // ── Check if a superuser already exists ──
  // `superusers` is a built-in auth collection in PocketBase 0.22+.
  // An empty result means we're on a fresh install with no admin yet.
  // Any result means the admin was created manually (or on a previous
  // boot by this same hook) — bail out.
  // Ref: https://pocketbase.io/jsvm/classes/CoreApp.html#findFirstRecordByFilter
  let existing;
  try {
    existing = $app.findFirstRecordByFilter("superusers", "1=1");
  } catch (_err) {
    // findFirstRecordByFilter throws sql.ErrNoRows when nothing matches.
    // That's not an error from our perspective — it means "no admin".
    existing = null;
  }
  if (existing) {
    // Superuser already exists. This is the normal case on re-deploys.
    // Log at debug-ish level so it's visible in startup logs when
    // troubleshooting but isn't noise on every boot.
    console.log("[superuser] already exists — skipping bootstrap");
    return;
  }

  // ── Create the first superuser via RecordUpsertForm ──
  // Why use RecordUpsertForm instead of raw `new Record()` + `$app.save()`?
  // RecordUpsertForm handles password hashing, validation of the auth
  // collection's required fields, and the internal bookkeeping that
  // PocketBase expects (like the `tokenKey` and `passwordHash` fields).
  // A bare `$app.save()` on a new auth record would skip those steps.
  //
  // The `grantSuperuserAccess()` call elevates the form's permission
  // level so it can write system-managed fields (like the password hash)
  // that would otherwise be read-only.
  // Ref: https://pocketbase.io/jsvm/interfaces/forms.RecordUpsert.html#grantsuperuseraccess
  try {
    const collection = $app.findCollectionByNameOrId("superusers");
    const record = new Record(collection);
    const form = $app.newRecordUpsert(record);

    form.load({
      email: email,
      password: password,
      passwordConfirm: password,
    });
    form.grantSuperuserAccess();
    form.submit();

    console.log("[superuser] created:", email);
  } catch (err) {
    // If this fails (e.g. weak password, invalid email format) the
    // server still boots — the admin just needs to use the manual UI.
    // Log the error so it's discoverable.
    console.log("[superuser] failed to create:", err.message);
  }
});
