import { NextRequest, NextResponse } from "next/server";
import { MYSALON_BASE } from "../../../../lib/mysalon/config";

/**
 * Our own door to MySalon. The browser talks to this route; this route (running on the
 * server) talks to MySalon with the secret key, which never reaches the browser.
 * Only the five booking endpoints are allowed through.
 */
export const dynamic = "force-dynamic";

const ALLOWED: Record<string, "GET" | "POST"> = {
  salon: "GET",
  employees: "GET",
  slots: "GET",
  otp: "POST",
  bookings: "POST",
};

async function forward(req: NextRequest, path: string[]) {
  const first = path[0] ?? "";
  if (path.length !== 1 || ALLOWED[first] !== req.method) {
    return NextResponse.json({ message: "Not found", code: "not_found" }, { status: 404 });
  }
  const key = process.env.MYSALON_SECRET_KEY;
  if (!key) {
    return NextResponse.json(
      { message: "MYSALON_SECRET_KEY is not set on the server", code: "server_not_configured" },
      { status: 500 },
    );
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  const idem = req.headers.get("idempotency-key");
  if (idem) headers["Idempotency-Key"] = idem;
  let body: string | undefined;
  if (req.method === "POST") {
    body = await req.text();
    if (body.length > 4000) return NextResponse.json({ message: "Too large", code: "validation" }, { status: 422 });
    headers["Content-Type"] = "application/json";
  }
  try {
    const res = await fetch(`${MYSALON_BASE}/${first}${req.nextUrl.search}`, { method: req.method, headers, body, cache: "no-store" });
    const text = await res.text();
    return new NextResponse(text, { status: res.status, headers: { "Content-Type": res.headers.get("content-type") ?? "application/json" } });
  } catch {
    return NextResponse.json({ message: "MySalon unreachable", code: "upstream_unreachable" }, { status: 502 });
  }
}

type Ctx = { params: { path: string[] } };
export const GET = (req: NextRequest, { params }: Ctx) => forward(req, params.path);
export const POST = (req: NextRequest, { params }: Ctx) => forward(req, params.path);
