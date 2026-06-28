import { describe, expect, it, vi } from "vitest";
import {
  submitLogin,
  requestPasswordReset,
  submitReset,
  validateLogin,
  validateReset,
} from "../../lib/identity/login";

/**
 * FE binding to the merged backend identity endpoints (us_mother_login):
 *   POST /v1/identity/login           -> LoginResult (discriminated)
 *   POST /v1/identity/forgot-password -> { status: 'reset_email_sent' }
 *   POST /v1/identity/reset-password  -> ResetResult (discriminated)
 * Fetch is injected so the contract mapping is testable without a network/browser.
 * Anti-enumeration (AC-3 / EDGE-1) is asserted by the FE never branching on
 * account existence — it renders the server's generic/neutral status verbatim.
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("submitLogin", () => {
  it("ac1_maps_authenticated_and_carries_session", async () => {
    const session = {
      accessToken: "jwt",
      refreshToken: "r",
      expiresAt: 123,
      user: { id: "u1", email: "m@example.com", role: "mother" },
    };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "authenticated", session }));
    const out = await submitLogin({ email: "m@example.com", password: "password1" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "authenticated", session });
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/identity/login`);
    expect(JSON.parse(init.body as string)).toEqual({ email: "m@example.com", password: "password1" });
  });

  it("ac3_maps_invalid_credentials_for_wrong_password", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_credentials" }));
    const out = await submitLogin({ email: "m@example.com", password: "nope" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "invalid_credentials" });
  });

  it("ac3_unknown_email_is_indistinguishable_from_wrong_password", async () => {
    // Backend returns the SAME generic status for an unknown email (anti-enumeration);
    // the FE must map it identically — no special "no such account" branch.
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_credentials" }));
    const out = await submitLogin({ email: "ghost@example.com", password: "x" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "invalid_credentials" });
  });

  it("ac2_maps_email_unverified_with_resend_affordance", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "email_unverified", canResend: true }));
    const out = await submitLogin({ email: "m@example.com", password: "password1" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "email_unverified", canResend: true });
  });

  it("ac4_maps_locked_with_retry_after", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "locked", retryAfterSeconds: 900 }));
    const out = await submitLogin({ email: "m@example.com", password: "password1" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "locked", retryAfterSeconds: 900 });
  });

  it("edge4_normalizes_email_before_sending", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invalid_credentials" }));
    await submitLogin({ email: "  M@Example.com ", password: "x" }, { fetch, apiBase: API });
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string).email).toBe("m@example.com");
  });

  it("surfaces_a_transport_error_distinct_from_invalid_credentials", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await submitLogin({ email: "m@example.com", password: "x" }, { fetch, apiBase: API });
    expect(out.status).toBe("error");
  });
});

describe("validateLogin", () => {
  it("flags_empty_email_and_password", () => {
    expect(validateLogin({ email: "", password: "" })).toEqual({
      email: "login.error.emailRequired",
      password: "login.error.passwordRequired",
    });
  });
  it("flags_malformed_email", () => {
    expect(validateLogin({ email: "bad", password: "x" }).email).toBe("login.error.emailInvalid");
  });
  it("passes_a_valid_pair", () => {
    expect(validateLogin({ email: "m@example.com", password: "x" })).toEqual({});
  });
});

describe("requestPasswordReset", () => {
  it("ac5_maps_neutral_reset_email_sent", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "reset_email_sent" }));
    const out = await requestPasswordReset("m@example.com", { fetch, apiBase: API });
    expect(out).toEqual({ status: "reset_email_sent" });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/identity/forgot-password`);
  });

  it("edge1_unknown_email_returns_the_same_neutral_status", async () => {
    // Anti-enumeration: server is neutral for any email; FE renders it the same.
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "reset_email_sent" }));
    const out = await requestPasswordReset("ghost@example.com", { fetch, apiBase: API });
    expect(out).toEqual({ status: "reset_email_sent" });
  });

  it("edge4_normalizes_email", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "reset_email_sent" }));
    await requestPasswordReset("  M@Example.com ", { fetch, apiBase: API });
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string).email).toBe("m@example.com");
  });

  it("maps_transport_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    expect((await requestPasswordReset("m@example.com", { fetch, apiBase: API })).status).toBe("error");
  });
});

describe("submitReset", () => {
  it("ac6_maps_password_updated_and_forwards_tokenHash_and_password", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "password_updated" }));
    const out = await submitReset({ tokenHash: "tok123", password: "password1" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "password_updated" });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/identity/reset-password`);
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      tokenHash: "tok123",
      password: "password1",
    });
  });

  it("edge2_maps_expired_or_used_token", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "expired_or_used" }));
    const out = await submitReset({ tokenHash: "old", password: "password1" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "expired_or_used" });
  });

  it("edge2_missing_token_short_circuits_to_invalid_without_a_network_call", async () => {
    const fetch = vi.fn();
    const out = await submitReset({ tokenHash: "", password: "password1" }, { fetch, apiBase: API });
    expect(out).toEqual({ status: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("maps_transport_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    expect((await submitReset({ tokenHash: "t", password: "password1" }, { fetch, apiBase: API })).status).toBe("error");
  });
});

describe("validateReset", () => {
  it("ac6_rejects_short_password_boundary", () => {
    expect(validateReset({ password: "short12", confirm: "short12" }).password).toBe(
      "reset.error.passwordTooShort",
    );
  });
  it("ac6_accepts_exactly_8_chars", () => {
    expect(validateReset({ password: "12345678", confirm: "12345678" })).toEqual({});
  });
  it("flags_confirm_mismatch", () => {
    expect(validateReset({ password: "password1", confirm: "password2" }).confirm).toBe(
      "reset.error.confirmMismatch",
    );
  });
});
