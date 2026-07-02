/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  smtp.pb.js — apply SMTP settings from environment variables
// ─────────────────────────────────────────────────────────────────
//
//  PocketBase stores SMTP config in its `_settings` table (editable from
//  Settings → Mail settings in the admin UI). On a fresh deploy that
//  table is empty, which means OTP emails silently fail until someone
//  clicks through the UI.
//
//  This hook runs once on boot, reads PB_SMTP_* env vars (set in
//  config/deploy.yml + .kamal/secrets in production, in
//  docker-compose.yml in dev) and updates the settings so the admin UI
//  never has to be touched on first deploy.
//
//  Refs:
//   • onBootstrap event      — https://pocketbase.io/docs/js-event-hooks/#onbootstrap
//   • Settings model         — https://pocketbase.io/docs/api-records/#settings
//   • $os.getenv             — https://pocketbase.io/jsvm/modules/_os.html
//   • Mail templates         — https://pocketbase.io/docs/api-records/#email-templates
//
//  Env vars consumed:
//   PB_SMTP_HOST       (e.g. smtp.resend.com, smtp.postmarkapp.com)
//   PB_SMTP_PORT       (default 587)
//   PB_SMTP_USER       (often "apikey" or a username depending on provider)
//   PB_SMTP_PASS       (the secret token / password)
//   PB_SMTP_TLS        "true" to require TLS on connect (STARTTLS still used otherwise)
//   PB_SENDER_NAME     "From" display name on outgoing mail  (default: "Support")
//   PB_SENDER_ADDRESS  "From" address                         (default: "support@example.com")
//
//  If PB_SMTP_HOST is unset the hook is a no-op, so local dev runs that
//  don't need real email continue to work (PocketBase falls back to
//  sendmail / no delivery and prints the email body to the logs).

onBootstrap((e) => {
  // ── IMPORTANT ──
  // Always call e.next() first inside onBootstrap. PocketBase itself
  // needs to finish initialising (DB migrations, settings load, etc.)
  // before we can read or mutate $app.settings().
  // Ref: https://pocketbase.io/docs/js-event-hooks/#onbootstrap
  e.next();

  const host = $os.getenv("PB_SMTP_HOST");
  if (!host) {
    // Nothing to do — leave whatever the admin configured via the UI in
    // place. Logged at debug-ish level so it's easy to spot in startup
    // output when troubleshooting "why no email?".
    console.log("[smtp] PB_SMTP_HOST not set — using stored settings");
    return;
  }

  // Fetch the current Settings model so we only touch the SMTP block;
  // every other field (rate limits, backups, S3, etc.) is preserved.
  const settings = $app.settings();

  // ── SMTP block ──
  // Mirrors the structure of the Settings → Mail settings form.
  settings.smtp.enabled  = true;
  settings.smtp.host     = host;
  settings.smtp.port     = parseInt($os.getenv("PB_SMTP_PORT") || "587", 10);
  settings.smtp.username = $os.getenv("PB_SMTP_USER") || "";
  settings.smtp.password = $os.getenv("PB_SMTP_PASS") || "";
  // tls=true means "require TLS on connect" (implicit TLS / port 465).
  // Leave false for the common STARTTLS-on-587 pattern most providers use.
  settings.smtp.tls      = $os.getenv("PB_SMTP_TLS") === "true";

  // ── From address / display name ──
  // These end up in the From: header of every outgoing email (OTP,
  // verification, password reset, etc.). Required by most providers to
  // match a verified sending domain.
  const senderName    = $os.getenv("PB_SENDER_NAME");
  const senderAddress = $os.getenv("PB_SENDER_ADDRESS");
  if (senderName)    settings.meta.senderName    = senderName;
  if (senderAddress) settings.meta.senderAddress = senderAddress;

  // Persist. $app.save() runs validation and writes to the settings table.
  // Ref: https://pocketbase.io/docs/js-database/#updating-records
  $app.save(settings);

  console.log(`[smtp] applied PB_SMTP_HOST=${host}, sender=${settings.meta.senderAddress}`);
});
