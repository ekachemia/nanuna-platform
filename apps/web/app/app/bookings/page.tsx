import { MyBookings } from "./my-bookings";

/**
 * My bookings route — /app/bookings (us_book_appointment AC-6; app_map Mother app,
 * Journey J4 entry, guard: auth, verified, role:mother). The list is the mother's own
 * bookings only — the server scopes by session (RLS); the client reads through
 * authzFetch so a denial never paints another mother's data.
 */
export default function BookingsPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <MyBookings />
    </main>
  );
}
