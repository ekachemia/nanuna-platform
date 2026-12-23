"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";
import { useLocale, useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import { LangSwitch } from "./lang-switch";
import { Arrow, Burger, Plus } from "./icons";
import { sectionHref, telHref } from "./site";

const NAV: { id: string; key: MessageKey }[] = [
  { id: "top", key: "landing.nav.home" },
  { id: "salon", key: "landing.nav.services" },
  { id: "care", key: "landing.nav.care" },
  { id: "cafe", key: "landing.nav.bar" },
  { id: "shop", key: "landing.nav.shop" },
  { id: "visit", key: "landing.nav.contact" },
];

/**
 * Sticky ivory header. At 900px and below the nav and language switch move into
 * a full-screen menu opened by the "Menu" button.
 */
export function Header({ onHome }: { onHome: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <header className="hd">
      <div className="wrap hd-in">
        <a className="wm" href={onHome ? "#top" : "/"}>
          <img className="wm-logo" src="/brand/nanuna-logo.png" alt="Nanuna" width={720} height={252} />
        </a>
        <nav className="nav" aria-label={t("landing.nav.menu")}>
          {NAV.map((item) => (
            <a key={item.id} href={sectionHref(item.id, onHome)}>
              {t(item.key)}
            </a>
          ))}
        </nav>
        <div className="hd-r">
          <LangSwitch />
          {onHome && (
            <Button variant="main" size="small" href="/book">
              {t("landing.nav.join")}
            </Button>
          )}
          <button
            ref={burgerRef}
            type="button"
            className="burger"
            aria-expanded={open}
            aria-controls="nn-menu"
            onClick={() => setOpen(true)}
          >
            <Burger />
            <span>{t("landing.nav.menu")}</span>
          </button>
        </div>
      </div>
      {open && <MobileMenu onHome={onHome} onClose={close} returnFocus={burgerRef} />}
    </header>
  );
}

function MobileMenu({
  onHome,
  onClose,
  returnFocus,
}: {
  onHome: boolean;
  onClose: () => void;
  returnFocus: React.RefObject<HTMLButtonElement>;
}) {
  const t = useT();
  const locale = useLocale();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const phone = t("landing.c.phone");

  useEffect(() => {
    const opener = returnFocus.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      // Keep Tab inside the open menu.
      if (e.key === "Tab" && panelRef.current) {
        const items = panelRef.current.querySelectorAll<HTMLElement>("a[href], button");
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    // Close if the window grows past the breakpoint where the full nav returns.
    const wide = window.matchMedia("(min-width: 901px)");
    const onWide = () => wide.matches && onClose();

    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      opener?.focus({ preventScroll: true });
    };
  }, [onClose, returnFocus]);

  return createPortal(
    <div
      ref={panelRef}
      id="nn-menu"
      className={`nn ${locale} ov`}
      lang={locale}
      role="dialog"
      aria-modal="true"
      aria-label={t("landing.nav.menu")}
    >
      <div className="wrap">
        <div className="ov-hd">
          <a className="wm" href={onHome ? "#top" : "/"} onClick={onClose}>
            <img className="wm-logo" src="/brand/nanuna-logo.png" alt="Nanuna" width={720} height={252} />
          </a>
          <button ref={closeRef} type="button" className="burger" aria-expanded="true" aria-controls="nn-menu" onClick={onClose}>
            <Plus />
            <span>{t("landing.nav.menu")}</span>
          </button>
        </div>
        <nav className="ov-nav" aria-label={t("landing.nav.menu")}>
          {NAV.map((item) => (
            <a key={item.id} className="d" href={sectionHref(item.id, onHome)} onClick={onClose}>
              {t(item.key)}
              <Arrow />
            </a>
          ))}
        </nav>
        <div className="ov-ft">
          <LangSwitch />
          <Button variant="main" arrow="forward" href="/book" onClick={onClose}>
            {t("landing.nav.join")}
          </Button>
          <div className="ov-meta">
            <a href={telHref(phone)}>{phone}</a>
            <span>{t("landing.c.addr")}</span>
            <span>{t("landing.visit.hours")}</span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
