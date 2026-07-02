#!/usr/bin/env bash
# scripts/backup.sh
# ─────────────────────────────────────────────────────────────────
#  Creates a timestamped backup of the PocketBase data directory.
#
#  Two strategies, in order of preference:
#    1. PocketBase's built-in /api/backups/create endpoint — produces
#       a consistent SQLite hot-backup (handles in-flight transactions
#       correctly, no risk of partial pages on disk).
#       Ref: https://pocketbase.io/docs/api-backups/
#    2. Fallback: a plain `tar` of the on-disk pb_data directory. Fast
#       but technically risks capturing a half-flushed WAL — fine for
#       a low-write hobby site, risky for a production app.
#       Ref: https://www.sqlite.org/backup.html
#
#  Usage (on the server, manual):
#    bash scripts/backup.sh
#
#  Cron example (daily at 2am, append-log):
#    0 2 * * * /home/ubuntu/pocketbase/scripts/backup.sh >> /var/log/pb-backup.log 2>&1
#
#  Or trigger remotely via Kamal:
#    kamal app exec --reuse -- /bin/sh -c \
#      "wget -qO- http://localhost:8090/api/backups/create \
#         -H 'Authorization: Admin <token>'"
#
#  Env vars (with defaults):
#    PB_DATA_DIR       /var/data/pocketbase/pb_data
#    BACKUP_DIR        /var/backups/pocketbase
#    KEEP_DAYS         7
#    PB_ADMIN_TOKEN    (optional) admin auth token for the API path
# ─────────────────────────────────────────────────────────────────

# ── Strict mode ─────────────────────────────────────────────────
# Standard "unofficial bash strict mode":
#   -e  exit on any unhandled non-zero status
#   -u  treat unset variables as errors
#   -o pipefail  propagate failures through pipes (so `foo | bar`
#                fails if `foo` fails, not just if `bar` does)
# Ref: http://redsymbol.net/articles/unofficial-bash-strict-mode/
# Ref: https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
set -euo pipefail

# Parameters — overridable via env so the same script works for
# different installs without editing the file.
# `${VAR:-default}` = "use VAR if set & non-empty, else use default".
PB_DATA_DIR="${PB_DATA_DIR:-/var/data/pocketbase/pb_data}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/pocketbase}"
KEEP_DAYS="${KEEP_DAYS:-7}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="$BACKUP_DIR/pb_data_$TIMESTAMP.tar.gz"

# `mkdir -p` is idempotent — succeeds whether or not the dir exists.
mkdir -p "$BACKUP_DIR"

echo "[$(date)] Starting PocketBase backup..."

# ── Strategy 1: hot-backup via PocketBase API ──
# /api/backups/create returns a zip of pb_data captured through the
# SQLite Online Backup API. Safer than a raw tar because SQLite
# coordinates with any in-flight transactions.
# Ref: https://pocketbase.io/docs/api-backups/
# Ref: https://www.sqlite.org/backup.html
if [[ -n "${PB_ADMIN_TOKEN:-}" ]]; then
  wget -qO "$BACKUP_FILE" \
    --header="Authorization: $PB_ADMIN_TOKEN" \
    "http://localhost:8090/api/backups/create" || {
      # `|| { ... }` — run the block if wget exited non-zero. The block
      # only logs; the `if [[ ! -f ... ]]` test below picks up the
      # fallback path.
      echo "[$(date)] API backup failed, falling back to file copy..."
    }
fi

# ── Strategy 2: plain tar of pb_data ──
# Runs when there's no admin token, or when the API call above failed.
#   -c create     -z gzip     -f file
#   -C dir        run from <dir> so the archive doesn't store the
#                 absolute path (otherwise restoring elsewhere is
#                 inconvenient).
# Ref: https://www.gnu.org/software/tar/manual/html_node/changing-direction.html
if [[ ! -f "$BACKUP_FILE" ]]; then
  tar -czf "$BACKUP_FILE" -C "$(dirname "$PB_DATA_DIR")" "$(basename "$PB_DATA_DIR")"
fi

echo "[$(date)] Backup written to $BACKUP_FILE ($(du -sh "$BACKUP_FILE" | cut -f1))"

# ── Retention prune ──
# Delete tar.gz files older than KEEP_DAYS. `find -mtime +N` matches
# files whose modification time is MORE than N*24 hours ago — so
# "-mtime +7" leaves today's backup intact.
# Ref: https://man7.org/linux/man-pages/man1/find.1.html
find "$BACKUP_DIR" -name "pb_data_*.tar.gz" -mtime "+$KEEP_DAYS" -delete
echo "[$(date)] Pruned backups older than $KEEP_DAYS days"
echo "[$(date)] Done."
