/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  Migration: sample `notes` collection (powers the realtime demo
//              in pb_public/components/Home.js)
// ─────────────────────────────────────────────────────────────────
//
//  What this is for:
//    A minimal owner-scoped collection so the bundled SPA has a real
//    PocketBase round-trip to demonstrate — create, list, delete, and
//    realtime subscribe. Delete this migration (and Home.js's usage of
//    it) once you start adding your own collections.
//
//  Shape:
//    notes
//      ├─ id          (auto)
//      ├─ created     (auto, system field)
//      ├─ updated     (auto, system field)
//      ├─ title       text, required, max 200
//      └─ user        relation → users (single, cascade delete)
//
//  Rules (echo the verified-gate convention applied to the users
//  collection in 1715000100_users_verified_gate.js):
//
//    listRule/viewRule:    only the owner, and only when verified
//    createRule:           must be authed + verified + setting
//                          themselves as the owner
//    updateRule/deleteRule: only the owner, and only when verified
//
//  Refs:
//    • Collections API   — https://pocketbase.io/docs/collections/
//    • API rules         — https://pocketbase.io/docs/api-rules-and-filters/
//    • JSVM Collection   — https://pocketbase.io/jsvm/classes/Collection.html
//    • SQLite indexes    — https://pocketbase.io/docs/collections/#indexes

migrate(
  // ── up ── create the collection
  (app) => {
    // Resolve the users collection id at migrate-time. The id is stable
    // for the lifetime of an install but is generated, so we can't
    // hard-code it.
    const users = app.findCollectionByNameOrId("users");

    const notes = new Collection({
      name: "notes",
      type: "base",

      listRule:   "user = @request.auth.id && @request.auth.verified = true",
      viewRule:   "user = @request.auth.id && @request.auth.verified = true",
      // Tightened create rule: the client must explicitly set `user` to
      // their own id. Stops a verified user from creating notes
      // attributed to someone else.
      createRule: "@request.auth.id != '' && @request.auth.verified = true && user = @request.auth.id",
      updateRule: "user = @request.auth.id && @request.auth.verified = true",
      deleteRule: "user = @request.auth.id && @request.auth.verified = true",

      fields: [
        {
          name: "title",
          type: "text",
          required: true,
          max: 200,
        },
        {
          name: "user",
          type: "relation",
          required: true,
          collectionId: users.id,
          // Wipe a user's notes when their account is deleted so we
          // never leak orphaned rows.
          // Ref: https://pocketbase.io/docs/collections/#relation
          cascadeDelete: true,
          maxSelect: 1,
        },
      ],

      // Index `user` so the per-owner list query stays fast as the
      // collection grows. The unique=false index is the default.
      // Ref: https://pocketbase.io/docs/collections/#indexes
      indexes: [
        "CREATE INDEX `idx_notes_user` ON `notes` (`user`)",
      ],
    });

    app.save(notes);
  },

  // ── down ── drop the collection
  (app) => {
    const notes = app.findCollectionByNameOrId("notes");
    app.delete(notes);
  },
);
