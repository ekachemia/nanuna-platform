import { describe, expect, it, vi } from "vitest";
import {
  authzFetch,
  AuthzRedirect,
  authzRedirectTarget,
  FORBIDDEN_ROUTE,
} from "../../lib/auth/authz-fetch";
import { sanitizeReturnTo, buildExpiredLoginUrl } from "../../lib/auth/return-to";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("authzFetch — client enforcement behavior", () => {
  it("ac6: a 403 {forbidden} routes to /403 and stops the caller", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse(403, { status: "forbidden" }));

    await expect(
      authzFetch("/v1/children/x", undefined, {
        fetch: fetch as unknown as typeof globalThis.fetch,
        redirect,
        currentPath: "/app/children/x",
      }),
    ).rejects.toBeInstanceOf(AuthzRedirect);

    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith(FORBIDDEN_ROUTE);
  });

  it("edge1: a foreign-row 403 is indistinguishable from a missing-row 403 (same route)", async () => {
    const targets: string[] = [];
    const make = (label: string) =>
      authzFetch("/v1/children/" + label, undefined, {
        fetch: vi
          .fn()
          .mockResolvedValue(jsonResponse(403, { status: "forbidden" })) as unknown as typeof globalThis.fetch,
        redirect: (t) => targets.push(t),
        currentPath: "/app",
      }).catch(() => {});

    await make("foreign");
    await make("missing");
    expect(targets).toEqual([FORBIDDEN_ROUTE, FORBIDDEN_ROUTE]);
  });

  it("edge4: a 401 {session_expired} routes to /login?expired=1 with the return path", async () => {
    const redirect = vi.fn();
    const fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse(401, { status: "session_expired" }));

    await authzFetch("/v1/visits", undefined, {
      fetch: fetch as unknown as typeof globalThis.fetch,
      redirect,
      currentPath: "/app/visits",
    }).catch(() => {});

    const target = redirect.mock.calls[0]?.[0] as string;
    expect(target).toContain("/login?");
    expect(target).toContain("expired=1");
    expect(target).toContain("returnTo=%2Fapp%2Fvisits");
  });

  it("passes a 2xx response through untouched (no redirect)", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true }));

    const res = await authzFetch("/v1/children", undefined, {
      fetch: fetch as unknown as typeof globalThis.fetch,
      redirect,
      currentPath: "/app",
    });

    expect(res.status).toBe(200);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("does not redirect on a 403 whose body is not a uniform authz shape", async () => {
    const redirect = vi.fn();
    const fetch = vi.fn().mockResolvedValue(jsonResponse(403, { message: "nope" }));

    const res = await authzFetch("/v1/children", undefined, {
      fetch: fetch as unknown as typeof globalThis.fetch,
      redirect,
      currentPath: "/app",
    });

    expect(res.status).toBe(403);
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("authzRedirectTarget", () => {
  it("maps forbidden -> /403", () => {
    expect(authzRedirectTarget("forbidden", "/app")).toBe(FORBIDDEN_ROUTE);
  });
  it("maps session_expired -> expired login with return path", () => {
    expect(authzRedirectTarget("session_expired", "/app/x")).toBe(
      buildExpiredLoginUrl("/app/x"),
    );
  });
});

describe("sanitizeReturnTo — open-redirect defense", () => {
  it("keeps a same-origin path", () => {
    expect(sanitizeReturnTo("/app/visits?tab=open")).toBe("/app/visits?tab=open");
  });
  it("rejects absolute and protocol-relative urls", () => {
    expect(sanitizeReturnTo("https://evil.test")).toBeNull();
    expect(sanitizeReturnTo("//evil.test")).toBeNull();
    expect(sanitizeReturnTo("http:/evil")).toBeNull();
  });
  it("rejects the login route itself (no loop) and empties", () => {
    expect(sanitizeReturnTo("/login?expired=1")).toBeNull();
    expect(sanitizeReturnTo(null)).toBeNull();
    expect(sanitizeReturnTo("")).toBeNull();
  });
  it("rejects backslash tricks", () => {
    expect(sanitizeReturnTo("/\\evil.test")).toBeNull();
  });
});

describe("buildExpiredLoginUrl", () => {
  it("always carries expired=1; adds returnTo only when safe", () => {
    expect(buildExpiredLoginUrl("/app")).toBe("/login?expired=1&returnTo=%2Fapp");
    expect(buildExpiredLoginUrl("https://evil.test")).toBe("/login?expired=1");
    expect(buildExpiredLoginUrl(null)).toBe("/login?expired=1");
  });
});
