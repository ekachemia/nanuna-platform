import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { AUTH_IMAGE } from "../../lib/home-images";
import { getLocale } from "../../lib/i18n/server";
import { t } from "../../lib/i18n";
import { LanguageSwitcher } from "../../components/language-switcher";
import { Squiggle } from "../(landing)/landing-ui";

/**
 * Auth shell — built to `Nanuna Specs v2.dc.html` (AUTH · SLOTS).
 *
 * Split screen: the form panel sits left on --bg, capped at 420px and vertically
 * centred; the right panel is peach with a blob photo, a sparkle and two proof
 * chips. The ticker stays above. There is NO nav — the logo alone, linking home.
 * Below 760px the brand panel collapses to one small blob above the form.
 *
 * The shell is a FRAME ONLY. It deliberately renders no heading, because the
 * forms it wraps own theirs: signup alone has three states (form, already-
 * registered, check-your-email) and each needs its own title. The spec's H1 +
 * wave + subhead are applied to those existing headings from CSS (`.auth h1`
 * carries the wave as a background image), so no tested form logic is touched.
 *
 * Server component: it reads the locale directly rather than useT(), so the
 * panel renders without shipping the catalog to the client twice.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  const locale = getLocale();

  return (
    <div className="landing auth">
      {/* ticker — same strip as the landing, per the spec */}
      <div className="ticker">
        <div className="ticker-track">
          {(["a", "b", "c", "d", "e"] as const).map((k, i) => (
            <Fragment key={k}>
              {i > 0 && <Squiggle w={40} color="var(--peach)" />}
              <span>{t(locale, `landing.ticker.${k}` as const)}</span>
            </Fragment>
          ))}
        </div>
      </div>

      {/* header — logo only, links home. No nav on the auth page. The language
          switch stays because the global header is suppressed on these routes
          and Georgian/English parity has to remain reachable. */}
      <header className="auth-head">
        <Link href="/" className="land-logo" aria-label="Nanuna">
          <span className="land-logo-full">NANUNA</span>
          <span className="land-logo-mark" aria-hidden="true">
            N
          </span>
        </Link>
        <LanguageSwitcher />
      </header>

      <div className="auth-split">
        <div className="auth-form-panel">
          <div className="auth-form-inner">
            {children}
            <p className="auth-legal">{t(locale, "auth.legal")}</p>
          </div>
        </div>

        <div className="auth-brand-panel">
          <div className="auth-brand-inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={AUTH_IMAGE} alt={t(locale, "auth.imgAlt")} className="auth-blob" />
            <svg
              className="auth-sparkle"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M12 2v20M2 12h20M4.6 4.6l14.8 14.8M19.4 4.6L4.6 19.4"
                stroke="var(--green)"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
            <ul className="auth-proof">
              <li>{t(locale, "auth.proof.1")}</li>
              <li>{t(locale, "auth.proof.2")}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
