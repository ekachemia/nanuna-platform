import { CareCard } from "./care-card";

/**
 * Child care card route — /caregiver/child/:childId (us_nanuna_dashboard; app_map J5,
 * role: nanuna). Read view of one held child's safety-critical data (AC-2) + the
 * log-activity entry point (AC-4). The childId is an opaque uuid path segment; the
 * server re-checks it is her CURRENT in_care child before returning anything
 * (auth.uid() + RLS), so a guessed/non-assigned id (EDGE-3 IDOR) or a released child
 * (EDGE-2) yields a 403 with no data — surfaced inline as "no longer in your care".
 * No sensitive field ever appears in the URL or title (§M+2).
 */
export default function CareCardPage({ params }: { params: { childId: string } }) {
  const childId = decodeURIComponent(params.childId ?? "");
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <CareCard childId={childId} />
    </main>
  );
}
