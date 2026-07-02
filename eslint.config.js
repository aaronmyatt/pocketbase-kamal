// ─────────────────────────────────────────────────────────────────
//  eslint.config.js — flat config for ESLint 9.x
// ─────────────────────────────────────────────────────────────────
//
//  Three distinct JS environments live in this repo and each needs a
//  slightly different set of recognised globals:
//
//    pb_public/**          → browser, plus Mithril + PocketBase SDK
//                            + the project's own PD / pd namespaces
//    pb_hooks/**           → PocketBase JSVM (Goja runtime), so the
//    pb_migrations/**        $app / $os / migrate / Collection / …
//                            globals must be whitelisted
//    scripts/**            → Node ESM (fs, child_process, fetch, …)
//
//  We deliberately stick to `eslint:recommended` and the language
//  globals — no style rules. The intent here is "catch real bugs at
//  commit time", not "argue about semicolons". Reach for stylistic
//  rules once the project has its own conventions.
//
//  Refs:
//    • Flat config       — https://eslint.org/docs/latest/use/configure/configuration-files
//    • globals package   — https://github.com/sindresorhus/globals
//    • PocketBase JSVM   — https://pocketbase.io/docs/js-overview/

import js from "@eslint/js";
import globals from "globals";

// ── PocketBase JSVM (Goja) globals ──
// These are injected by the embedded JavaScript runtime PB uses for
// pb_hooks / pb_migrations. They're not part of any standard env so
// we list them explicitly.
// Ref: https://pocketbase.io/jsvm/index.html
const POCKETBASE_GLOBALS = {
  // Core
  $app: "readonly",
  $apis: "readonly",
  $os: "readonly",
  $security: "readonly",
  $http: "readonly",
  $template: "readonly",
  // Routing
  routerAdd: "readonly",
  routerUse: "readonly",
  // Migrations
  migrate: "readonly",
  Collection: "readonly",
  // Event hooks (only the ones we currently use — extend as needed)
  onBootstrap: "readonly",
  onServe: "readonly",
  onRecordRequestOTPRequest: "readonly",
  onRecordAuthWithOTPRequest: "readonly",
  onRecordCreateRequest: "readonly",
  onRecordUpdateRequest: "readonly",
  onRecordDeleteRequest: "readonly",
  // Error helpers
  BadRequestError: "readonly",
  NotFoundError: "readonly",
  ForbiddenError: "readonly",
  UnauthorizedError: "readonly",
  ApiError: "readonly",
};

export default [
  // Project-wide ignore list. Vendored libraries and PB data are not
  // ours to lint; node_modules is obviously off-limits.
  {
    ignores: [
      "pb_public/vendor/**",
      "pb_data/**",
      "node_modules/**",
      ".husky/**",
    ],
  },

  // ── 1. Browser SPA ──
  {
    files: ["pb_public/**/*.js"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
        // Mithril 2 exposes a single `m` global from the UMD build.
        m: "readonly",
        // PocketBase SDK UMD global.
        PocketBase: "readonly",
        // App-level namespaces declared in state.js + shared/*.js.
        PD: "writable",
        pd: "writable",
      },
    },
    // Allow underscore-prefixed unused args, vars and caught errors
    // (Mithril callbacks often accept event objects we don't use; catch
    // blocks may intentionally ignore errors with _e / _err).
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
    },
  },

  // ── 2. PocketBase hooks + migrations (Goja runtime) ──
  {
    files: ["pb_hooks/**/*.js", "pb_migrations/**/*.js"],
    ...js.configs.recommended,
    languageOptions: {
      // Goja supports most of ES2021 (numeric separators, etc).
      ecmaVersion: 2021,
      sourceType: "script",
      globals: {
        ...POCKETBASE_GLOBALS,
        console: "readonly",
        Date: "readonly",
        JSON: "readonly",
        Math: "readonly",
        parseInt: "readonly",
        parseFloat: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
    },
  },

  // ── 3. Node scripts ──
  {
    files: ["scripts/**/*.mjs"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.node,
        fetch: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
    },
  },
];
