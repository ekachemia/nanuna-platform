import { SiteShell } from "../components/site-shell";
import { Booking } from "../components/booking";

/**
 * TEMPORARY /book page: "call us" until the MySalon booking flow is built.
 * It exists so every "Book now" button lands somewhere useful.
 */
export default function BookPage() {
  return (
    <SiteShell onHome={false}>
      <Booking />
    </SiteShell>
  );
}
