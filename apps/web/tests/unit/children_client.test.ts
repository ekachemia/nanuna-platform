import { describe, expect, it, vi } from "vitest";
import {
  buildCreateBody,
  buildPhotoPath,
  FREE_TEXT_MAX,
  isAcceptablePhoto,
  isPlausibleDob,
  listChildren,
  PHOTO_MAX_BYTES,
  submitCreateChild,
  uploadChildPhoto,
  validateAddChild,
  type AddChildFormValues,
  type ChildResponse,
} from "../../lib/profiles/children";

/**
 * FE binding to the merged backend profiles endpoints (us_create_child_profile).
 * Fetch + the Storage uploader are injected so the contract mapping, form
 * validation, and the non-blocking photo flow are testable without a network,
 * browser, or Supabase. The mother-gated calls route through authzFetch
 * (deps.authz); a no-op redirect is passed since 2xx/4xx-validation responses
 * never redirect — the AC-3 redirect path is covered by the e2e tests against a
 * real 403 body.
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

function form(overrides: Partial<AddChildFormValues> = {}): AddChildFormValues {
  return {
    name: "Nino",
    dateOfBirth: "2022-05-01",
    allergies: "",
    medicalNotes: "",
    specialNeeds: "",
    preferences: "",
    ...overrides,
  };
}

const SAMPLE: ChildResponse = {
  id: "c1",
  motherId: MOTHER,
  name: "Nino",
  dateOfBirth: "2022-05-01",
  allergies: null,
  medicalNotes: null,
  specialNeeds: null,
  preferences: null,
  photoUrl: null,
  archivedAt: null,
  createdAt: "2026-06-29T00:00:00Z",
  updatedAt: "2026-06-29T00:00:00Z",
};

describe("isPlausibleDob (EDGE-1)", () => {
  it("ac4_today_passes_tomorrow_rejected", () => {
    expect(isPlausibleDob("2026-06-29", NOW)).toBe(true); // today
    expect(isPlausibleDob("2026-06-30", NOW)).toBe(false); // tomorrow (future)
  });

  it("edge1_implausibly_old_rejected_at_18y_boundary", () => {
    expect(isPlausibleDob("2008-06-29", NOW)).toBe(true); // exactly 18y
    expect(isPlausibleDob("2008-06-28", NOW)).toBe(false); // just over 18y
  });

  it("rejects_non_calendar_and_malformed_dates", () => {
    expect(isPlausibleDob("2026-02-31", NOW)).toBe(false);
    expect(isPlausibleDob("not-a-date", NOW)).toBe(false);
    expect(isPlausibleDob("2022-5-1", NOW)).toBe(false);
  });
});

describe("validateAddChild (AC-4 / EDGE-1 / EDGE-4)", () => {
  it("ac1_required_only_is_valid", () => {
    expect(validateAddChild(form(), NOW)).toEqual({});
  });

  it("ac4_blank_or_whitespace_name_is_required", () => {
    expect(validateAddChild(form({ name: "" }), NOW).name).toBe("children.add.error.nameRequired");
    expect(validateAddChild(form({ name: "   " }), NOW).name).toBe(
      "children.add.error.nameRequired",
    );
  });

  it("ac4_missing_dob_is_required", () => {
    expect(validateAddChild(form({ dateOfBirth: "" }), NOW).dateOfBirth).toBe(
      "children.add.error.dobRequired",
    );
  });

  it("edge1_future_dob_is_invalid_no_row", () => {
    expect(validateAddChild(form({ dateOfBirth: "2026-06-30" }), NOW).dateOfBirth).toBe(
      "children.add.error.dobInvalid",
    );
  });

  it("edge4_freetext_at_2000_passes_2001_rejected", () => {
    const at = "a".repeat(FREE_TEXT_MAX);
    const over = "a".repeat(FREE_TEXT_MAX + 1);
    expect(validateAddChild(form({ allergies: at }), NOW).allergies).toBeUndefined();
    expect(validateAddChild(form({ allergies: over }), NOW).allergies).toBe(
      "children.add.error.textTooLong",
    );
    expect(validateAddChild(form({ medicalNotes: over }), NOW).medicalNotes).toBe(
      "children.add.error.textTooLong",
    );
  });
});

describe("buildCreateBody (AC-1 / AC-2 / §3)", () => {
  it("ac1_omits_empty_optionals_and_never_sends_mother_id", () => {
    const body = buildCreateBody(form(), null);
    expect(body).toEqual({ name: "Nino", dateOfBirth: "2022-05-01" });
    expect(body).not.toHaveProperty("motherId");
    expect(body).not.toHaveProperty("allergies");
  });

  it("ac2_includes_supplied_optionals_and_photo_path", () => {
    const body = buildCreateBody(
      form({ allergies: "peanuts", medicalNotes: "asthma", preferences: "naps at 1pm" }),
      `${MOTHER}/abc.jpg`,
    );
    expect(body.allergies).toBe("peanuts");
    expect(body.medicalNotes).toBe("asthma");
    expect(body.preferences).toBe("naps at 1pm");
    expect(body.photoUrl).toBe(`${MOTHER}/abc.jpg`);
  });

  it("trims_name_and_drops_whitespace_only_optionals", () => {
    const body = buildCreateBody(form({ name: "  Ana  ", specialNeeds: "   " }), null);
    expect(body.name).toBe("Ana");
    expect(body).not.toHaveProperty("specialNeeds");
  });
});

describe("listChildren (AC-1 / AC-3 / AC-5)", () => {
  it("ac1_returns_children_array_on_ok", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ children: [SAMPLE] }));
    const out = await listChildren({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out).toEqual({ status: "ok", children: [SAMPLE] });
    expect(fetch.mock.calls[0]![0]).toBe(`${API}/v1/profiles/children`);
  });

  it("ac5_returns_multiple_children", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ children: [SAMPLE, { ...SAMPLE, id: "c2" }] }));
    const out = await listChildren({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status === "ok" && out.children).toHaveLength(2);
  });

  it("maps_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ message: "boom" }, 500));
    const out = await listChildren({ apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("error");
  });
});

describe("submitCreateChild (AC-1 / AC-2 / AC-4)", () => {
  it("ac1_maps_201_created", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(SAMPLE, 201));
    const out = await submitCreateChild(buildCreateBody(form(), null), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "created", child: SAMPLE });
    const sent = JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toEqual({ name: "Nino", dateOfBirth: "2022-05-01" });
  });

  it("ac4_maps_zod_invalid_request_to_field_errors", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(
        { status: "invalid_request", fields: [{ path: "dateOfBirth", message: "not_in_future" }] },
        400,
      ),
    );
    const out = await submitCreateChild({ name: "x", dateOfBirth: "2026-12-01" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out).toEqual({ status: "validation_error", errors: { dateOfBirth: "not_in_future" } });
  });

  it("maps_service_validation_error_shape_for_photo_prefix", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(
        { status: "validation_error", errors: { photoUrl: "must be a path under your own prefix" } },
        400,
      ),
    );
    const out = await submitCreateChild({ name: "x", dateOfBirth: "2022-01-01", photoUrl: "other/x.jpg" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("validation_error");
  });

  it("maps_transport_fault_to_error", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    const out = await submitCreateChild({ name: "x", dateOfBirth: "2022-01-01" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("error");
  });
});

describe("photo upload (EDGE-3 / D-1)", () => {
  const jpg = () =>
    new File([new Uint8Array(10)], "snap.JPG", { type: "image/jpeg" });

  it("d1_path_is_under_the_mothers_own_prefix", () => {
    expect(buildPhotoPath(MOTHER, "snap.JPG", "rand1")).toBe(`${MOTHER}/rand1.jpg`);
    expect(buildPhotoPath(MOTHER, "no-ext", "rand2")).toBe(`${MOTHER}/rand2.jpg`);
  });

  it("rejects_oversized_and_unsupported_types", () => {
    expect(isAcceptablePhoto(jpg())).toBe(true);
    const big = new File([new Uint8Array(PHOTO_MAX_BYTES + 1)], "big.png", { type: "image/png" });
    expect(isAcceptablePhoto(big)).toBe(false);
    const pdf = new File([new Uint8Array(1)], "x.pdf", { type: "application/pdf" });
    expect(isAcceptablePhoto(pdf)).toBe(false);
  });

  it("edge3_uploaded_returns_path_under_prefix", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const out = await uploadChildPhoto(jpg(), {
      motherId: MOTHER,
      upload,
      randomId: () => "rand3",
    });
    expect(out).toEqual({ status: "uploaded", path: `${MOTHER}/rand3.jpg` });
    expect(upload.mock.calls[0]![0]).toBe(`${MOTHER}/rand3.jpg`);
  });

  it("edge3_upload_failure_is_nonblocking_failed_not_throw", async () => {
    const upload = vi.fn().mockResolvedValue({ error: { message: "network" } });
    const out = await uploadChildPhoto(jpg(), { motherId: MOTHER, upload, randomId: () => "r" });
    expect(out.status).toBe("failed");
  });

  it("edge3_oversized_short_circuits_without_uploading", async () => {
    const upload = vi.fn();
    const big = new File([new Uint8Array(PHOTO_MAX_BYTES + 1)], "big.jpg", { type: "image/jpeg" });
    const out = await uploadChildPhoto(big, { motherId: MOTHER, upload, randomId: () => "r" });
    expect(out.status).toBe("failed");
    expect(upload).not.toHaveBeenCalled();
  });

  it("edge3_thrown_uploader_is_caught_as_failed", async () => {
    const upload = vi.fn().mockRejectedValue(new Error("boom"));
    const out = await uploadChildPhoto(jpg(), { motherId: MOTHER, upload, randomId: () => "r" });
    expect(out.status).toBe("failed");
  });
});
