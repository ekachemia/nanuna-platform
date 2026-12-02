import type { Metadata } from "next";
import Booking from "./booking";
import "./booking.css";

export const metadata: Metadata = { title: "Nanuna · დაჯავშნა / Book now" };

export default function BookPage() {
  return <Booking />;
}
