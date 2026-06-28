import { describe, expect, it, vi } from "vitest";
import { submitSignup, resendVerification } from "../../lib/identity/signup";

/**
 * FE binding to the merged backend identity endpoints (us_mother_signup):
 *   POST /v1/identity/signup        -> { status: 'verification_sent' | 'already_registered' }
 *   POST /v1/identity/verify/resend -> { status: 'verification_sent' }
 * Fetch is injected so the contract mapping is testable without a network/browser.
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 202): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("submitSignup", () => {
  it("ac1_maps_verification_sent_to_check_email_outcome", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "verification_sent" }));
    const out = await submitSignup(
      { email: "m@example.com", password: "password1" },
      { fetch, apiBase: API },
    );
    expect(out).toEqual({ status: "verification_sent" });
    const call = fetch.mock.calls[0]!;
    const url = call[0] as string;
    const init = call[1] as RequestInit;
    expect(url).toBe(`${API}/v1/identity/signup`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      email: "m@example.com",
      password: "password1",
    });
  });

  it("ac4_maps_already_registered_outcome_explicitly", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "already_registered" }));
    const out = await submitSignup(
      { email: "taken@example.com", password: "password1" },
      { fetch, apiBase: API },
    );
    expect(out.status).toBe("already_registered");
  });

  it("edge5_normalizes_email_before_sending", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "verification_sent" }));
    await submitSignup(
      { email: "  M@Example.com ", password: "password1" },
      { fetch, apiBase: API },
    );
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string).email).toBe(
      "m@example.com",
    );
  });

  it("surfaces_a_server_error_outcome_on_non_2xx", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await submitSignup(
      { email: "m@example.com", password: "password1" },
      { fetch, apiBase: API },
    );
    expect(out.status).toBe("error");
  });
});

describe("resendVerification", () => {
  it("ac5_posts_to_resend_and_maps_verification_sent", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "verification_sent" }));
    const out = await resendVerification("m@example.com", { fetch, apiBase: API });
    expect(out.status).toBe("verification_sent");
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/identity/verify/resend`);
  });

  it("ac5_normalizes_email_and_maps_error_on_failure", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await resendVerification("  M@Example.com ", { fetch, apiBase: API });
    expect(out.status).toBe("error");
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string).email).toBe(
      "m@example.com",
    );
  });
});
