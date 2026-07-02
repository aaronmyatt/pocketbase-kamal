#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────
//  scripts/check-deploy-config.mjs
// ─────────────────────────────────────────────────────────────────
//
//  Refuses to let CI / deploys proceed while `config/deploy.yml` still
//  has unfilled `<UPPER_SNAKE>` placeholders (server IP, domain,
//  registry username, …). Caught here, the user gets a 100ms error
//  message instead of a 90-second Kamal failure halfway through a push.
//
//  Validation of the YAML itself (schema, types) is intentionally left
//  to Kamal — duplicating its config schema here would just rot.
// ─────────────────────────────────────────────────────────────────

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY_YML = join(ROOT, "config", "deploy.yml");

const c = {
  reset: "\x1b[0m", green: "\x1b[32m", red: "\x1b[31m",
};

if (!existsSync(DEPLOY_YML)) {
  console.error(`${c.red}✗${c.reset} config/deploy.yml is missing`);
  process.exit(1);
}

const text = readFileSync(DEPLOY_YML, "utf8");
const placeholders = Array.from(
  new Set([...text.matchAll(/<[A-Z][A-Z0-9_]+>/g)].map((m) => m[0])),
);

if (placeholders.length > 0) {
  console.error(
    `${c.red}✗${c.reset} config/deploy.yml has ${placeholders.length} ` +
      `unfilled placeholder(s): ${placeholders.join(", ")}`,
  );
  process.exit(1);
}

console.log(`${c.green}✓${c.reset} config/deploy.yml has no unfilled placeholders`);
