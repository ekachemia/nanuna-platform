import { describe, expect, it, vi } from "vitest";
import { runVerifyOtp, mapVerifyError } from "../../lib/identity/verify-otp";

/**
 * Verification-link landing (us_mother_signup, AC-2 / EDGE-2/3/4). The emailed
 * link carries a Supabase token_hash; the app calls auth.verifyOtp and maps the
 * outcome to a user-facing result. Supabase client is injected so the mapping is
 * testable without a real token/browser.
 */
function clientReturning(result: { error: { message: string } | null }) {
  return {
    auth: { verifyOtp: vi.fn().mockResolvedValue(result) },
  } as any;
}

describe("runVerifyOtp", () => {
  it("ac2_maps_success_to_verified", async () => {
    const client = clientReturning({ error: null });
    const out = await runVerifyOtp(client, "good-token-hash");
    expect(out.status).toBe("verified");
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({
      type: "signup",
      token_hash: "good-token-hash",
    });
  });

  it("edge4_maps_missing_token_to_invalid_without_calling_supabase", async () => {
    const client = clientReturning({ error: null });
    const out = await runVerifyOtp(client, "");
    expect(out.status).toBe("invalid");
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("edge2_maps_expired_error_to_expired", async () => {
    const client = clientReturning({ error: { message: "Token has expired or is invalid" } });
    const out = await runVerifyOtp(client, "expired-token");
    expect(out.status).toBe("expired");
  });

  it("edge3_maps_already_confirmed_to_already_verified", async () => {
    const client = clientReturning({ error: { message: "Email link is invalid: user already confirmed" } });
    const out = await runVerifyOtp(client, "used-token");
    expect(out.status).toBe("already_verified");
  });

  it("edge4_maps_generic_error_to_invalid", async () => {
    const client = clientReturning({ error: { message: "something else" } });
    const out = await runVerifyOtp(client, "tampered");
    expect(out.status).toBe("invalid");
  });
});

describe("mapVerifyError", () => {
  it("classifies expired vs already-verified vs invalid", () => {
    expect(mapVerifyError("token has expired")).toBe("expired");
    expect(mapVerifyError("otp_expired")).toBe("expired");
    expect(mapVerifyError("user already confirmed")).toBe("already_verified");
    expect(mapVerifyError("malformed jwt")).toBe("invalid");
  });
});
