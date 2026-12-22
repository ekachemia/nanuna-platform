import { SiteShell } from "./components/site-shell";
import { Hero } from "./components/hero";
import { ServiceIndex } from "./components/service-index";
import { Salon } from "./components/salon";
import { NailPrinter } from "./components/nail-printer";
import { Childcare } from "./components/childcare";
import { Cafe } from "./components/cafe";
import { Shop } from "./components/shop";
import { Reviews } from "./components/reviews";
import { Visit } from "./components/visit";

/**
 * Nanuna home page, built to design-handoff/nanuna-redesign (approved design).
 * Every visible string comes from lib/i18n/messages.ts; every image path from
 * lib/home-images.ts.
 */
export default function HomePage() {
  return (
    <SiteShell onHome>
      <main id="top">
        <Hero />
        <ServiceIndex />
        <Salon />
        <NailPrinter />
        <Childcare />
        <Cafe />
        <Shop />
        <Reviews />
        <Visit />
      </main>
    </SiteShell>
  );
}
