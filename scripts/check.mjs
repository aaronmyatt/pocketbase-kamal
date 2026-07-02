#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────
//  scripts/check.mjs — pre-push / pre-deploy orchestrator
// ─────────────────────────────────────────────────────────────────
//
//  Runs the three local validators in sequence:
//
//    1. eslint            — syntax + obvious bugs
//                           Ref: https://eslint.org/
//    2. secretlint        — refuse common secret-shaped strings
//                           Ref: https://github.com/secretlint/secretlint
//    3. check-deploy-config — refuse unfilled <PLACEHOLDER> markers
//                           in config/deploy.yml
//
//  Each tool is invoked through its `npm run` alias so configuration
//  stays in package.json + eslint.config.js + .secretlintrc.json
//  rather than duplicated here.
//
//  Gated by scripts/is-initialized.mjs: while the template hasn't
//  been customised yet (placeholders intact, no .kamal/secrets) the
//  script exits 0 immediately so a fresh clone never fails hooks.
//
//  Exit code 0 = everything passed, 1 = at least one failure.
// ─────────────────────────────────────────────────────────────────

import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, existsSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

const c = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  green: "\x1b[32m", red: "\x1b[31m", cyan: "\x1b[36m",
};

// ── Inline init probe ──
// Same logic as scripts/is-initialized.mjs; kept inline so the orchestrator
// doesn't have to spawn an extra process for the most common (template-as-is)
// case.
function isInitialized() {
  const secrets = join(ROOT, ".kamal", "secrets");
  const yml = join(ROOT, "config", "deploy.yml");
  if (!existsSync(secrets) || !existsSync(yml)) return false;
  if (/<[A-Z][A-Z0-9_]+>/.test(readFileSync(yml, "utf8"))) return false;
  return true;
}

if (!isInitialized()) {
  console.log(
    `${c.dim}› project not yet initialised — skipping checks${c.reset}\n` +
      `${c.dim}  (fill in config/deploy.yml and create .kamal/secrets to enable)${c.reset}`,
  );
  process.exit(0);
}

// ── Spawn helper that streams output so the user can watch the
// underlying tool's own diagnostics in real time.
function run(label, cmd, args) {
  return new Promise((resolve) => {
    console.log(`\n${c.bold}— ${label} —${c.reset}`);
    const child = spawn(cmd, args, { cwd: ROOT, stdio: "inherit", shell: false });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

const tasks = [
  ["eslint",              "npm", ["run", "--silent", "lint"]],
  ["secretlint",          "npm", ["run", "--silent", "secrets:scan"]],
  ["deploy.yml validity", "npm", ["run", "--silent", "check:config"]],
];

let allOk = true;
for (const [label, cmd, args] of tasks) {
  const ok = await run(label, cmd, args);
  if (!ok) allOk = false;
}

console.log();
if (allOk) {
  console.log(`${c.green}✓${c.reset} All checks passed`);
  process.exit(0);
} else {
  console.error(`${c.red}✗${c.reset} One or more checks failed`);
  process.exit(1);
}
