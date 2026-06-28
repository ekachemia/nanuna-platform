import { ChildrenList } from "./children-list";

/**
 * Children list route — /app/children (us_create_child_profile; app_map Mother app,
 * guard: auth, verified, role:mother). The list is the post-create landing's
 * sibling and the entry point with an "Add child" action. Data scoping is enforced
 * server-side (auth.uid()) + RLS; the client reads through authzFetch (AC-3).
 */
export default function ChildrenPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <ChildrenList />
    </main>
  );
}
