/// <reference path="../pb_data/types.d.ts" />
//
// ─────────────────────────────────────────────────────────────────
//  otp_gate.pb.js — demonstration of `onRecordRequestOTPRequest`
// ─────────────────────────────────────────────────────────────────
//
//  STATUS: INACTIVE BY DEFAULT.
//  This file is loaded by PocketBase on boot, but the gating logic is
//  a no-op unless one of the PB_OTP_* environment variables documented
//  below is set. That keeps the file discoverable (so you remember it
//  exists when you need it) without changing behaviour out of the box.
//
//  ── What this hook is for ─────────────────────────────────────────
//  `onRecordRequestOTPRequest` fires *before* PocketBase emails a
//  one-time code to a user. It's the right place to:
//
//    • Restrict OTP login to a specific email domain (e.g. an internal
//      "@yourcompany.com" tool).
//    • Restrict OTP login to an explicit allowlist of invited emails.
//    • Add a CAPTCHA / rate-limit / abuse signal of your own beyond
//      PocketBase's per-collection OTP throttling.
//    • Block disposable / known-throwaway email providers.
//
//  Compare with the related hook in main.pb.js:
//    `onRecordAuthWithOTPRequest` — fires AFTER the user enters the
//    code, on a successful authentication. Use that one for "they're
//    verified, do something" logic (audit log, welcome email, etc.).
//
//  Refs:
//    • Event hooks     — https://pocketbase.io/docs/js-event-hooks/
//    • OTP API         — https://pocketbase.io/docs/authentication/#authenticate-with-otp
//    • Error helpers   — https://pocketbase.io/jsvm/classes/BadRequestError.html
//    • $os.getenv      — https://pocketbase.io/jsvm/modules/_os.html
//
//  ── How to turn it on ─────────────────────────────────────────────
//  Set ONE of:
//
//    PB_OTP_DOMAIN_ALLOWLIST="example.com,partner.co"
//        Only addresses whose domain matches one of the (comma-sep,
//        case-insensitive) entries can request an OTP.
//
//    PB_OTP_DOMAIN_DENYLIST="mailinator.com,tempmail.io"
//        Inverse: block known throwaway providers.
//
//  Set the var in `docker-compose.yml` for local dev, or in
//  `config/deploy.yml` under `env.clear` for production. The hook is
//  re-evaluated on every request, so changes take effect on the next
//  request after the container restarts.
//
//  ── Extending ─────────────────────────────────────────────────────
//  The same `onRecordRequestOTPRequest` pattern works for:
//
//    Allowlist collection lookup:
//        const allow = $app.findFirstRecordByFilter(
//          "invited_emails", `email = "${email.replace(/"/g, '\\"')}"`
//        );
//        if (!allow) throw new BadRequestError("Email not invited");
//
//    Same-collection self-gate:
//        if (e.record && !e.record.verified) {
//          throw new BadRequestError("Verify your account first");
//        }
//
//    Per-collection scope:
//        if (e.collection.name !== "users") return e.next();
//
//  To gate REGISTRATION (rather than OTP send), use the equivalent
//  pattern on `onRecordCreateRequest` for the "users" collection.

onRecordRequestOTPRequest((e) => {
  // ── Scope the gate to a single collection ──
  // If you add more auth collections later (e.g. "staff", "customers")
  // they'll route through here too — explicitly opt-in by name so the
  // gate doesn't accidentally apply to collections you didn't intend.
  if (e.collection.name !== "users") {
    return e.next();
  }

  // Resolve the email we're being asked to OTP. Prefer the matched
  // record's email (canonical, lower-cased by PB) and fall back to the
  // request body for the "no matching user" case where PocketBase
  // silently no-ops the request — we still want to log/inspect it.
  // Ref: e.record may be null per https://pocketbase.io/docs/js-event-hooks/#onrecordrequestotprequest
  const email = (e.record && e.record.email) || "";

  // ── Read environment-driven gates ──
  // `.split(",")` on an empty string yields `[""]`, so filter out
  // blanks; trim each entry to forgive trailing spaces in env values.
  const allowlist = ($os.getenv("PB_OTP_DOMAIN_ALLOWLIST") || "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const denylist = ($os.getenv("PB_OTP_DOMAIN_DENYLIST") || "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

  // No gates configured → file is effectively inert.
  if (allowlist.length === 0 && denylist.length === 0) {
    return e.next();
  }

  // ── Apply the gate ──
  // For an empty email (record not found case), behaviour matches
  // PocketBase's anti-enumeration default: silently succeed.
  if (!email) return e.next();

  const domain = (email.split("@")[1] || "").toLowerCase();

  if (allowlist.length > 0 && !allowlist.includes(domain)) {
    // BadRequestError surfaces as a 400 with {message} that the SPA
    // already renders in PD.state.otpError.
    // Ref: https://pocketbase.io/jsvm/classes/BadRequestError.html
    throw new BadRequestError("OTP is not available for this email address");
  }

  if (denylist.length > 0 && denylist.includes(domain)) {
    throw new BadRequestError("OTP is not available for this email address");
  }

  e.next();
});
