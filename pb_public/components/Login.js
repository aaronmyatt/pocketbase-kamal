// Login — two-step OTP authentication flow.
//
// Step 1 ("email"): user enters their email; we call requestOTP, which
//                    causes PocketBase to email them a one-time code.
// Step 2 ("code"):  user types the code from their inbox; we call
//                    authWithOTP which (on success) sets the auth token,
//                    triggering the authStore listener in state.js which
//                    redirects them to the home page.
//
// Ref: https://pocketbase.io/docs/authentication/#authenticate-with-otp
// Ref: https://github.com/pocketbase/js-sdk#-authentication
$$.components.Login = {
  view: function () {
    return $$.state.otpStep === "code" ? codeStep() : emailStep();
  },
};

// ── Step 1 — request OTP ──
function emailStep() {
  // Disable the submit button if the email is empty or a request is
  // already in flight.
  const disabled = $$.state.otpSending || !$$.state.otpEmail.trim();

  return m("form.card", {
    // `onsubmit` fires for both Enter-key and button submits.
    // Ref: https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/submit_event
    onsubmit: function (e) {
      e.preventDefault();
      if (disabled) return;
      $$.actions.requestOtp($$.state.otpEmail.trim()).catch(function () {
        // error message is surfaced via $$.state.otpError; nothing extra to do
      });
    },
  }, [
    m("span.otp-step", "Step 1 of 2"),
    m("h2", "Sign in"),
    m("p", "We'll email you a one-time code."),

    m("div.field", [
      m("label", { for: "otp-email" }, "Email"),
      m("input", {
        id: "otp-email",
        type: "email",
        required: true,
        autocomplete: "email",
        autofocus: true,
        value: $$.state.otpEmail,
        oninput: function (e) { $$.state.otpEmail = e.target.value; },
      }),
    ]),

    $$.state.otpError && m("p.error", $$.state.otpError),

    m("button.btn-primary", {
      type: "submit",
      disabled: disabled,
    }, $$.state.otpSending ? "Sending\u2026" : "Email me a code"),
  ]);
}

// ── Step 2 — verify code ──
function codeStep() {
  const disabled = $$.state.otpSending || !$$.state.otpCode.trim();

  // Resend button is disabled until the cooldown window elapses. We
  // compute the remaining seconds for the button label so the user can
  // see when it'll be available again.
  const now = Date.now();
  const cooldownRemaining = Math.max(
    0,
    Math.ceil(($$.state.otpCooldownUntil - now) / 1000),
  );
  const canResend = cooldownRemaining === 0 && !$$.state.otpSending;

  // Re-render once per second while the cooldown ticks down so the
  // countdown label stays current. Using setTimeout + m.redraw keeps
  // this scoped to when the user is on this step.
  if (cooldownRemaining > 0) {
    setTimeout(m.redraw, 1000);
  }

  return m("form.card", {
    onsubmit: function (e) {
      e.preventDefault();
      if (disabled) return;
      $$.actions.verifyOtp($$.state.otpCode.trim()).catch(function () {});
    },
  }, [
    m("span.otp-step", "Step 2 of 2"),
    m("h2", "Enter your code"),
    m("p", [
      "We sent a code to ",
      m("strong", $$.state.otpEmail),
      ". Check your inbox.",
    ]),

    m("div.field", [
      m("label", { for: "otp-code" }, "One-time code"),
      m("input.otp-code-input", {
        id: "otp-code",
        // inputmode="numeric" surfaces the digits keypad on mobile
        // browsers without forcing a strict numeric type (which would
        // disable paste of "123 456" with whitespace).
        // Ref: https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/inputmode
        inputmode: "numeric",
        // `autocomplete="one-time-code"` is the standard token that
        // lets iOS / Android auto-fill OTPs from the user's SMS or
        // mail app into this field. PocketBase delivers OTPs over
        // email, so on iOS it'll surface via the on-keyboard prompt.
        // Ref: https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill
        // Ref: https://developer.apple.com/documentation/security/password_autofill/enabling_password_autofill_on_an_html_input_element
        autocomplete: "one-time-code",
        autofocus: true,
        // Most PocketBase OTPs are 8 chars; allow a generous range.
        minlength: 4,
        maxlength: 12,
        value: $$.state.otpCode,
        oninput: function (e) {
          // Strip whitespace so users can paste with stray spaces.
          $$.state.otpCode = e.target.value.replace(/\s+/g, "");
        },
      }),
    ]),

    $$.state.otpError && m("p.error", $$.state.otpError),

    m("button.btn-primary", {
      type: "submit",
      disabled: disabled,
    }, $$.state.otpSending ? "Verifying\u2026" : "Sign in"),

    m("div", { style: "display:flex; gap: var(--size-3); justify-content: space-between;" }, [
      m("button", {
        type: "button",
        style: "background:none; border:none; color: var(--link); cursor:pointer; padding:0;",
        onclick: $$.actions.resetOtp,
      }, "Use a different email"),

      m("button", {
        type: "button",
        style: "background:none; border:none; color: var(--link); cursor:pointer; padding:0;",
        disabled: !canResend,
        onclick: function () {
          if (!canResend) return;
          $$.actions.requestOtp($$.state.otpEmail).catch(function () {});
        },
      }, canResend
        ? "Resend code"
        : "Resend in " + cooldownRemaining + "s"),
    ]),
  ]);
}
