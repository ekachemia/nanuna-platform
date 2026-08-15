"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "../../lib/i18n/locale-context";
import {
  IconBaby,
  IconBell,
  IconCup,
  IconHeart,
  IconScissors,
} from "../(landing)/landing-icons";

/**
 * Mother-app navigation (Specs v2 · HOME · SLOTS).
 *
 * Desktop: a 248px sidebar — logo, nav, a slot that carries the care state, and
 * the account row pinned to the bottom. The active item is a pale teal pill.
 * Mobile: five fixed bottom tabs whose centre is a raised teal circle for
 * booking, safe-area padded with 44px minimum hit targets.
 *
 * `Book` is the centre tab on mobile and the topbar CTA on desktop, so it is
 * marked `centre` and skipped in the sidebar list.
 */

type NavItem = {
  href: string;
  labelKey: Parameters<ReturnType<typeof useT>>[0];
  Icon: typeof IconHeart;
  centre?: boolean;
};

const ITEMS: NavItem[] = [
  { href: "/app", labelKey: "mhome.nav.home", Icon: IconHeart },
  { href: "/app/children", labelKey: "mhome.nav.children", Icon: IconBaby },
  { href: "/app/book", labelKey: "mhome.book", Icon: IconScissors, centre: true },
  { href: "/app/bookings", labelKey: "mhome.nav.bookings", Icon: IconBell },
  { href: "/app/tab", labelKey: "mhome.nav.tab", Icon: IconCup },
];

/** /app matches only itself; the rest match their subtree. */
function isActive(pathname: string, href: string): boolean {
  return href === "/app" ? pathname === "/app" : pathname.startsWith(href);
}

export function AppSidebar() {
  const t = useT();
  const pathname = usePathname() ?? "";

  return (
    <nav className="mapp-side" aria-label={t("mhome.nav.home")}>
      <Link href="/app" className="mapp-side-logo" aria-label="Nanuna">
        <span className="mapp-mark" aria-hidden="true">
          N
        </span>
        <span className="mapp-word">nanuna</span>
      </Link>

      <ul className="mapp-side-list">
        {ITEMS.filter((i) => !i.centre).map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={active ? "mapp-side-item is-active" : "mapp-side-item"}
                aria-current={active ? "page" : undefined}
              >
                <item.Icon size={20} />
                <span>{t(item.labelKey)}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="mapp-side-foot">
        <Link href="/app/tab" className="mapp-side-item">
          <IconCup size={20} />
          <span>{t("mhome.nav.account")}</span>
        </Link>
      </div>
    </nav>
  );
}

export function AppTabs() {
  const t = useT();
  const pathname = usePathname() ?? "";

  return (
    <nav className="mapp-tabs" aria-label={t("mhome.nav.home")}>
      {ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        if (item.centre) {
          return (
            <Link key={item.href} href={item.href} className="mapp-tab mapp-tab-cta">
              <span className="mapp-tab-circle" aria-hidden="true">
                <item.Icon size={20} />
              </span>
              <span className="mapp-tab-label">{t(item.labelKey)}</span>
            </Link>
          );
        }
        return (
          <Link
            key={item.href}
            href={item.href}
            className={active ? "mapp-tab is-active" : "mapp-tab"}
            aria-current={active ? "page" : undefined}
          >
            <item.Icon size={20} />
            <span className="mapp-tab-label">{t(item.labelKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
