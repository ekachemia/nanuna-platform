/**
 * Mother home dashboard — data layer (Specs v2 · HOME · SLOTS).
 *
 * Composes the mother-facing reads that already exist and is explicit about the
 * ones that do not:
 *
 *   children      GET /v1/profiles/children        (listChildren)        REAL
 *   next booking  GET /v1/scheduling/bookings      (listOwnBookings)     REAL
 *   open visit    GET /v1/billing/visits/me        (getOwnVisit)         REAL
 *   service names GET /v1/scheduling/services      (listActiveServices)  REAL
 *
 *   live care detail (carer, room, ratio, mood, next event)              MISSING
 *   line-item breakdown for the mother                                   MISSING
 *   past visits history for the mother                                   MISSING
 *
 * The three MISSING rows have no mother-facing endpoint. `listLineItems` is
 * operator-scoped, and `getOwnVisit` returns the visit head only — status,
 * openedAt and totalGel — so a mother can be shown a running timer and a running
 * total truthfully, but not who is holding her child.
 *
 * Rather than invent that data, the loader returns null for it and the UI
 * degrades to what is true. The typed shapes and fixtures below exist so the
 * full card layout is still built and exercised by tests; wire them to the real
 * endpoint when the childcare story lands.
 */
import type { AuthzFetchDeps } from "../auth/authz-fetch";
import { apiBase, type IdentityClientDeps } from "../identity/signup";
import { listChildren, type ChildResponse } from "../profiles/children";
import {
  listOwnBookings,
  listActiveServices,
  type Booking,
  type Service,
} from "../scheduling/bookings";
import { getOwnVisit, type VisitDto } from "../billing/visits";

export type HomeDeps = IdentityClientDeps & { authz: AuthzFetchDeps };

/** A child as the home row needs it. */
export interface HomeChild {
  id: string;
  name: string;
  /** Whole years, floored. Null when the DOB is unparseable. */
  ageYears: number | null;
  /** Comma-separated allergy entries, counted. 0 when none recorded. */
  allergyCount: number;
  photoUrl: string | null;
  /**
   * A profile is incomplete when it has no photo. business_logic.md lists the
   * photo as the thing caregivers use to identify the child, so a missing one
   * is the gap worth chasing on the home screen.
   */
  incomplete: boolean;
}

/** The next upcoming booking, with the service resolved to a name. */
export interface HomeBooking {
  id: string;
  serviceName: string | null;
  startAt: string;
  endAt: string;
}

/**
 * Custody detail for the live card — who has the child, where, how it is going.
 * NO mother-facing endpoint returns this yet; the loader always yields null and
 * the card renders its reduced form. Kept typed so the full layout is built and
 * tested rather than deferred.
 */
export interface LiveCare {
  childName: string;
  carerName: string;
  room: string;
  ratioLabel: string;
  nextEvent: string;
  mood: string;
}

/** One settled visit in the history list. No mother-facing endpoint yet. */
export interface PastVisit {
  id: string;
  date: string;
  summary: string;
  status: "settled" | "payment_pending";
  totalGel: number;
}

export interface HomeData {
  children: HomeChild[];
  /** null when she has no upcoming booking. */
  nextBooking: HomeBooking | null;
  /** null when no visit is open — the live card is hidden entirely. */
  openVisit: VisitDto | null;
  /** Always null today. See the module note. */
  liveCare: LiveCare | null;
  /** Always empty today. See the module note. */
  pastVisits: PastVisit[];
  /** True when any section failed to load, so the UI can offer a retry. */
  degraded: boolean;
}

/** Whole years between a DOB and now; null when the date is unusable. */
export function ageInYears(dobIso: string, now: Date = new Date()): number | null {
  const dob = new Date(dobIso);
  if (Number.isNaN(dob.getTime())) return null;
  let years = now.getFullYear() - dob.getFullYear();
  const beforeBirthday =
    now.getMonth() < dob.getMonth() ||
    (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate());
  if (beforeBirthday) years -= 1;
  return years < 0 ? null : years;
}

/** Count comma-separated allergy entries; blank/null yields 0. */
export function countAllergies(allergies: string | null): number {
  if (!allergies) return 0;
  return allergies
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean).length;
}

/** Map a child record onto the row shape, dropping archived children. */
export function toHomeChild(c: ChildResponse, now: Date = new Date()): HomeChild {
  return {
    id: c.id,
    name: c.name,
    ageYears: ageInYears(c.dateOfBirth, now),
    allergyCount: countAllergies(c.allergies),
    photoUrl: c.photoUrl,
    incomplete: !c.photoUrl,
  };
}

/**
 * The soonest booking still ahead of `now` that has not been cancelled or
 * marked a no-show. Returns null when there is nothing upcoming.
 */
export function pickNextBooking(
  bookings: Booking[],
  services: Service[],
  now: Date = new Date(),
): HomeBooking | null {
  const upcoming = bookings
    .filter((b) => b.status === "booked" || b.status === "in_progress")
    .filter((b) => new Date(b.startAt).getTime() > now.getTime())
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  const next = upcoming[0];
  if (!next) return null;
  return {
    id: next.id,
    serviceName: services.find((s) => s.id === next.serviceId)?.name ?? null,
    startAt: next.startAt,
    endAt: next.endAt,
  };
}

/**
 * Load everything the home screen shows, in parallel. A section that fails
 * degrades to empty and flips `degraded` — one bad read never blanks the page.
 */
export async function loadHome(deps: HomeDeps, now: Date = new Date()): Promise<HomeData> {
  const [childrenOut, bookingsOut, servicesOut, visitOut] = await Promise.all([
    listChildren(deps),
    listOwnBookings(deps),
    listActiveServices(deps),
    getOwnVisit(deps),
  ]);

  const degraded =
    childrenOut.status === "error" ||
    bookingsOut.status === "error" ||
    servicesOut.status === "error" ||
    visitOut.status === "error";

  const children =
    childrenOut.status === "ok"
      ? childrenOut.children
          .filter((c) => !c.archivedAt)
          .map((c) => toHomeChild(c, now))
      : [];

  const nextBooking =
    bookingsOut.status === "ok"
      ? pickNextBooking(
          bookingsOut.bookings,
          servicesOut.status === "ok" ? servicesOut.services : [],
          now,
        )
      : null;

  return {
    children,
    nextBooking,
    openVisit: visitOut.status === "open" ? visitOut.visit : null,
    // No endpoint — see the module note. Never fabricated.
    liveCare: null,
    pastVisits: [],
    degraded,
  };
}

export { apiBase };
