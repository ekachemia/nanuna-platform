import { describe, expect, it } from "vitest";
import {
  ageInYears,
  countAllergies,
  pickNextBooking,
  toHomeChild,
} from "../../lib/dashboard/home";
import type { ChildResponse } from "../../lib/profiles/children";
import type { Booking, Service } from "../../lib/scheduling/bookings";

/**
 * Mother home dashboard — pure derivation. The fetches are covered by the e2e
 * spec; this pins the arithmetic that decides what a mother is shown.
 */

const NOW = new Date("2026-08-15T10:00:00.000Z");

function child(over: Partial<ChildResponse> = {}): ChildResponse {
  return {
    id: "c1",
    motherId: "m1",
    name: "Nia",
    dateOfBirth: "2021-03-10",
    allergies: null,
    medicalNotes: null,
    specialNeeds: null,
    preferences: null,
    photoUrl: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...over,
  };
}

function booking(over: Partial<Booking> = {}): Booking {
  return {
    id: "b1",
    motherId: "m1",
    serviceId: "s1",
    providerId: "p1",
    roomId: "r1",
    visitId: null,
    type: "appointment",
    startAt: "2026-08-20T09:00:00.000Z",
    endAt: "2026-08-20T10:00:00.000Z",
    status: "booked",
    cancellationFeeGel: null,
    createdAt: "x",
    updatedAt: "x",
    ...over,
  };
}

const SERVICES = [{ id: "s1", name: "Cut & blow-dry" }] as unknown as Service[];

describe("ageInYears", () => {
  it("floors to whole years", () => {
    expect(ageInYears("2021-03-10", NOW)).toBe(5);
  });

  it("does not count a birthday that has not happened yet this year", () => {
    expect(ageInYears("2021-12-31", NOW)).toBe(4);
  });

  it("returns null for an unparseable date rather than NaN", () => {
    expect(ageInYears("not-a-date", NOW)).toBeNull();
  });

  it("returns null for a future date of birth", () => {
    expect(ageInYears("2030-01-01", NOW)).toBeNull();
  });
});

describe("countAllergies", () => {
  it("counts comma-separated entries", () => {
    expect(countAllergies("peanuts, dairy , eggs")).toBe(3);
  });

  it("treats null and blank as none", () => {
    expect(countAllergies(null)).toBe(0);
    expect(countAllergies("   ")).toBe(0);
  });
});

describe("toHomeChild", () => {
  it("flags a profile with no photo as incomplete", () => {
    expect(toHomeChild(child({ photoUrl: null }), NOW).incomplete).toBe(true);
    expect(toHomeChild(child({ photoUrl: "/p.jpg" }), NOW).incomplete).toBe(false);
  });
});

describe("pickNextBooking", () => {
  it("picks the soonest booking still ahead of now", () => {
    const next = pickNextBooking(
      [
        booking({ id: "later", startAt: "2026-09-01T09:00:00.000Z" }),
        booking({ id: "sooner", startAt: "2026-08-18T09:00:00.000Z" }),
      ],
      SERVICES,
      NOW,
    );
    expect(next?.id).toBe("sooner");
  });

  it("ignores bookings in the past", () => {
    const next = pickNextBooking(
      [booking({ startAt: "2026-08-01T09:00:00.000Z" })],
      SERVICES,
      NOW,
    );
    expect(next).toBeNull();
  });

  it("ignores cancelled and no-show bookings", () => {
    const next = pickNextBooking(
      [
        booking({ id: "x", status: "cancelled" }),
        booking({ id: "y", status: "no_show" }),
      ],
      SERVICES,
      NOW,
    );
    expect(next).toBeNull();
  });

  it("resolves the service name, and tolerates an unknown service", () => {
    expect(pickNextBooking([booking()], SERVICES, NOW)?.serviceName).toBe("Cut & blow-dry");
    expect(pickNextBooking([booking()], [], NOW)?.serviceName).toBeNull();
  });
});
