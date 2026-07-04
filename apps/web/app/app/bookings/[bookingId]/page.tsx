import { BookingDetail } from "./booking-detail";

/**
 * Booking detail route — /app/bookings/:bookingId (us_cancel_reschedule; app_map Mother app,
 * Journey J4 hub; guard: auth, verified, role:mother). The mother variant: she acts only on her
 * OWN booking (AC-6) — the backend RLS + owner re-check are authoritative; the client reads through
 * authzFetch so a denial never paints another mother's data. Cancel / reschedule live here; no-show
 * + reverse are operator-only actions surfaced by the "operator" variant on a console surface.
 */
export default function BookingDetailPage({ params }: { params: { bookingId: string } }) {
  const bookingId = decodeURIComponent(params.bookingId ?? "");
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <BookingDetail bookingId={bookingId} variant="mother" />
    </main>
  );
}
