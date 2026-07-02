import { BookFlow } from "./book-flow";

/**
 * Booking route — /app/book (us_book_appointment; app_map Mother app, Journey J2,
 * guard: auth, verified, role:mother). The whole multi-step flow is a Client
 * Component (interactive: pickers, duration, confirm). mother_id is session-derived
 * server-side; the client reads/writes through authzFetch, and RLS is the backstop.
 */
export default function BookPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <BookFlow />
    </main>
  );
}
