// Home — sample authenticated view that doubles as a realtime demo.
//
// Backed by the `notes` collection (see pb_migrations/1715000200_*.js)
// and the actions in state.js. Demonstrates the three patterns every
// PocketBase SPA needs:
//
//   1. Fetch on mount, scoped to the current user via a server filter.
//   2. Create + delete records via the JS SDK.
//   3. Subscribe to realtime events so other tabs / devices reflect
//      changes instantly (no manual refresh).
//
//  Delete this file (and the migration / state) once you have your own
//  domain UI to put here.
//
//  Mithril lifecycle quick reference
//  ----------------------------------
//   oninit       — before first render; component instance just made
//   oncreate     — once, after DOM is in document — used here
//   onbeforeupdate / onupdate  — fires on every diff cycle
//   onremove     — once, just before DOM removal — used here
//   onbeforeremove — async cleanup hook (return a promise to delay
//                    DOM removal, e.g. for an exit animation)
//  Ref: https://mithril.js.org/lifecycle-methods.html
//
//  Refs:
//   • Mithril lifecycle    — https://mithril.js.org/lifecycle-methods.html
//   • PocketBase realtime  — https://pocketbase.io/docs/api-realtime/
//   • SSE under the hood   — https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events
$$.components.Home = {
  // ── oncreate ──
  // Mithril calls this once after the component's DOM is in the
  // document. The matching teardown hook is `onremove`. We:
  //   • fire the initial list fetch
  //   • open the SSE subscription
  // Both are idempotent so reloading / re-navigating to Home is safe.
  oncreate: function () {
    $$.actions.loadNotes();
    $$.actions.subscribeNotes();
  },

  // ── onremove ──
  // Tear down the realtime stream when the user navigates away or logs
  // out. Without this we'd leak an EventSource per remount.
  onremove: function () {
    $$.actions.unsubscribeNotes();
  },

  view: function () {
    const user = $$.state.user;
    if (!user) return null; // route guard runs in state.js; belt-and-braces

    return m("div.card.home-user-card", [
      m("span.otp-step", "Signed in"),
      m("h2", "Your notes"),
      m("p.muted", [
        "Signed in as ",
        m("strong", user.email),
        ". Notes are owner-scoped and update in realtime — open this ",
        "page in a second tab to see it.",
      ]),

      // ── Create form ──
      m("form.field", {
        onsubmit: function (e) {
          e.preventDefault();
          $$.actions.createNote($$.state.newNoteTitle);
        },
      }, [
        m("label", { for: "new-note" }, "New note"),
        m("div", { style: "display:flex; gap: var(--size-2);" }, [
          m("input", {
            id: "new-note",
            type: "text",
            placeholder: "What's on your mind?",
            value: $$.state.newNoteTitle,
            oninput: function (e) { $$.state.newNoteTitle = e.target.value; },
            style: "flex:1;",
            maxlength: 200,
            required: true,
          }),
          m("button.btn-primary", {
            type: "submit",
            disabled: !$$.state.newNoteTitle.trim(),
          }, "Add"),
        ]),
      ]),

      $$.state.notesError && m("p.error", $$.state.notesError),

      // ── List ──
      $$.state.notesLoading
        ? m("p.muted", "Loading\u2026")
        : $$.state.notes.length === 0
          ? m("p.muted", "No notes yet — create one above.")
          : m("ul.notes-list", $$.state.notes.map(function (note) {
            // Keyed children so Mithril can patch list mutations
            // efficiently (and so the input focus doesn't jump when
            // realtime events reorder the list).
            // Ref: https://mithril.js.org/keys.html
            return m("li.note-row", { key: note.id }, [
              m("span.note-title", note.title),
              m("button.note-delete", {
                title: "Delete",
                onclick: function () { $$.actions.deleteNote(note.id); },
              }, "\u2715"),
            ]);
          })),

      m("p.muted", { style: "margin-block-start: var(--size-3);" }, [
        "Edit ",
        m("code", "pb_public/components/Home.js"),
        " and ",
        m("code", "pb_migrations/1715000200_notes_collection.js"),
        " to start building your own UI.",
      ]),
    ]);
  },
};
