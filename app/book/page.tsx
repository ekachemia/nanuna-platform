import type { Metadata } from "next";
import { SiteShell } from "../components/site-shell";
import Booking from "./booking";
import "./booking.css";

export const metadata: Metadata = { title: "Nanuna · დაჯავშნა / Book now" };

export default function BookPage() {
  return (
    <SiteShell onHome={false}>
      <Booking />
    </SiteShell>
  );
}
