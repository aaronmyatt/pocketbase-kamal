# PocketBase × Kamal — Deployment Starter

A production-ready deployment starter for [PocketBase](https://pocketbase.io) using [Kamal v2](https://kamal-deploy.org). Includes a lean multi-stage Docker image, persistent volume config, automatic TLS, CI/CD via GitHub Actions, and a backup script.

---

## Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Ruby + Kamal | `gem install kamal` | https://kamal-deploy.org |
| Docker (local) | 24+ | https://docs.docker.com/get-docker |
| A Linux server | Ubuntu 22.04+ recommended | Any VPS/cloud VM |
| A domain name | Pointed at your server's IP | For auto-TLS |

> **Kamal manages Docker on the server for you** — you only need Docker locally for building.

---

## Project layout

```
.
├── Dockerfile                  # Multi-stage PocketBase image
├── docker-compose.yml          # Local dev only
├── config/
│   └── deploy.yml              # Kamal deployment config  ← main config
├── .kamal/
│   └── secrets.example         # Template – copy to secrets, fill in, never commit
├── .github/
│   └── workflows/
│       └── deploy.yml          # Auto-deploy on push to main
├── scripts/
│   └── backup.sh               # Server-side backup helper
├── pb_hooks/                   # JS hooks (main.pb.js — /api/version, OTP logging)
├── pb_migrations/              # Schema migrations (enables OTP on the users collection)
└── pb_public/                  # Mithril.js SPA, served as static files by PocketBase
    ├── index.html              #   single-page entry — loads CDN deps + theme
    ├── app.js                  #   mount + hash-router binding
    ├── state.js                #   $$.* global: state, actions, auth bootstrap, OTP flow
    ├── styles.css              #   page-specific CSS (atop Open-Props tokens)
    ├── components/             #   Layout, Login (OTP), Home, Loading
    └── shared/                 #   theme, hashRouter, PocketBase client, base.css
```

## `npm run setup` — bootstrap script

`scripts/setup.mjs` is the one-shot bootstrap for a fresh checkout. It uses
**only the Node 18+ stdlib** so no `npm install` is required.

| Script | Action |
|--------|--------|
| `npm run setup` | Vendor frontend deps **and** generate `pb_data/types.d.ts` |
| `npm run vendor` | Just download pinned Mithril/PocketBase-SDK/Open-Props into `pb_public/vendor/` |
| `npm run gen-types` | Just boot the container briefly so PocketBase writes `pb_data/types.d.ts` |
| `npm run clean:vendor` | Delete `pb_public/vendor/` |

Both `pb_public/vendor/` and the bulk of `pb_data/` are gitignored — only
`pb_data/types.d.ts` is committed so editors get JSVM autocomplete in
`pb_hooks/*.pb.js` and `pb_migrations/*.js` without every contributor
having to run the script. CI re-vendors before building the image (see
`.github/workflows/deploy.yml`).

Versions are pinned at the top of `scripts/setup.mjs`. Pass `--force` to
re-download or regenerate even if files already exist.

## Frontend (Mithril.js SPA)

The `pb_public/` folder ships a working Mithril SPA wired to the PocketBase JS SDK,
with a complete OTP login flow as the default authentication mechanism.

* **No build step.** Mithril, the PocketBase SDK and [Open-Props](https://open-props.style)
  are loaded directly from `unpkg`. Edit a file, refresh the browser.
* **Conventions** mirror `~/pipes/core/pipedown/pdCli/frontend`: a single `PD = { state, actions, utils, components }` global, components per file, `shared/` for cross-cutting helpers (theme, hash router, PB client).
* **Styling** uses Open-Props design tokens via aliases in `shared/base.css` — swap the alias layer to re-skin everything.
* **Auth state** is reactive via `$$.pb.authStore.onChange` — components just read `$$.state.user`.

### OTP authentication out of the box

The template ships with [PocketBase OTP login](https://pocketbase.io/docs/authentication/#authenticate-with-otp) preconfigured:

1. **Server side** — `pb_migrations/1715000000_enable_users_otp.js` flips the `otp.enabled` flag on the default `users` collection on first boot.
2. **Client side** — `pb_public/components/Login.js` implements the two-step flow (request → verify) with cooldowns, error surfacing and the "use a different email" affordance.
3. **Hook side** — `pb_hooks/main.pb.js` logs every successful OTP login (replace with audit logging as needed).

> **SMTP is required** for the email to actually reach the user. Configure under
> `Settings → Mail settings` in the admin UI, or via the equivalent env vars in
> [PocketBase's docs](https://pocketbase.io/docs/going-to-production/#use-smtp-mail-server).
> The default `OTP login` template can be edited under `Settings → Mail templates`.

### Pipelines — the preferred extension medium

This template ships a tiny sequential-async **Pipeline** runner
(adapted from [pdPipe](https://github.com/aaronmyatt/pdPipe)) and the
RFC 6901 **JSON Pointer** helper (`$p`, adapted from
[node-jsonpointer](https://github.com/janl/node-jsonpointer)). The
combination is the recommended shape for any non-trivial flow you add
to either the SPA or the hooks.

Why?

- A pipeline is just a list of `stage(input) -> input | Promise<input>`
  functions. Adding, removing, or reordering a step is a one-line edit
  rather than a refactor.
- A single `input` object flowing through every stage replaces ad-hoc
  argument lists. `$p.get(input, "/user/email")` reads cleanly and
  `$p.set(input, "/audit/loggedAt", iso)` writes without
  null-checking every intermediate path.
- Errors collect under `/errors` (an array of `{ stage, message }`)
  rather than throwing — downstream stages can decide whether to
  short-circuit, retry, or surface a partial result.

Where the libraries live:

| Runtime | Pipeline | Pointers |
|---------|----------|----------|
| Browser SPA  | `pb_public/shared/pipeline.js` → `$$.Pipeline` | `pb_public/shared/jsonpointer.js` → `$p` |
| PocketBase JSVM | `pb_hooks/_lib/pipeline.js` (CommonJS) | `pb_hooks/_lib/jsonpointer.js` (CommonJS) |

Frontend usage example — see `pb_public/shared/pipelines.js`:

```js
$$.pipelines.createNote = function (input) {
  return new $$.Pipeline()
    .pipe(requireAuth)
    .pipe(function validate(i) {
      var title = ($p.get(i, "/title") || "").trim();
      if (!title) return appendError(i, "validate", new Error("Title required"));
      $p.set(i, "/title", title);
      return i;
    })
    .pipe(function callApi(i) { /* … */ })
    .pipe(function clearForm(i) { /* … */ })
    .process(input || {});
};
```

`$$.actions.createNote` and `$$.actions.loadNotes` in `state.js` are
directly one-line delegates into `$$.pipelines.*` — add new
behaviour by appending a stage in the pipeline, not by extending the
action.

Hook usage example — see `pb_hooks/example_pipeline.pb.js`. That file
is **inactive** by default; set `PB_DEMO_PIPELINE=1` to enable it.

```js
const Pipeline = require(`${__hooks}/_lib/pipeline.js`);
const $p       = require(`${__hooks}/_lib/jsonpointer.js`);

onRecordAuthWithOTPRequest((e) => {
  new Pipeline()
    .pipe(logAuth)
    .pipe(updateLastSeen)
    .pipe(welcomeIfFirstLogin)
    .process({ user: e.record });
  e.next();
});
```

### Realtime demo (delete when you replace it)

After login, the Home page is wired to a sample `notes` collection
created by `pb_migrations/1715000200_notes_collection.js`:

* `state.js` adds `loadNotes` / `createNote` / `deleteNote` /
  `subscribeNotes` / `unsubscribeNotes` actions.
* `components/Home.js` uses Mithril's `oncreate` / `onremove` lifecycle
  to open the realtime subscription on mount and close it on unmount.
* Open the SPA in two browser tabs and add a note in one — it appears
  in the other without a refresh.

The collection is owner-scoped (`user = @request.auth.id && verified =
true`) so different users only see their own rows. Use this trio
(migration + state actions + component) as the template for your own
collections.

---

## Quick start

### 1. Clone and configure

```bash
git clone <this-repo> my-pocketbase
cd my-pocketbase
npm install          # installs husky/eslint/secretlint and activates git hooks
npm run setup        # vendors frontend deps + generates pb_data/types.d.ts
```

> Requires Node 18+ and Docker. `npm run setup` is stdlib-only, but
> `npm install` is needed to wire up husky and the linters. The hooks
> stay inert until you fill in `config/deploy.yml` placeholders and
> create `.kamal/secrets` — see "Deployment workflow" below.

Open `config/deploy.yml` and replace every `<PLACEHOLDER>`:

| Placeholder | What to set |
|-------------|-------------|
| `<YOUR_REGISTRY_USERNAME>` | e.g. `ghcr.io/acme` |
| `<YOUR_SERVER_IP>` | Your VPS public IP |
| `<YOUR_DOMAIN>` | e.g. `pb.example.com` |
| `<YOUR_GITHUB_USERNAME>` | For GHCR auth |

### 2. Set up secrets

```bash
cp .kamal/secrets.example .kamal/secrets
# Edit .kamal/secrets and fill in real values
```

Generate a strong encryption key:
```bash
openssl rand -hex 16   # → 32 hex chars, paste as PB_ENCRYPTION_KEY
```

### 3. Prepare the server (first time only)

Kamal will install Docker and configure everything:
```bash
kamal setup
```

This command:
- Installs Docker on the remote server via SSH
- Pulls / builds the image
- Creates the persistent data directory
- Starts kamal-proxy (handles TLS + routing)
- Starts the PocketBase container

### 4. Deploy

```bash
kamal deploy
```

Your PocketBase instance is now live at `https://<YOUR_DOMAIN>`.

Complete the **admin setup** by visiting `https://<YOUR_DOMAIN>/_/` within 30 minutes of first boot (or it will be locked down automatically).

---

## Local development

```bash
docker compose up
```

| URL | Purpose |
|-----|---------|
| http://localhost:8090/         | The Mithril SPA (served from `pb_public/`) |
| http://localhost:8090/_/       | PocketBase admin UI |
| http://localhost:8090/api/version | Health/version endpoint (defined in `pb_hooks/main.pb.js`) |

Changes to `pb_hooks/`, `pb_migrations/`, and `pb_public/` are volume-mounted so they reload without a rebuild. Schema changes made in the UI automatically write migration files if you have migrations enabled.

> **First-time setup:** visit `/_/` within 30 minutes of first boot, create the admin user, then enable SMTP under `Settings → Mail settings` so OTP emails actually go out.

---

## Updating PocketBase version

1. Change `PB_VERSION` in `Dockerfile` (ARG default) and in `config/deploy.yml` (builder args).
2. Commit and push — GitHub Actions will redeploy automatically, or run `kamal deploy` manually.

---

## Useful Kamal commands

```bash
# View live logs
kamal app logs -f

# Open a shell in the running container
kamal app exec --reuse -i -- sh

# Check deployment status
kamal app details

# Rollback to previous version
kamal rollback

# Restart the container (no redeploy)
kamal app restart

# Run a one-off command
kamal app exec --reuse -- pocketbase --version
```

---

## Backups

PocketBase has a **built-in backup API** available from the admin UI (`Settings → Backups`) — use this for on-demand or scheduled backups via the web UI.

For automated server-side backups:
```bash
# Copy the script to the server
kamal scp scripts/backup.sh /home/ubuntu/backup.sh

# Add to crontab (runs daily at 2am)
kamal app exec --reuse -- sh -c \
  "echo '0 2 * * * bash /home/ubuntu/backup.sh' | crontab -"
```

---

## Data persistence

The SQLite database and uploaded files live in `/var/data/pocketbase/pb_data` on the host, mapped into the container at `/pb/pb_data`. This survives container restarts and redeployments.

> **Important:** back up this directory before any server migration.

---

## Security notes

- The container runs as a **non-root user** (`pbuser`).
- Set `PB_ENCRYPTION_KEY` to encrypt sensitive record fields at rest.
- PocketBase's admin UI (`/_/`) should be protected — set a strong admin password immediately after first setup.
- Consider adding IP allowlisting for `/_/` at the proxy level for extra hardening.

### Optional: gate who can request an OTP

`pb_hooks/otp_gate.pb.js` is a fully-commented, **inactive-by-default**
demo of the `onRecordRequestOTPRequest` hook. Set either of the
environment variables it documents to switch the gate on without
editing code:

| Env var | Effect |
|---------|--------|
| `PB_OTP_DOMAIN_ALLOWLIST=example.com,partner.co` | Only allow OTP requests for these email domains |
| `PB_OTP_DOMAIN_DENYLIST=mailinator.com,tempmail.io` | Block known throwaway providers |

The file also shows (in comments) how to extend the same pattern to an
allowlist *collection* lookup, a per-collection scope, or
`onRecordCreateRequest` to gate registration itself.

---

## Deployment workflow — `main` is production

This template leans into the Kamal philosophy: **deploys happen from
your laptop, not from CI**. Every commit to `main` triggers
`kamal deploy` automatically via a husky post-commit hook. There is no
"deploy on green CI" pathway — if you committed it to main, you meant
to ship it.

### The four hooks

| When | Hook | What it does |
|------|------|-------------|
| Before each commit | `.husky/pre-commit` | `lint-staged` runs `eslint --fix` + `secretlint` on staged files only (fast). |
| Before each push   | `.husky/pre-push`   | Full `npm run check` — eslint on the whole repo + secretlint + `config/deploy.yml` placeholder validation. |
| After a commit to `main` | `.husky/post-commit` | Streams `kamal deploy` to your terminal. Non-main commits skip silently. |
| Before each kamal deploy | `.kamal/hooks/pre-deploy` | Refuses to deploy from a dirty tree, the wrong branch, or a checkout that's behind `origin/main`. Re-runs `npm run check`. |

All four are **gated by `npm run is-initialized`**. While the template
hasn't been customised (no `.kamal/secrets`, `<PLACEHOLDER>` markers
still in `deploy.yml`), every hook is a silent no-op so the template
author / a fresh clone aren't fighting their own tooling.

### Escape hatches

| Override | Effect |
|----------|--------|
| `SKIP_DEPLOY=1 git commit …` | Commit lands on main without triggering deploy. |
| `git commit --no-verify`     | Skips husky entirely (pre-commit + post-commit). |
| `KAMAL_SKIP_LOCAL_CHECKS=1 kamal deploy` | Bypass the kamal pre-deploy guards. |

Use these sparingly — they exist for the "production is on fire and we
need to ship right now" moment, not as a regular workflow.

### What runs in GitHub Actions

Only `.github/workflows/checks.yml`, which lints + scans secrets on
pull requests. Deploys do not run in CI by design.

### One-time setup for the project (not the template)

1. `npm install` — installs husky + eslint + secretlint and activates git hooks.
2. Fill in every `<PLACEHOLDER>` in `config/deploy.yml`.
3. `cp .kamal/secrets.example .kamal/secrets` and add real values.
4. From now on, all four hooks are live. `git commit` to main → ships.
