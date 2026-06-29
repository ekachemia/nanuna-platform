import { describe, expect, it, vi } from "vitest";
import {
  buildUpdateBody,
  childToFormValues,
  getChild,
  isArchived,
  isNoChange,
  submitArchiveChild,
  submitUpdateChild,
  validateAddChild,
  type AddChildFormValues,
  type ChildResponse,
} from "../../lib/profiles/children";

/**
 * FE binding to the merged edit + archive backend (us_edit_child_profile). Fetch is
 * injected so the partial-diff body builder, the three archive outcomes, and the
 * single-child resolve are testable without a network or browser. The mother-gated
 * calls route through authzFetch (deps.authz); the AC-3/EDGE-1 redirect path is
 * covered by the e2e tests against a real 403 body.
 */

const API = "http://api.test";
const MOTHER = "11111111-1111-1111-1111-111111111111";
const NOW = new Date("2026-06-29T00:00:00.000Z");

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const noAuthz = { redirect: vi.fn(), currentPath: "/app/children" } as const;
const authz = (fetch: typeof globalThis.fetch) => ({ fetch, ...noAuthz });

const CHILD: ChildResponse = {
  id: "c1",
  motherId: MOTHER,
  name: "Nino",
  dateOfBirth: "2022-05-01",
  allergies: "peanuts",
  medicalNotes: null,
  specialNeeds: null,
  preferences: "naps at 1pm",
  photoUrl: null,
  archivedAt: null,
  createdAt: "2026-06-29T00:00:00Z",
  updatedAt: "2026-06-29T00:00:00Z",
};

function form(overrides: Partial<AddChildFormValues> = {}): AddChildFormValues {
  return { ...childToFormValues(CHILD), ...overrides };
}

describe("childToFormValues (pre-fill, AC-1)", () => {
  it("ac1_prefills_each_field_and_maps_null_to_empty_string", () => {
    expect(childToFormValues(CHILD)).toEqual({
      name: "Nino",
      dateOfBirth: "2022-05-01",
      allergies: "peanuts",
      medicalNotes: "",
      specialNeeds: "",
      preferences: "naps at 1pm",
    });
  });
});

describe("buildUpdateBody (AC-1 / EDGE-3 / EDGE-4)", () => {
  it("ac1_only_changed_fields_are_sent_and_never_mother_id", () => {
    const body = buildUpdateBody(CHILD, form({ preferences: "naps at 2pm" }));
    expect(body).toEqual({ preferences: "naps at 2pm" });
    expect(body).not.toHaveProperty("motherId");
    expect(body).not.toHaveProperty("allergies");
  });

  it("edge3_no_actual_change_is_a_no_op_empty_body", () => {
    expect(buildUpdateBody(CHILD, form())).toEqual({});
    expect(isNoChange(CHILD, form())).toBe(true);
  });

  it("edge4_clearing_a_previously_set_sensitive_field_sends_explicit_null", () => {
    // allergies was "peanuts" -> blank: must send null, not omit (audited clear).
    const body = buildUpdateBody(CHILD, form({ allergies: "" }));
    expect(body).toEqual({ allergies: null });
  });

  it("edge4_setting_a_previously_empty_sensitive_field_sends_the_value", () => {
    const body = buildUpdateBody(CHILD, form({ medicalNotes: "asthma" }));
    expect(body).toEqual({ medicalNotes: "asthma" });
  });

  it("ac1_name_is_trimmed_and_change_to_name_dob_emitted", () => {
    const body = buildUpdateBody(CHILD, form({ name: "  Ana  ", dateOfBirth: "2021-01-01" }));
    expect(body).toEqual({ name: "Ana", dateOfBirth: "2021-01-01" });
  });
});

describe("validateAddChild reused on edit (AC-1)", () => {
  it("ac1_invalid_merged_result_blocked_blank_name", () => {
    expect(validateAddChild(form({ name: "" }), NOW).name).toBe("children.add.error.nameRequired");
  });

  it("ac1_invalid_merged_result_blocked_future_dob", () => {
    expect(validateAddChild(form({ dateOfBirth: "2099-01-01" }), NOW).dateOfBirth).toBe(
      "children.add.error.dobInvalid",
    );
  });
});

describe("submitUpdateChild (AC-1 / EDGE-1)", () => {
  it("ac1_maps_200_to_updated_and_patches_the_right_path", async () => {
    const updated = { ...CHILD, preferences: "naps at 2pm" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(updated, 200));
    const out = await submitUpdateChild("c1", { preferences: "naps at 2pm" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "updated", child: updated });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/profiles/children/c1`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
  });

  it("ac1_maps_400_field_errors", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(
        { status: "invalid_request", fields: [{ path: "name", message: "min" }] },
        400,
      ),
    );
    const out = await submitUpdateChild("c1", { name: "" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "validation_error", errors: { name: "min" } });
  });

  it("edge1_maps_404_to_not_found_no_disclosure", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    const out = await submitUpdateChild("other", { name: "x" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "not_found" });
  });

  it("maps_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await submitUpdateChild("c1", { name: "x" }, { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

describe("getChild via active list (AC-4 / EDGE-1)", () => {
  it("ac1_resolves_a_child_present_in_the_active_list", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ children: [CHILD] }));
    const out = await getChild("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", child: CHILD });
  });

  it("ac4_archived_or_unknown_child_is_not_found_no_enumeration", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ children: [CHILD] }));
    const out = await getChild("missing", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "not_found" });
  });

  it("maps_list_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await getChild("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

describe("submitArchiveChild (AC-3 / AC-5 / EDGE-2)", () => {
  it("ac3_maps_archived_status", async () => {
    const body = { status: "archived", childId: "c1", archivedAt: "2026-06-29T00:00:00Z" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(body, 200));
    const out = await submitArchiveChild("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "archived", response: body });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/profiles/children/c1/archive`);
    expect((fetch.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });

  it("ac5_maps_child_in_care_from_a_200_body_status_not_an_http_error", async () => {
    const body = { status: "child_in_care", childId: "c1", archivedAt: null };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(body, 200));
    const out = await submitArchiveChild("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "child_in_care", response: body });
  });

  it("edge2_maps_already_archived_idempotent", async () => {
    const body = { status: "already_archived", childId: "c1", archivedAt: "2026-01-01T00:00:00Z" };
    const fetch = vi.fn().mockResolvedValue(jsonResponse(body, 200));
    const out = await submitArchiveChild("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "already_archived", response: body });
  });

  it("edge1_maps_404_to_not_found", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    const out = await submitArchiveChild("other", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "not_found" });
  });

  it("maps_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await submitArchiveChild("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

describe("isArchived (AC-4 indicator)", () => {
  it("ac4_true_only_when_archived_at_is_set", () => {
    expect(isArchived({ archivedAt: null })).toBe(false);
    expect(isArchived({ archivedAt: "2026-06-29T00:00:00Z" })).toBe(true);
  });
});
