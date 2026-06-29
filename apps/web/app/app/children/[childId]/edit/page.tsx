import { EditChildForm } from "./edit-child-form";

/**
 * Edit child profile route — /app/children/:childId/edit (us_edit_child_profile
 * AC-1; app_map Mother app, guard: auth, verified, role:mother). Pre-filled edit
 * form for one of the mother's own children. Data scoping is enforced server-side
 * (auth.uid() + RLS); the client resolves the child from the owner's own active
 * list through authzFetch (EDGE-1 — no enumeration). The childId is an opaque uuid;
 * no sensitive field ever appears in the URL or title.
 */
export default function EditChildPage({ params }: { params: { childId: string } }) {
  const childId = decodeURIComponent(params.childId ?? "");
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <EditChildForm childId={childId} />
    </main>
  );
}
