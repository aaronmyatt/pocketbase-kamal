// ─────────────────────────────────────────────────────────────────
//  shared/jsonpointer.js — RFC 6901 JSON Pointer get/set (vendored)
// ─────────────────────────────────────────────────────────────────
//
//  Source: https://github.com/janl/node-jsonpointer (unchanged logic;
//          repackaged as a browser IIFE exposing `globalThis.$p`).
//  Spec  : https://datatracker.ietf.org/doc/html/rfc6901
//
//  Why bundle this?
//    Our preferred extension medium is pipelines (shared/pipeline.js).
//    A pipeline threads a single input object through every stage, so
//    stages frequently need to read / write nested paths inside that
//    object without typing `input.a && input.a.b && input.a.b.c`. A
//    JSON Pointer is a string like `/a/b/c` that addresses any node
//    in a JSON tree — short, declarative, and copy-paste-able from
//    request/response bodies.
//
//  Conventions used everywhere in this template:
//    $p.get(obj, "/path/to/field")            // read; undefined if missing
//    $p.set(obj, "/path/to/field", value)     // write; auto-creates ancestors
//    $p.compile("/path/to/field")             // pre-parsed get/set pair
//
//  Pointer rules (RFC 6901):
//    "" or "/"        → the whole document or its empty-key child
//    "/0", "/items/3" → array indices
//    "/-"             → "append" (only meaningful in set on arrays)
//    "~0" / "~1"      → escapes for "~" / "/" inside a key
//
//  REPL examples:
//    $p.get({ user: { email: "a@b.c" } }, "/user/email")  // "a@b.c"
//    $p.set({}, "/notes/-/title", "hi")                    // → { notes: [{ title: "hi" }] }
//    const email = $p.compile("/user/email");
//    email.get(state); email.set(state, "new@x.io");
//
//  Mirror copy for the PocketBase JSVM (hooks) lives at
//  pb_hooks/_lib/jsonpointer.js — keep them in sync.

(function () {
  // ── Pointer escape handling ──
  // RFC 6901 uses "~" as the escape character so "/" can appear inside
  // a key. "~1" → "/" and "~0" → "~". We test for "~" first to short-
  // circuit the no-escape (overwhelmingly common) case.
  var hasEscape = /~/;
  var escapeMatcher = /~[01]/g;
  function escapeReplacer(m) {
    switch (m) {
      case "~1": return "/";
      case "~0": return "~";
    }
    throw new Error("Invalid tilde escape: " + m);
  }
  function untilde(str) {
    if (!hasEscape.test(str)) return str;
    return str.replace(escapeMatcher, escapeReplacer);
  }

  // ── setter ──
  // Walks `obj` along `pointer` (already split into segments),
  // creating intermediate containers as needed, and writes `value` at
  // the final segment. Returns the previous value at that path.
  //
  // Refuses to write through constructor / prototype / __proto__ keys
  // to prevent prototype pollution from untrusted pointers — the
  // upstream library treats this as a load-bearing safety property.
  // Ref: https://github.com/janl/node-jsonpointer/commit/proto-pollution
  function setter(obj, pointer, value) {
    var part;
    var hasNextPart;
    for (var p = 1, len = pointer.length; p < len;) {
      if (pointer[p] === "constructor" || pointer[p] === "prototype" || pointer[p] === "__proto__") {
        return obj;
      }
      part = untilde(pointer[p++]);
      hasNextPart = len > p;

      if (typeof obj[part] === "undefined") {
        // Support "/-" array-append shorthand on `set`.
        if (Array.isArray(obj) && part === "-") part = obj.length;

        // Auto-create the next container. Choose array if the next
        // segment looks like a numeric index or the "-" append token;
        // otherwise an object.
        if (hasNextPart) {
          if ((pointer[p] !== "" && pointer[p] < Infinity) || pointer[p] === "-") obj[part] = [];
          else obj[part] = {};
        }
      }

      if (!hasNextPart) break;
      obj = obj[part];
    }

    var oldValue = obj[part];
    if (value === undefined) delete obj[part];
    else obj[part] = value;
    return oldValue;
  }

  // ── compilePointer ──
  // Accepts either a string "/a/b/c" (parsed by splitting on "/") or
  // an already-tokenised array of segments. Throws on malformed input.
  function compilePointer(pointer) {
    if (typeof pointer === "string") {
      pointer = pointer.split("/");
      if (pointer[0] === "") return pointer;
      throw new Error("Invalid JSON pointer.");
    } else if (Array.isArray(pointer)) {
      for (var i = 0; i < pointer.length; i++) {
        var part = pointer[i];
        if (typeof part !== "string" && typeof part !== "number") {
          throw new Error("Invalid JSON pointer. Must be of type string or number.");
        }
      }
      return pointer;
    }
    throw new Error("Invalid JSON pointer.");
  }

  /**
   * Read the value at `pointer` inside `obj`. Returns `undefined`
   * (not an error) if any intermediate node is missing.
   *
   * @param  {object} obj
   * @param  {string|string[]} pointer
   * @return {*}
   */
  function get(obj, pointer) {
    if (typeof obj !== "object") throw new Error("Invalid input object.");
    pointer = compilePointer(pointer);
    var len = pointer.length;
    if (len === 1) return obj;
    for (var p = 1; p < len;) {
      obj = obj[untilde(pointer[p++])];
      if (len === p) return obj;
      if (typeof obj !== "object" || obj === null) return undefined;
    }
  }

  /**
   * Write `value` at `pointer` inside `obj`. Creates ancestor objects
   * / arrays as needed. Returns the previous value at the target path.
   *
   * @param  {object} obj
   * @param  {string|string[]} pointer
   * @param  {*}      value
   * @return {*}      previous value at the path
   */
  function set(obj, pointer, value) {
    if (typeof obj !== "object") throw new Error("Invalid input object.");
    pointer = compilePointer(pointer);
    if (pointer.length === 0) throw new Error("Invalid JSON pointer for set.");
    return setter(obj, pointer, value);
  }

  /**
   * Pre-parse a pointer once for repeated use. Returns `{ get, set }`
   * bound to the same compiled segments — handy when a stage reads or
   * writes the same path many times.
   *
   * @param  {string|string[]} pointer
   * @return {{ get: (obj) => *, set: (obj, value) => * }}
   */
  function compile(pointer) {
    var compiled = compilePointer(pointer);
    return {
      get: function (object) { return get(object, compiled); },
      set: function (object, value) { return set(object, compiled, value); },
    };
  }

  // ── Public API ──
  // Exposed under `$p` so call-sites stay short:
  //   $p.get(input, "/user/email")
  // The dollar prefix matches the in-house convention used by
  // PocketBase's own JSVM globals ($app, $os, $apis…) and signals
  // "this is a stable utility, not app state".
  globalThis.$p = { get: get, set: set, compile: compile };
})();
