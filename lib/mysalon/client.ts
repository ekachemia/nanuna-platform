/** The browser talks to our own server route (app/api/mysalon), which adds the secret key. */
const API = "/api/mysalon";

/** An error answer from MySalon (or a network failure, status 0). */
export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string[]>;
  constructor(status: number, code: string, message: string, fields: Record<string, string[]> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

async function call<T>(
  method: "GET" | "POST",
  path: string,
  opts: { body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "Network error");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON answer */
  }
  if (!res.ok) {
    const d = (data ?? {}) as { message?: string; code?: string; errors?: Record<string, string[]> };
    throw new ApiError(res.status, d.code ?? "unknown", d.message ?? res.statusText, d.errors ?? {});
  }
  return data as T;
}

export interface Pair {
  service_id: number;
  employee_id: number;
}

export const getSalon = () => call<unknown>("GET", "/salon");

export const getEmployees = (branchId: number, serviceIds: number[], date?: string) => {
  const q: Record<string, string> = { branch_id: String(branchId) };
  if (date) q.date = date;
  const url = new URLSearchParams(q);
  serviceIds.forEach((id) => url.append("service_ids[]", String(id)));
  return call<unknown>("GET", `/employees?${url.toString()}`);
};

export const getSlots = (date: string, pairs: Pair[]) => {
  const url = new URLSearchParams({ date });
  pairs.forEach((p, i) => {
    url.append(`items[${i}][service_id]`, String(p.service_id));
    url.append(`items[${i}][employee_id]`, String(p.employee_id));
  });
  return call<unknown>("GET", `/slots?${url.toString()}`);
};

export const sendOtp = (phone: string) => call<{ message?: string }>("POST", "/otp", { body: { phone } });

export interface BookingInput {
  branch_id: number;
  items: Pair[];
  date: string;
  time: string;
  full_name: string;
  phone: string;
  otp_code: string;
  notes?: string;
  payment_method: string;
  sms_locale: "ka" | "en";
}

export const createBooking = (input: BookingInput, idempotencyKey: string) =>
  call<{ message?: string; booking?: Record<string, unknown> }>("POST", "/bookings", {
    body: input,
    idempotencyKey,
  });
