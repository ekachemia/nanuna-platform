import { z } from 'zod';

/**
 * Typed contract for us_nanuna_dashboard (see stories/us_nanuna_dashboard/tech.md
 * §Typed Contract Slot). The caregiver dashboard is the READ surface over the
 * custody_records that check-in created, plus a simple care-activity log.
 *
 * Its defining property is STRICT assignment scoping (§3/§7): a Nanuna sees ONLY
 * children whose current custody_records row has status='in_care' AND
 * nanuna_id = her session id (auth.uid()) — the scope is derived from the session
 * JWT, NEVER from a path/body/query param. The direct child-fetch and the activity
 * write apply the SAME scoped predicate, so a path/body id can only FILTER within
 * her already-scoped set, never widen it (IDOR-proof, AC-3 / EDGE-3).
 */

// GET /v1/childcare/dashboard — her assigned in_care children (scoped by session).
export interface DashboardChild {
  childId: string;
  custodyId: string;
  name: string;
  ageYears: number;
  photoUrl: string | null; // sensitive (§4)
  inCareSince: string; // check_in_at ISO
  safetyFlags: { hasAllergies: boolean; hasMedical: boolean; hasSpecialNeeds: boolean };
}
export interface DashboardResponse {
  children: DashboardChild[]; // [] ⇒ empty state (EDGE-1)
}

// GET /v1/childcare/dashboard/child/:childId — care card; 403 if not her current
// in_care child (EDGE-3 IDOR). Sensitive child health data (§4, AC-2) is returned
// ONLY for a held in_care child; access ends when the assignment ends (EDGE-2).
export interface ChildCareCard {
  childId: string;
  name: string;
  ageYears: number;
  photoUrl: string | null;
  allergies: string | null; // sensitive
  medicalNotes: string | null; // sensitive
  specialNeeds: string | null;
  preferences: string | null;
  inCareSince: string;
}

// POST /v1/childcare/activity — log a care activity for an assigned child (AC-4).
// childId identifies WHICH of her assigned children; the author (nanuna_id) is the
// session id, never the body. Empty note rejected (validation).
export const LogActivityRequest = z.object({
  childId: z.string().uuid(),
  note: z.string().trim().min(1), // empty/blank rejected
});
export type LogActivityRequest = z.infer<typeof LogActivityRequest>;

export interface ActivityEntry {
  id: string;
  childId: string;
  nanunaId: string;
  note: string;
  createdAt: string; // ISO
}

// GET /v1/childcare/dashboard/child/:childId/activity — her recent entries for
// that child (scoped to her current in_care assignment).
export interface ActivityListResponse {
  entries: ActivityEntry[];
}
