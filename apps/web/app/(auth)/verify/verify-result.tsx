"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DEFAULT_LOCALE, t, type MessageKey } from "../../../lib/i18n";
import { createClient } from "../../../lib/supabase/client";
import { runVerifyOtp, type VerifyStatus } from "../../../lib/identity/verify-otp";
import {
  apiBase,
  resendVerification,
  normalizeEmail,
} from "../../../lib/identity/signup";

/**
 * Verification-link landing (us_mother_signup, AC-2 / EDGE-2/3/4). The emailed
 * Supabase link lands here carrying `token_hash` (and `type=signup`). We run
 * auth.verifyOtp client-side (tech.md D-3) and render the result:
 *   verified         -> success + log-in CTA (AC-2)
 *   already_verified -> neutral "already verified" + log-in (EDGE-3)
 *   expired          -> expired notice + resend (EDGE-2)
 *   invalid          -> generic invalid notice + resend (EDGE-4 — no enumeration)
 *
 * States are all reachable: loading (while verifying), then exactly one result.
 * All copy via i18n; tokens only; the result region is labelled + focus-managed.
 */

const RESULT_COPY: Record<
  VerifyStatus,
  { title: MessageKey; body: MessageKey; showResend: boolean }
> = {
  verified: { title: "verify.success.title", body: "verify.success.body", showResend: false },
  already_verified: { title: "verify.already.title", body: "verify.already.body", showResend: false },
  expired: { title: "verify.expired.title", body: "verify.expired.body", showResend: true },
  invalid: { title: "verify.invalid.title", body: "verify.invalid.body", showResend: true },
};

export function VerifyResult() {
  const params = useSearchParams();
  const [status, setStatus] = useState<VerifyStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Supabase links carry token_hash; some carry the legacy `token` name.
    const tokenHash = params.get("token_hash") ?? params.get("token");
    (async () => {
      let result: VerifyStatus = "invalid";
      try {
        const client = createClient();
        result = (await runVerifyOtp(client, tokenHash)).status;
      } catch {
        result = "invalid";
      }
      if (!cancelled) setStatus(result);
    })();
    return () => {
      cancelled = true;
    };
  }, [params]);

  if (status === null) {
    return (
      <div className="card" role="status" aria-label={t("en", "verify.region")}>
        <p style={{ margin: 0 }}>{t("en", "verify.loading")}</p>
        <p lang="ka" style={{ margin: 0, color: "var(--color-muted)" }}>
          {t(DEFAULT_LOCALE, "verify.loading")}
        </p>
      </div>
    );
  }

  const copy = RESULT_COPY[status];
  const success = status === "verified" || status === "already_verified";

  return (
    <div className="card" role="region" aria-label={t("en", "verify.region")}>
      <Heading k={copy.title} success={success} />
      <p>{t("en", copy.body)}</p>
      <p lang="ka" style={{ color: "var(--color-muted)" }}>
        {t(DEFAULT_LOCALE, copy.body)}
      </p>

      {success ? (
        <Link href="/login" className="btn-primary" style={{ width: "100%" }}>
          {t("en", "verify.success.login")}
        </Link>
      ) : (
        <ResendForm />
      )}
    </div>
  );
}

function Heading({ k, success }: { k: MessageKey; success: boolean }) {
  return (
    <h1
      tabIndex={-1}
      style={{
        fontSize: "var(--space-32)",
        color: success ? "var(--color-success)" : "var(--color-ink)",
      }}
      ref={(el) => el?.focus()}
    >
      {t("en", k)}
    </h1>
  );
}

/** Resend-verification affordance for the expired/invalid result (AC-5 / EDGE-2). */
function ResendForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error" | "empty">("idle");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (normalizeEmail(email).length === 0) {
      setState("empty");
      return;
    }
    setState("sending");
    const out = await resendVerification(email, { fetch, apiBase: apiBase() });
    setState(out.status === "verification_sent" ? "sent" : "error");
  }

  return (
    <form onSubmit={onSubmit} noValidate style={{ marginTop: "var(--space-16)" }}>
      <div className="field">
        <label htmlFor="verify-resend-email">{t("en", "verify.resend.label")}</label>
        <input
          id="verify-resend-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={state === "empty" ? true : undefined}
          aria-describedby={state === "empty" ? "verify-resend-err" : undefined}
        />
        {state === "empty" && (
          <span id="verify-resend-err" role="alert" className="field-error">
            {t("en", "verify.resend.emailRequired")}
          </span>
        )}
      </div>
      <button
        type="submit"
        className="btn-primary"
        style={{ width: "100%" }}
        disabled={state === "sending"}
        aria-busy={state === "sending"}
      >
        {state === "sending"
          ? t("en", "verify.resend.sending")
          : t("en", "verify.resend.action")}
      </button>
      {state === "sent" && (
        <p role="status" style={{ marginTop: "var(--space-16)", color: "var(--color-success)" }}>
          {t("en", "verify.resend.sent")}
        </p>
      )}
      {state === "error" && (
        <p role="alert" style={{ marginTop: "var(--space-16)", color: "var(--color-error)" }}>
          {t("en", "verify.resend.error")}
        </p>
      )}
    </form>
  );
}
