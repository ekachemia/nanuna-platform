import { describe, expect, it, vi } from "vitest";
import {
  listStaff,
  submitChangeRole,
  submitCreateStaff,
  submitSetPassword,
  validateCreateStaff,
  validateSetPassword,
  type StaffUser,
} from "../../lib/identity/staff";

/**
 * FE binding to the merged backend identity staff endpoints (us_staff_accounts).
 * Fetch is injected so the contract mapping is testable without a network/browser.
 * The admin-gated calls route through authzFetch (deps.authz); we pass a no-op
 * redirect since 2xx responses never redirect — the AC-3 redirect path is covered
 * by the e2e tests against a real 403 body.
 */
const API = "http://api.test";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/console/staff" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const SAMPLE: StaffUser = {
  id: "u1",
  email: "a@x.com",
  role: "reception_admin",
  status: "invite_pending",
  createdAt: "2026-06-28T00:00:00Z",
};

describe("listStaff", () => {
  it("ac3_returns_staff_array_on_ok", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ staff: [SAMPLE] }));
    const out = await listStaff({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", staff: [SAMPLE] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/identity/staff`);
  });

  it("maps_a_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listStaff({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

describe("validateCreateStaff", () => {
  it("ac1_requires_a_valid_email", () => {
    expect(validateCreateStaff({ email: "", role: "nanuna" }).email).toBe(
      "staff.create.error.emailRequired",
    );
    expect(validateCreateStaff({ email: "nope", role: "nanuna" }).email).toBe(
      "staff.create.error.emailInvalid",
    );
  });

  it("edge2_role_must_be_an_operator_role_only", () => {
    // Blank, mother, admin, or unknown all rejected — only reception_admin/nanuna pass.
    expect(validateCreateStaff({ email: "a@x.com", role: "" }).role).toBe(
      "staff.create.error.roleRequired",
    );
    expect(
      validateCreateStaff({ email: "a@x.com", role: "admin" as never }).role,
    ).toBe("staff.create.error.roleRequired");
    expect(
      validateCreateStaff({ email: "a@x.com", role: "mother" as never }).role,
    ).toBe("staff.create.error.roleRequired");
    expect(validateCreateStaff({ email: "a@x.com", role: "reception_admin" })).toEqual({});
    expect(validateCreateStaff({ email: "a@x.com", role: "nanuna" })).toEqual({});
  });
});

describe("submitCreateStaff", () => {
  it("ac1_maps_invited_and_normalizes_email", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invited", user: SAMPLE }, 201));
    const out = await submitCreateStaff(
      { email: "  A@X.com ", role: "reception_admin" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "invited", user: SAMPLE });
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toEqual({ email: "a@x.com", role: "reception_admin" });
  });

  it("edge1_maps_email_in_use", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "email_in_use" }, 201));
    const out = await submitCreateStaff(
      { email: "taken@x.com", role: "nanuna" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("email_in_use");
  });

  it("maps_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await submitCreateStaff(
      { email: "a@x.com", role: "nanuna" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("error");
  });
});

describe("submitChangeRole", () => {
  it("ac4_maps_role_changed_with_before_after", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ status: "role_changed", from: "reception_admin", to: "nanuna" }),
      );
    const out = await submitChangeRole(
      { id: "u1", role: "nanuna" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out).toEqual({ status: "role_changed", from: "reception_admin", to: "nanuna" });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/identity/staff/u1/role`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
  });

  it("edge4_maps_last_admin_protected", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "last_admin_protected" }));
    const out = await submitChangeRole(
      { id: "u1", role: "nanuna" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("last_admin_protected");
  });

  it("maps_not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "not_found" }));
    const out = await submitChangeRole(
      { id: "ghost", role: "nanuna" },
      { apiBase: API, fetch, authz: authz(fetch) },
    );
    expect(out.status).toBe("not_found");
  });
});

describe("validateSetPassword", () => {
  it("ac2_min8_boundary_and_match", () => {
    expect(validateSetPassword({ password: "short12", confirm: "short12" }).password).toBe(
      "staff.accept.error.passwordTooShort",
    ); // 7 chars
    expect(validateSetPassword({ password: "password", confirm: "password" })).toEqual({}); // 8 chars
    expect(validateSetPassword({ password: "password1", confirm: "nope" }).confirm).toBe(
      "staff.accept.error.confirmMismatch",
    );
  });
});

describe("submitSetPassword", () => {
  it("ac2_maps_password_set_and_forwards_token_hash", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "password_set" }));
    const out = await submitSetPassword(
      { tokenHash: "tok123", password: "password1" },
      { apiBase: API, fetch },
    );
    expect(out.status).toBe("password_set");
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      tokenHash: "tok123",
      password: "password1",
    });
  });

  it("edge3_maps_invite_expired_or_used", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ status: "invite_expired_or_used" }));
    const out = await submitSetPassword(
      { tokenHash: "old", password: "password1" },
      { apiBase: API, fetch },
    );
    expect(out.status).toBe("invite_expired_or_used");
  });

  it("edge3_missing_token_short_circuits_without_network", async () => {
    const fetch = vi.fn();
    const out = await submitSetPassword(
      { tokenHash: "", password: "password1" },
      { apiBase: API, fetch },
    );
    expect(out.status).toBe("invite_expired_or_used");
    expect(fetch).not.toHaveBeenCalled();
  });
});
