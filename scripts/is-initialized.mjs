#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────
//  scripts/is-initialized.mjs
// ─────────────────────────────────────────────────────────────────
//
//  Tiny exit-code probe used by husky / Kamal hooks to decide whether
//  to run their checks at all. While someone is hacking on the bare
//  template (placeholders still in deploy.yml, no .kamal/secrets) we
//  want every hook to be a no-op so the template author isn't
//  constantly fighting their own tooling.
//
//  A project is considered "initialised" once BOTH are true:
//
//    1. `.kamal/secrets` exists (real credentials filled in)
//    2. `config/deploy.yml` has no `<UPPER_PLACEHOLDERS>` left
//
//  Exit codes:
//    0 — initialised  (hooks should run)
//    1 — not yet      (hooks should skip)
//
//  Usage in shell:
//    if npm run --silent is-initialized; then ...; fi
// ─────────────────────────────────────────────────────────────────

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const secretsFile = join(ROOT, ".kamal", "secrets");
const deployYml   = join(ROOT, "config", "deploy.yml");

if (!existsSync(secretsFile) || !existsSync(deployYml)) process.exit(1);

const text = readFileSync(deployYml, "utf8");
// Conservative regex: only matches `<UPPER_SNAKE>` placeholders.
// Avoids false positives on stray `<br>` etc.
if (/<[A-Z][A-Z0-9_]+>/.test(text)) process.exit(1);

process.exit(0);
