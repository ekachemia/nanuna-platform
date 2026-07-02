import { MyTab } from "./my-tab";

/**
 * My tab route — /app/tab (us_open_visit; app_map Mother app, guard: auth, verified, role:mother).
 * The mother reads her own open visit (the tab she is charged on). Scoping is server-side
 * (auth.uid()) + RLS; the client reads through authzFetch.
 */
export default function MyTabPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <MyTab />
    </main>
  );
}
