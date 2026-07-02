/// <reference path="../pb_data/types.d.ts" />
//
// Migration: enable OTP login on the default `users` auth collection.
//
// PocketBase ships a `users` collection out of the box; we just flip
// the `otp.enabled` flag so the JS SDK's `requestOTP` / `authWithOTP`
// methods work without anyone having to click around the admin UI.
//
// Refs:
//   OTP API           — https://pocketbase.io/docs/authentication/#authenticate-with-otp
//   JSVM migrations   — https://pocketbase.io/docs/js-migrations/
//   Collection model  — https://pocketbase.io/docs/collections/#auth-collection
//
// Notes:
//   • You still need to configure SMTP under Settings → Mail settings
//     (or via env vars) for the code to actually reach the user.
//   • Default OTP duration is 3 minutes (180s); length is 8 chars.

migrate(
  // ── up ── enable OTP
  (app) => {
    const users = app.findCollectionByNameOrId("users");

    // Some PocketBase builds expose this as `users.otp`; others as
    // `users.options.otp`. The condition below handles both shapes so
    // the migration works across the 0.22–0.28 versions.
    if (users.otp !== undefined) {
      users.otp.enabled = true;
    } else {
      users.options = users.options || {};
      users.options.otp = Object.assign(
        { enabled: true, duration: 180, length: 8 },
        users.options.otp || {},
      );
    }

    app.save(users);
  },

  // ── down ── disable OTP (used by `pocketbase migrate down`)
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    if (users.otp !== undefined) {
      users.otp.enabled = false;
    } else if (users.options && users.options.otp) {
      users.options.otp.enabled = false;
    }
    app.save(users);
  },
);
