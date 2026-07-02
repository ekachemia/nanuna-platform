/**
 * FE binding for the bookable-resource console (us_providers_rooms) against the
 * MERGED backend scheduling surface (services/api/.../providers.controller.ts,
 * rooms.controller.ts):
 *   GET    /v1/scheduling/providers?status=active|inactive|all -> ListProvidersResponse
 *   POST   /v1/scheduling/providers                            -> Provider (201)
 *   PATCH  /v1/scheduling/providers/:id                        -> Provider (200)
 *   DELETE /v1/scheduling/providers/:id                        -> Provider (200, soft)
 *   POST   /v1/scheduling/providers/:id/activate               -> Provider (200)
 *   ... and the same five shapes for /v1/scheduling/rooms (rooms have no category, AC-2).
 *
 * All routes are reception_admin/admin only (RolesGuard + RLS, §3) — reads/writes
 * route through authzFetch so a non-operator (403) is redirected to /403 and resource
 * data is NEVER painted; the backend guard is the authoritative enforcement.
 *
 * Providers carry a `name` + a `category` from the SHARED service_category enum (D-2);
 * rooms carry a `name` only (AC-2). DELETE soft-deactivates (active = false, D-1);
 * duplicate display names are allowed (EDGE-3 — no client uniqueness check); blank
 * names (EDGE-4) and unrecognised categories (EDGE-2) are rejected client-side.
 *
 * Pure, dependency-light helpers so the contract mapping + form validation are
 * unit-testable without a browser (vitest env is node). UI lives in the
 * /console/catalog/resources route components, which drive these.
 */

import { authzFetch, type AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";

export { apiBase, type IdentityClientDeps };

// --- Contract types (mirror provider.dto.ts / room.dto.ts verbatim) ----------

/** Provider category enum — shared with services (D-2); invalid rejected (EDGE-2). */
export const PROVIDER_CATEGORIES = ["hair", "nail", "facial", "wellness"] as const;
export type ProviderCategory = (typeof PROVIDER_CATEGORIES)[number];

/** Name max length mirrors the backend Zod schema (PROVIDER_NAME_MAX / ROOM_NAME_MAX). */
export const NAME_MAX = 200;

/** Canonical provider read model (mirrors backend `Provider`). */
export interface Provider {
  id: string;
  name: string;
  category: ProviderCategory;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Canonical room read model (mirrors backend `Room`) — no category (AC-2). */
export interface Room {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ListStatus = "active" | "inactive" | "all";

type Deps = IdentityClientDeps & { authz: AuthzFetchDeps };

// --- Provider form values + validation ---------------------------------------

export interface ProviderFieldErrors {
  name?: "resources.form.error.nameRequired";
  category?: "resources.form.error.categoryRequired";
}

/** Raw (string) provider form values, as held in component state. */
export interface ProviderFormValues {
  name: string;
  category: ProviderCategory | "";
}

/** A validated, backend-shaped provider payload. */
export interface ProviderPayload {
  name: string;
  category: ProviderCategory;
}

/**
 * Validate the provider form (create or edit). Returns field errors keyed for i18n;
 * an empty object means submittable. Mirrors the backend Zod schema (name non-empty
 * ≤200, category in enum). Duplicate names are NOT checked — they are allowed (EDGE-3).
 */
export function validateProviderForm(values: ProviderFormValues): ProviderFieldErrors {
  const errors: ProviderFieldErrors = {};
  const name = values.name.trim();
  if (name.length === 0 || name.length > NAME_MAX)
    errors.name = "resources.form.error.nameRequired";
  // EDGE-2: category must be one of the enum values (the <select> offers only these).
  if (!PROVIDER_CATEGORIES.includes(values.category as ProviderCategory))
    errors.category = "resources.form.error.categoryRequired";
  return errors;
}

/**
 * Build the backend provider payload from validated form values. Throws if called on
 * invalid values (callers validate first) — keeps the mapping total.
 */
export function toProviderPayload(values: ProviderFormValues): ProviderPayload {
  if (!PROVIDER_CATEGORIES.includes(values.category as ProviderCategory))
    throw new Error("toProviderPayload called on invalid values");
  return { name: values.name.trim(), category: values.category as ProviderCategory };
}

// --- Room form values + validation -------------------------------------------

export interface RoomFieldErrors {
  name?: "resources.form.error.roomNameRequired";
}

/** Raw (string) room form values. Rooms have no category (AC-2). */
export interface RoomFormValues {
  name: string;
}

/** A validated, backend-shaped room payload. */
export interface RoomPayload {
  name: string;
}

/** Validate the room form. Only a non-empty name (EDGE-4); duplicates allowed (EDGE-3). */
export function validateRoomForm(values: RoomFormValues): RoomFieldErrors {
  const errors: RoomFieldErrors = {};
  const name = values.name.trim();
  if (name.length === 0 || name.length > NAME_MAX)
    errors.name = "resources.form.error.roomNameRequired";
  return errors;
}

/** Build the backend room payload from validated form values. */
export function toRoomPayload(values: RoomFormValues): RoomPayload {
  return { name: values.name.trim() };
}

// --- List --------------------------------------------------------------------

export type ListProvidersOutcome =
  | { status: "ok"; providers: Provider[] }
  | { status: "error" };

export async function listProviders(
  input: { status: ListStatus },
  deps: Deps,
): Promise<ListProvidersOutcome> {
  const url = `${deps.apiBase}/v1/scheduling/providers?status=${encodeURIComponent(input.status)}`;
  const res = await authzFetch(url, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { providers?: unknown };
    if (Array.isArray(body.providers))
      return { status: "ok", providers: body.providers as Provider[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

export type ListRoomsOutcome = { status: "ok"; rooms: Room[] } | { status: "error" };

export async function listRooms(
  input: { status: ListStatus },
  deps: Deps,
): Promise<ListRoomsOutcome> {
  const url = `${deps.apiBase}/v1/scheduling/rooms?status=${encodeURIComponent(input.status)}`;
  const res = await authzFetch(url, { method: "GET" }, deps.authz);
  if (!res.ok) return { status: "error" };
  try {
    const body = (await res.json()) as { rooms?: unknown };
    if (Array.isArray(body.rooms)) return { status: "ok", rooms: body.rooms as Room[] };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Create ------------------------------------------------------------------

export type CreateProviderOutcome =
  | { status: "created"; provider: Provider }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitCreateProvider(
  payload: ProviderPayload,
  deps: Deps,
): Promise<CreateProviderOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/providers`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    deps.authz,
  );
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  try {
    const provider = (await res.json()) as Provider;
    if (provider && typeof provider.id === "string") return { status: "created", provider };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

export type CreateRoomOutcome =
  | { status: "created"; room: Room }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitCreateRoom(
  payload: RoomPayload,
  deps: Deps,
): Promise<CreateRoomOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/rooms`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    deps.authz,
  );
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  try {
    const room = (await res.json()) as Room;
    if (room && typeof room.id === "string") return { status: "created", room };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Edit --------------------------------------------------------------------

export type UpdateProviderOutcome =
  | { status: "updated"; provider: Provider }
  | { status: "not_found" }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitUpdateProvider(
  input: { id: string; payload: ProviderPayload },
  deps: Deps,
): Promise<UpdateProviderOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/providers/${encodeURIComponent(input.id)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input.payload),
    },
    deps.authz,
  );
  if (res.status === 404) return { status: "not_found" };
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  try {
    const provider = (await res.json()) as Provider;
    if (provider && typeof provider.id === "string") return { status: "updated", provider };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

export type UpdateRoomOutcome =
  | { status: "updated"; room: Room }
  | { status: "not_found" }
  | { status: "validation_error" }
  | { status: "error" };

export async function submitUpdateRoom(
  input: { id: string; payload: RoomPayload },
  deps: Deps,
): Promise<UpdateRoomOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/rooms/${encodeURIComponent(input.id)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input.payload),
    },
    deps.authz,
  );
  if (res.status === 404) return { status: "not_found" };
  if (res.status === 400) return { status: "validation_error" };
  if (!res.ok) return { status: "error" };
  try {
    const room = (await res.json()) as Room;
    if (room && typeof room.id === "string") return { status: "updated", room };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// --- Deactivate / Reactivate -------------------------------------------------

export type ToggleProviderOutcome =
  | { status: "ok"; provider: Provider }
  | { status: "not_found" }
  | { status: "error" };

/** AC-4: DELETE soft-deactivates (active = false); never a hard delete (D-1). */
export async function submitDeactivateProvider(
  input: { id: string },
  deps: Deps,
): Promise<ToggleProviderOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/providers/${encodeURIComponent(input.id)}`,
    { method: "DELETE" },
    deps.authz,
  );
  return toProviderToggle(res);
}

/** AC-6: POST :id/activate reactivates (active = true). */
export async function submitReactivateProvider(
  input: { id: string },
  deps: Deps,
): Promise<ToggleProviderOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/providers/${encodeURIComponent(input.id)}/activate`,
    { method: "POST" },
    deps.authz,
  );
  return toProviderToggle(res);
}

async function toProviderToggle(res: Response): Promise<ToggleProviderOutcome> {
  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) return { status: "error" };
  try {
    const provider = (await res.json()) as Provider;
    if (provider && typeof provider.id === "string") return { status: "ok", provider };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

export type ToggleRoomOutcome =
  | { status: "ok"; room: Room }
  | { status: "not_found" }
  | { status: "error" };

/** AC-4: DELETE soft-deactivates a room (active = false); never hard (D-1). */
export async function submitDeactivateRoom(
  input: { id: string },
  deps: Deps,
): Promise<ToggleRoomOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/rooms/${encodeURIComponent(input.id)}`,
    { method: "DELETE" },
    deps.authz,
  );
  return toRoomToggle(res);
}

/** AC-6: POST :id/activate reactivates a room (active = true). */
export async function submitReactivateRoom(
  input: { id: string },
  deps: Deps,
): Promise<ToggleRoomOutcome> {
  const res = await authzFetch(
    `${deps.apiBase}/v1/scheduling/rooms/${encodeURIComponent(input.id)}/activate`,
    { method: "POST" },
    deps.authz,
  );
  return toRoomToggle(res);
}

async function toRoomToggle(res: Response): Promise<ToggleRoomOutcome> {
  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) return { status: "error" };
  try {
    const room = (await res.json()) as Room;
    if (room && typeof room.id === "string") return { status: "ok", room };
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}
