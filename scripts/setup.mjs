#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────
//  scripts/setup.mjs — one-shot template bootstrap
// ─────────────────────────────────────────────────────────────────
//  Run from the repo root:
//
//    npm run setup           # vendor CDN deps AND generate types.d.ts
//    npm run vendor          # only vendor CDN deps
//    npm run gen-types       # only (re)generate pb_data/types.d.ts
//    npm run clean:vendor    # remove pb_public/vendor/
//
//  What it does:
//   1. Downloads pinned versions of Mithril, the PocketBase JS SDK and
//      the Open-Props CSS bundles into  pb_public/vendor/, so the SPA
//      works offline and is immune to CDN churn / outages.
//   2. Boots the local PocketBase container briefly so that PocketBase
//      writes pb_data/types.d.ts (used by /// <reference path="…" /> in
//      pb_hooks/*.pb.js and pb_migrations/*.js for editor autocomplete).
//
//  Zero external dependencies — uses only the Node 18+ stdlib so users
//  can run `npm run setup` without an `npm install` first.
//
//  Refs:
//   • Mithril 2          — https://mithril.js.org/
//   • PocketBase JS SDK  — https://github.com/pocketbase/js-sdk
//   • Open-Props imports — https://open-props.style/#imports
//   • PocketBase hooks   — https://pocketbase.io/docs/js-overview/
// ─────────────────────────────────────────────────────────────────

import { mkdir, writeFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

// ── Resolve repo root relative to this script ──
// __dirname-equivalent for ESM: derive from import.meta.url.
// Ref: https://nodejs.org/api/esm.html#importmetaurl
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const VENDOR_DIR = join(ROOT, "pb_public", "vendor");
const PB_DATA_DIR = join(ROOT, "pb_data");
const TYPES_FILE = join(PB_DATA_DIR, "types.d.ts");

// ── Pinned vendor versions ──
// Bump these to upgrade. Each ASSET is { url, dest } relative to ROOT.
// Versions chosen so the JS SDK matches the PB_VERSION used in
// Dockerfile / docker-compose.yml (currently 0.28.2).
const MITHRIL_VERSION    = "2.2.2";
const POCKETBASE_VERSION = "0.26.2";
const OPEN_PROPS_VERSION = "1.7.16";

const ASSETS = [
  {
    url: `https://unpkg.com/mithril@${MITHRIL_VERSION}/mithril.min.js`,
    dest: "pb_public/vendor/mithril/mithril.min.js",
  },
  {
    url: `https://unpkg.com/pocketbase@${POCKETBASE_VERSION}/dist/pocketbase.umd.js`,
    dest: "pb_public/vendor/pocketbase/pocketbase.umd.js",
  },
  // ── Open-Props bundles ──
  // We vendor the same four files referenced from index.html (full
  // tokens bundle + normalize + buttons + animations). Anything else from
  // https://open-props.style/#imports can be added the same way.
  {
    url: `https://unpkg.com/open-props@${OPEN_PROPS_VERSION}/open-props.min.css`,
    dest: "pb_public/vendor/open-props/open-props.min.css",
  },
  {
    url: `https://unpkg.com/open-props@${OPEN_PROPS_VERSION}/normalize.min.css`,
    dest: "pb_public/vendor/open-props/normalize.min.css",
  },
  {
    url: `https://unpkg.com/open-props@${OPEN_PROPS_VERSION}/buttons.min.css`,
    dest: "pb_public/vendor/open-props/buttons.min.css",
  },
  {
    url: `https://unpkg.com/open-props@${OPEN_PROPS_VERSION}/animations.min.css`,
    dest: "pb_public/vendor/open-props/animations.min.css",
  },
];

// ── tiny CLI flag parser ──
const flags = new Set(process.argv.slice(2));
const SKIP_VENDOR = flags.has("--skip-vendor");
const SKIP_TYPES  = flags.has("--skip-types");
const FORCE       = flags.has("--force");
const CLEAN       = flags.has("--clean");

// ── ANSI helpers (zero-dep) ──
const c = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", cyan: "\x1b[36m",
};
const ok   = (msg) => console.log(`${c.green}✓${c.reset} ${msg}`);
const info = (msg) => console.log(`${c.cyan}›${c.reset} ${msg}`);
const warn = (msg) => console.log(`${c.yellow}!${c.reset} ${msg}`);
const fail = (msg) => console.error(`${c.red}✗${c.reset} ${msg}`);

// ── download(url) → Buffer ──
// Uses the native fetch added in Node 18. Throws on non-2xx so callers
// don't accidentally write an HTML error page to disk as if it were
// the asset.
// Ref: https://nodejs.org/api/globals.html#fetch
async function download(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

// ── vendorAll() — write every ASSET to disk ──
// Idempotent: existing files are skipped unless --force is set, so
// re-running the script after editing a single component doesn't
// re-download everything.
async function vendorAll() {
  info(`Vendoring ${ASSETS.length} files into pb_public/vendor/`);
  for (const asset of ASSETS) {
    const dest = join(ROOT, asset.dest);
    if (existsSync(dest) && !FORCE) {
      console.log(`  ${c.dim}↺ skip${c.reset} ${asset.dest}  ${c.dim}(exists)${c.reset}`);
      continue;
    }
    await mkdir(dirname(dest), { recursive: true });
    try {
      const buf = await download(asset.url);
      await writeFile(dest, buf);
      const kb = (buf.length / 1024).toFixed(1);
      console.log(`  ${c.green}↓${c.reset} ${asset.dest}  ${c.dim}(${kb} KB)${c.reset}`);
    } catch (err) {
      fail(`Download failed: ${asset.url} — ${err.message}`);
      throw err;
    }
  }
  // Write a small manifest so the next developer can see what's pinned
  // without reading this script.
  const manifest = {
    generatedAt: new Date().toISOString(),
    versions: {
      mithril:    MITHRIL_VERSION,
      pocketbase: POCKETBASE_VERSION,
      openProps:  OPEN_PROPS_VERSION,
    },
    files: ASSETS.map((a) => a.dest),
  };
  await writeFile(
    join(VENDOR_DIR, "vendor.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  ok("Vendor manifest written: pb_public/vendor/vendor.json");
}

// ── cleanVendor() — wipe pb_public/vendor/ ──
async function cleanVendor() {
  if (!existsSync(VENDOR_DIR)) {
    warn("Nothing to clean — pb_public/vendor/ does not exist");
    return;
  }
  await rm(VENDOR_DIR, { recursive: true, force: true });
  ok("Removed pb_public/vendor/");
}

// ── runCmd(cmd, args, opts) — promisified spawn ──
// Streams child stdout/stderr to our own so the docker output is
// visible while it runs. Resolves with the exit code rather than
// rejecting on non-zero, because some commands (docker compose ps)
// use exit codes as signals rather than errors.
function runCmd(cmd, args, opts = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, {
      stdio: opts.silent ? "pipe" : "inherit",
      cwd: ROOT,
      ...opts,
    });
    let stdout = "";
    let stderr = "";
    if (opts.silent) {
      child.stdout.on("data", (d) => (stdout += d.toString()));
      child.stderr.on("data", (d) => (stderr += d.toString()));
    }
    child.on("error", (err) => resolvePromise({ code: -1, error: err, stdout, stderr }));
    child.on("exit", (code) => resolvePromise({ code, stdout, stderr }));
  });
}

// ── hasDocker() — confirm `docker compose` is callable ──
async function hasDocker() {
  const r = await runCmd("docker", ["compose", "version"], { silent: true });
  return r.code === 0;
}

// ── waitForTypesFile(timeoutMs) — poll pb_data/types.d.ts ──
// PocketBase writes the JSVM type definitions on boot; the file appears
// asynchronously, hence the poll. Resolves true if it appears in time.
async function waitForTypesFile(timeoutMs = 30_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const s = await stat(TYPES_FILE);
      if (s.size > 0) return true;
    } catch (_e) { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// ── installKamal() — ensure the `kamal` CLI is available ──
// Kamal is the deployment tool used to ship the app to production.
// It's a Ruby gem; the system Ruby on macOS is too old (2.6.x) so we
// install a modern Ruby via Homebrew if needed, then `gem install kamal`.
// Ref: https://kamal-deploy.org/docs/installation/
async function installKamal() {
  // Already installed?
  const r = await runCmd("kamal", ["version"], { silent: true });
  if (r.code === 0) {
    ok(`kamal ${r.stdout.trim()} is available`);
    return;
  }

  info("kamal not found — installing …");

  // Try `gem install kamal` first (works if Ruby >= 3.0 is already in PATH).
  const gemInstall = await runCmd("gem", ["install", "kamal"], { silent: true });
  if (gemInstall.code === 0) {
    const v = await runCmd("kamal", ["version"], { silent: true });
    ok(`kamal ${v.stdout.trim()} installed via gem`);
    return;
  }

  // gem install failed — likely system Ruby (2.6.x) is too old.
  // Try installing a modern Ruby via Homebrew.
  info("gem install failed — checking for Homebrew …");
  const brewCheck = await runCmd("brew", ["--version"], { silent: true });
  if (brewCheck.code !== 0) {
    fail(
      "Homebrew is required to install Kamal on macOS. Install it from:\n" +
        "  https://brew.sh/\n" +
        "Then re-run `npm run setup`.",
    );
    return;
  }

  info("Installing Ruby via Homebrew …");
  const brewRuby = await runCmd("brew", ["install", "ruby"]);
  if (brewRuby.code !== 0) {
    fail("`brew install ruby` failed — see output above");
    return;
  }

  // Homebrew-installed ruby puts gem executables in a versioned bindir.
  // Determine the Homebrew prefix dynamically (differs between Apple Silicon
  // and Intel Macs), then find the gem bindir from the Homebrew Ruby.
  // Ref: https://docs.brew.sh/FAQ#what-does-homebrew-do
  const brewPrefix = (await runCmd("brew", ["--prefix"], { silent: true })).stdout.trim();
  const brewRubyBindir = (
    await runCmd(`${brewPrefix}/opt/ruby/bin/ruby`, ["-e", "puts Gem.bindir"], { silent: true })
  ).stdout.trim();
  info(`Installing kamal via ${brewPrefix}/opt/ruby/bin/gem …`);
  const gemInstall2 = await runCmd(
    `${brewPrefix}/opt/ruby/bin/gem`, ["install", "kamal"],
    { silent: true },
  );
  if (gemInstall2.code !== 0) {
    fail(
      "`gem install kamal` still failed. Try installing manually:\n" +
        `  ${brewPrefix}/opt/ruby/bin/gem install kamal\n` +
        `  export PATH="${brewRubyBindir}:\$PATH"\n` +
        "  kamal version",
    );
    return;
  }

  const v = await runCmd(
    `${brewRubyBindir}/kamal`, ["version"], { silent: true },
  );
  ok(`kamal ${v.stdout.trim()} installed via Homebrew Ruby`);
  warn(
    `Make sure ${brewRubyBindir} is in your PATH before using kamal.\n` +
    "  Add this to ~/.zshrc / ~/.bashrc:\n" +
    `  export PATH="${brewRubyBindir}:\$PATH"`,
  );
}

// ── generateTypes() — boot PB briefly to drop types.d.ts on disk ──
// Relies on docker-compose.yml bind-mounting ./pb_data into the
// container — see the volumes: section of docker-compose.yml. If you
// have the `pocketbase` binary installed on the host you can replace
// this with a direct `pocketbase serve --dir=./pb_data` invocation.
async function generateTypes() {
  if (existsSync(TYPES_FILE) && !FORCE) {
    ok(`pb_data/types.d.ts already exists  ${c.dim}(--force to regenerate)${c.reset}`);
    return;
  }
  if (!(await hasDocker())) {
    warn(
      "docker compose is not available — skipping types.d.ts generation.\n" +
        "  Install Docker Desktop, or run `pocketbase serve` once manually,\n" +
        "  then re-run `npm run gen-types`.",
    );
    return;
  }

  await mkdir(PB_DATA_DIR, { recursive: true });

  info("Booting PocketBase container so it writes pb_data/types.d.ts …");
  const up = await runCmd("docker", ["compose", "up", "-d", "pocketbase"]);
  if (up.code !== 0) {
    fail("`docker compose up` failed — see output above");
    return;
  }

  try {
    const appeared = await waitForTypesFile(30_000);
    if (appeared) {
      const stats = await stat(TYPES_FILE);
      ok(
        `Generated pb_data/types.d.ts  ${c.dim}(${(stats.size / 1024).toFixed(1)} KB)${c.reset}`,
      );
    } else {
      warn(
        "types.d.ts did not appear within 30s. Check `docker compose logs pocketbase` — " +
          "the bind mount or hooks dir may be misconfigured.",
      );
    }
  } finally {
    // Always stop the container so the user isn't left with an admin
    // setup token expiring in the background.
    info("Stopping container …");
    await runCmd("docker", ["compose", "down"], { silent: true });
  }
}

// ── main ──
async function main() {
  console.log(`${c.bold}PocketBase template setup${c.reset}`);
  console.log(`${c.dim}repo: ${ROOT}${c.reset}\n`);

  if (CLEAN) {
    await cleanVendor();
    return;
  }

  if (!SKIP_VENDOR) {
    await vendorAll();
    console.log();
  }
  if (!SKIP_TYPES) {
    await generateTypes();
  }

  // Ensure Kamal is installed (skipped with --skip-types or --skip-vendor
  // if you want a minimal setup).
  await installKamal();

  console.log(`
${c.bold}${c.green}Done.${c.reset} Next steps:`);
  console.log(
    `  • ${c.cyan}docker compose up${c.reset}            start PocketBase`,
  );
  console.log(
    `  • Visit ${c.cyan}http://localhost:8090/${c.reset} for the SPA`,
  );
  console.log(
    `  • Visit ${c.cyan}http://localhost:8090/_/${c.reset} to create an admin & enable SMTP`,
  );
  console.log(
    `  • ${c.cyan}kamal setup${c.reset}                    first-time deploy to production`,
  );
  console.log(
    `  • ${c.cyan}kamal deploy${c.reset}                   subsequent deploys`,
  );
}

main().catch((err) => {
  fail(err.stack || err.message);
  process.exit(1);
});
