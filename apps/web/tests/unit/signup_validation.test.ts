import { describe, expect, it } from "vitest";
import { validateSignup, PASSWORD_MIN } from "../../lib/identity/signup";

/**
 * Pure FE signup-form validation (us_mother_signup). Mirrors the backend Zod
 * contract (email + password min 8, D-4 / AC-1) and adds the FE-only
 * confirm-password match. UI rendering is exercised in tests/e2e/signup.spec.ts;
 * this asserts the validation logic the form drives.
 */
describe("validateSignup", () => {
  const ok = { email: "m@example.com", password: "password1", confirm: "password1" };

  it("ac1_accepts_valid_email_and_8char_password", () => {
    const errors = validateSignup(ok);
    expect(errors).toEqual({});
  });

  it("d4_password_min_8_boundary", () => {
    expect(PASSWORD_MIN).toBe(8);
    // exactly 8 passes
    expect(validateSignup({ ...ok, password: "12345678", confirm: "12345678" }).password).toBeUndefined();
    // 7 rejected
    expect(validateSignup({ ...ok, password: "1234567", confirm: "1234567" }).password).toBeDefined();
  });

  it("ac1_requires_a_valid_email", () => {
    expect(validateSignup({ ...ok, email: "" }).email).toBeDefined();
    expect(validateSignup({ ...ok, email: "not-an-email" }).email).toBeDefined();
  });

  it("requires_confirm_to_match_password", () => {
    expect(validateSignup({ ...ok, confirm: "different1" }).confirm).toBeDefined();
  });

  it("edge5_trims_and_lowercases_email_before_validating", () => {
    // "M@Example.com " is the same address as m@example.com (EDGE-5).
    const errors = validateSignup({ ...ok, email: "  M@Example.com " });
    expect(errors.email).toBeUndefined();
  });
});
