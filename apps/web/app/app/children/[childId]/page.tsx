import { ChildProfile } from "./child-profile";

/**
 * Child profile view route — /app/children/:childId (us_edit_child_profile;
 * app_map Mother app, guard: auth, verified, role:mother). Read view of one child,
 * sensitive-aware, and the entry point to edit/archive. Data scoping is enforced
 * server-side (auth.uid()) + RLS; the client resolves the child from the owner's
 * own active list through authzFetch (EDGE-1 — no enumeration). The childId in the
 * path is an opaque uuid; no sensitive field ever appears in the URL or title.
 */
export default function ChildProfilePage({ params }: { params: { childId: string } }) {
  const childId = decodeURIComponent(params.childId ?? "");
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <ChildProfile childId={childId} />
    </main>
  );
}
