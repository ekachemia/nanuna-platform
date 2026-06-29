import { describe, expect, it, vi } from "vitest";
import { validateAddChild, type AddChildFormValues } from "../../lib/profiles/children";
import {
  buildCreateOnBehalfBody,
  submitArchiveOnBehalf,
  submitCreateOnBehalf,
  submitUpdateOnBehalf,
  validateMotherId,
} from "../../lib/profiles/reception";

/**
 * FE binding for the reception (operator-on-behalf) desk variant
 * (us_reception_manage_child). Fetch is injected so the contract mapping +
 * target-mother validation are testable without a network or browser. The
 * operator routes go through authzFetch (deps.authz); a 2xx/4xx-body response
 * never redirects, so a no-op redirect is passed — the AC-4 403-redirect path is
 * covered by the e2e test against a real 403 body.
 */

const API = "http://api.test";
const MOTHER = "11111111-1111-1111-1111-111111111111";
const NOW = new Date("2026-06-29T00:00:00.000Z");
const RECEPTION = `${API}/v1/profiles/reception/children`;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const authz = (fetch: typeof globalThis.fetch) => ({
  fetch,
  redirect: vi.fn(),
  currentPath: "/console/children",
});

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

const CHILD = {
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

describe("validateMotherId (EDGE-1 / EDGE-2 client guard)", () => {
  it("rejects a blank id as required", () => {
    expect(validateMotherId("   ")).toBe("reception.mother.error.required");
  });

  it("rejects a non-uuid id as invalid", () => {
    expect(validateMotherId("not-a-uuid")).toBe("reception.mother.error.invalid");
  });

  it("accepts a valid uuid (ready to confirm)", () => {
    expect(validateMotherId(`  ${MOTHER}  `)).toBeNull();
  });
});

describe("buildCreateOnBehalfBody (AC-1 / D-4)", () => {
  it("includes the CONFIRMED target motherId plus the self-service fields", () => {
    const body = buildCreateOnBehalfBody(`  ${MOTHER} `, form({ allergies: "peanuts" }), null);
    expect(body.motherId).toBe(MOTHER); // trimmed, confirmed target — never the operator's
    expect(body.name).toBe("Nino");
    expect(body.dateOfBirth).toBe("2022-05-01");
    expect(body.allergies).toBe("peanuts");
  });

  it("never carries an actorId field (audit actor is server-derived — EDGE-4)", () => {
    const body = buildCreateOnBehalfBody(MOTHER, form(), null);
    expect("actorId" in body).toBe(false);
    expect("actor_user_id" in body).toBe(false);
  });

  it("omits empty optionals and only includes a non-empty photo PATH", () => {
    const body = buildCreateOnBehalfBody(MOTHER, form(), "");
    expect("allergies" in body).toBe(false);
    expect("photoUrl" in body).toBe(false);
  });
});

describe("AC-3 field rules reuse self-service validation verbatim", () => {
  it("requires name + a plausible past DOB, same as self-service", () => {
    const bad = validateAddChild(form({ name: "", dateOfBirth: "" }), NOW);
    expect(bad.name).toBe("children.add.error.nameRequired");
    expect(bad.dateOfBirth).toBe("children.add.error.dobRequired");
    expect(validateAddChild(form(), NOW)).toEqual({});
  });
});

describe("submitCreateOnBehalf (AC-1 / EDGE-2)", () => {
  it("maps 201 to created with the child owned by the target mother", async () => {
    let sent: { url: string; body: unknown } | null = null;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      sent = { url, body: JSON.parse(String(init?.body)) };
      return jsonResponse(CHILD, 201);
    }) as unknown as typeof globalThis.fetch;

    const out = await submitCreateOnBehalf(buildCreateOnBehalfBody(MOTHER, form(), null), {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });

    expect(out.status === "created" && out.child.motherId).toBe(MOTHER);
    expect(sent!.url).toBe(RECEPTION);
    expect((sent!.body as { motherId: string }).motherId).toBe(MOTHER);
  });

  it("maps 409 mother_not_found (target has no role='mother' account — EDGE-2)", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ status: "mother_not_found" }, 409),
    ) as unknown as typeof globalThis.fetch;
    const out = await submitCreateOnBehalf({ motherId: MOTHER, name: "x", dateOfBirth: "2022-01-01" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("mother_not_found");
  });

  it("maps a 400 to validation_error with field keys", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ status: "invalid_request", fields: [{ path: "name", message: "required" }] }, 400),
    ) as unknown as typeof globalThis.fetch;
    const out = await submitCreateOnBehalf({ motherId: MOTHER }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status === "validation_error" && out.errors.name).toBe("required");
  });
});

describe("submitUpdateOnBehalf (AC-2)", () => {
  it("PATCHes the reception child route and maps 200 to updated", async () => {
    let url = "";
    const fetch = vi.fn(async (u: string) => {
      url = u;
      return jsonResponse({ ...CHILD, name: "Nina" }, 200);
    }) as unknown as typeof globalThis.fetch;
    const out = await submitUpdateOnBehalf("c1", { name: "Nina" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(url).toBe(`${RECEPTION}/c1`);
    expect(out.status === "updated" && out.child.name).toBe("Nina");
  });

  it("maps a 404 to not_found (no disclosure — EDGE-1)", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 404 })) as unknown as typeof globalThis.fetch;
    const out = await submitUpdateOnBehalf("c1", { name: "x" }, {
      apiBase: API,
      fetch,
      authz: authz(fetch),
    });
    expect(out.status).toBe("not_found");
  });
});

describe("submitArchiveOnBehalf (AC-5 / EDGE-2)", () => {
  it("maps the archived body status", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ status: "archived", childId: "c1", archivedAt: "2026-06-29T00:00:00Z" }, 200),
    ) as unknown as typeof globalThis.fetch;
    const out = await submitArchiveOnBehalf("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("archived");
  });

  it("maps child_in_care (a 200 body status — release first, AC-5)", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ status: "child_in_care", childId: "c1", archivedAt: null }, 200),
    ) as unknown as typeof globalThis.fetch;
    const out = await submitArchiveOnBehalf("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("child_in_care");
  });

  it("maps already_archived (idempotent neutral — EDGE-2)", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse({ status: "already_archived", childId: "c1", archivedAt: "2026-06-29T00:00:00Z" }, 200),
    ) as unknown as typeof globalThis.fetch;
    const out = await submitArchiveOnBehalf("c1", { apiBase: API, fetch, authz: authz(fetch) });
    expect(out.status).toBe("already_archived");
  });
});
