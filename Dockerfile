# syntax=docker/dockerfile:1
# ─────────────────────────────────────────────────────────────────
#  PocketBase – production Docker image
# ─────────────────────────────────────────────────────────────────
#  Two-stage build:
#    1. downloader  — pulls the official release zip, validates the
#                     architecture, extracts the single static binary.
#    2. runtime     — minimal Alpine layer containing only the binary,
#                     a non-root user, and the bundled hooks /
#                     migrations / public-SPA folders.
#
#  Why multi-stage?
#    Keeps the final image at ~30 MB by leaving wget / unzip / network
#    tooling in the throwaway downloader stage. Smaller image = faster
#    Kamal pulls + smaller attack surface.
#    Ref: https://docs.docker.com/build/building/multi-stage/
#
#  Why the `# syntax=docker/dockerfile:1` line on top?
#    Opts into the latest Dockerfile frontend (provides modern features
#    like `--mount`, `ARG` in FROM, BuildKit improvements). BuildKit
#    must be enabled (default in Docker 23+, also set via
#    DOCKER_BUILDKIT=1 in the CI workflow).
#    Ref: https://docs.docker.com/build/buildkit/
#    Ref: https://docs.docker.com/reference/dockerfile/#syntax
# ─────────────────────────────────────────────────────────────────

# ── Top-level ARG for the PocketBase version ──
# Declared BEFORE the first FROM so both stages can reference it.
# Overridable at build time:    docker build --build-arg PB_VERSION=0.29.0 .
# Also threaded through from    docker-compose.yml  +  config/deploy.yml
# Ref: https://docs.docker.com/reference/dockerfile/#understand-how-arg-and-from-interact
ARG PB_VERSION=0.28.2

# ─── Stage 1: download ───────────────────────────────────────────
# Alpine 3.20 is tiny (~7 MB base) and ships with apk for quick pkg
# installs. We only need it long enough to grab + unzip the binary.
FROM alpine:3.20 AS downloader

# Re-declare ARGs we want visible inside this stage. ARGs declared at
# the very top of the file are NOT automatically available after a FROM.
# Ref: https://docs.docker.com/reference/dockerfile/#scope
ARG PB_VERSION
# TARGETARCH is set automatically by BuildKit based on the requested
# --platform flag (e.g. linux/amd64 → "amd64", linux/arm64 → "arm64").
# We map it to the suffix PocketBase uses in its GitHub releases.
# Ref: https://docs.docker.com/reference/dockerfile/#automatic-platform-args-in-the-global-scope
ARG TARGETARCH

# Minimal set: ca-certificates so wget can verify the GitHub TLS cert,
# wget for the download itself, unzip to extract the release archive.
# --no-cache keeps the apk index out of the layer (saves ~3 MB).
RUN apk add --no-cache ca-certificates wget unzip

# Resolve the architecture suffix and fetch the matching release zip.
# Quoting "$TARGETARCH" defends against the (unlikely) empty case.
# Ref: https://github.com/pocketbase/pocketbase/releases
RUN ARCH=$([ "$TARGETARCH" = "arm64" ] && echo "linux_arm64" || echo "linux_amd64") && \
    wget -q "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_${ARCH}.zip" \
         -O /tmp/pocketbase.zip && \
    unzip /tmp/pocketbase.zip -d /tmp/pb && \
    chmod +x /tmp/pb/pocketbase

# ─── Stage 2: runtime ────────────────────────────────────────────
FROM alpine:3.20

# Runtime deps. We deliberately keep this minimal:
#   ca-certificates → for outbound TLS (SMTP, OAuth, S3, …)
#   tzdata          → so JS hooks can call new Date() in a sane TZ
#   bash            → only if your hooks shell out — drop if not used
# Ref: https://pkgs.alpinelinux.org/packages
RUN apk add --no-cache \
    ca-certificates \
    tzdata \
    bash

# ── Non-root user ──
# Containers run as root by default — fine inside an isolated
# container but a defence-in-depth foot-gun if the process is ever
# compromised. Create a dedicated pbgroup/pbuser pair and `USER` to
# them before the ENTRYPOINT.
# Ref: https://docs.docker.com/develop/develop-images/dockerfile_best-practices/#user
RUN addgroup -S pbgroup && adduser -S pbuser -G pbgroup

# Copy the binary FROM the downloader stage. This is the only artifact
# we carry over — everything else is the runtime base + our own files.
COPY --from=downloader /tmp/pb/pocketbase /usr/local/bin/pocketbase

# Pre-create the directories PocketBase expects so we can chown them
# in one shot before USER drops privileges. Without this, `pocketbase`
# would create them at runtime with permissions tied to whichever uid
# the container was launched as.
RUN mkdir -p /pb/pb_data /pb/pb_public /pb/pb_hooks /pb/pb_migrations && \
    chown -R pbuser:pbgroup /pb

WORKDIR /pb

# Bake the hooks / migrations / SPA into the image. In dev these are
# bind-mounted instead (see docker-compose.yml) so changes hot-reload;
# in production the baked copy is what runs.
COPY --chown=pbuser:pbgroup pb_hooks/      ./pb_hooks/
COPY --chown=pbuser:pbgroup pb_migrations/ ./pb_migrations/
COPY --chown=pbuser:pbgroup pb_public/     ./pb_public/

# Drop privileges. Everything after this runs as pbuser.
# Ref: https://docs.docker.com/reference/dockerfile/#user
USER pbuser

# Documentation only — does NOT actually publish the port. Kamal /
# compose handle the publish.
# Ref: https://docs.docker.com/reference/dockerfile/#expose
EXPOSE 8090

# ── Persistent storage marker ──
# pb_data is where the SQLite DB and uploaded files live. Declaring a
# VOLUME here means any orchestrator that doesn't explicitly mount one
# still creates an anonymous volume so data survives container churn.
# In our deploy.yml we bind-mount a host directory over this path.
# Ref: https://docs.docker.com/reference/dockerfile/#volume
VOLUME ["/pb/pb_data"]

# ── HEALTHCHECK ──
# Kamal's deploy-time health probe uses /api/health directly via its
# own healthcheck config (see config/deploy.yml). This in-image
# HEALTHCHECK is independent: it tells Docker / Compose / Swarm whether
# the container itself is healthy after boot. Useful for `docker
# inspect` debugging and for `restart: unless-stopped` semantics.
#   --interval     how often to probe once the container is running
#   --timeout      hard-kill the probe after this long
#   --start-period grace window after start before failures count
#   --retries      consecutive failures before marking "unhealthy"
# Ref: https://docs.docker.com/reference/dockerfile/#healthcheck
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://localhost:8090/api/health || exit 1

# ── ENTRYPOINT + CMD split ──
# ENTRYPOINT is the executable; CMD is the default argv that anyone
# (docker run / compose / kamal) can override without losing the
# entrypoint. This lets `docker run … pocketbase migrate up` work
# without having to retype the binary path.
# Ref: https://docs.docker.com/reference/dockerfile/#entrypoint
# Ref: https://docs.docker.com/reference/dockerfile/#cmd
ENTRYPOINT ["pocketbase"]
CMD ["serve", "--http=0.0.0.0:8090", "--dir=/pb/pb_data"]
