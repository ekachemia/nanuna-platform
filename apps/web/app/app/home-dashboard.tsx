"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "../../lib/i18n/locale-context";
import { LanguageSwitcher } from "../../components/language-switcher";
import { SignOutButton } from "./sign-out-button";
import { AuthzRedirect, type AuthzFetchDeps } from "../../lib/auth/authz-fetch";
import { formatGel } from "../../lib/billing/visits";
import {
  apiBase,
  loadHome,
  type HomeChild,
  type HomeData,
  type LiveCare,
} from "../../lib/dashboard/home";
import {
  IconArrow,
  IconBaby,
  IconCup,
  IconHand,
  IconScissors,
  IconSparkle,
} from "../(landing)/landing-icons";

/**
 * Mother home dashboard (Specs v2 · HOME · SLOTS).
 *
 * Order is load-bearing: children first, then next-booking + quick-book + bar,
 * then past visits. When a visit is open the live card is INSERTED ABOVE the
 * children row and nothing else moves.
 *
 * Two rules from the spec are accessibility constraints and are honoured in the
 * CSS: coral is a fill and never a background for small text (eyebrows and meta
 * on coral are ink #14343A), and the empty states show the next step rather
 * than a zero total or an empty list.
 *
 * What is REAL here: the children row, the next booking, and the open visit's
 * running timer and running total. What is NOT available from any mother-facing
 * endpoint — the carer's name, room, ratio, mood, next event, the line-item
 * breakdown and the past-visit history — is never invented. The live card
 * degrades to what is true, and `LiveCareDetail` renders the full layout only
 * when real data is supplied (today: only in tests). See lib/dashboard/home.ts.
 */

/** Elapsed time since an ISO timestamp, as "1h 20m" / "45m". */
export function elapsedLabel(sinceIso: string, now: Date = new Date()): string {
  const start = new Date(sinceIso).getTime();
  if (Number.isNaN(start)) return "—";
  const mins = Math.max(0, Math.floor((now.getTime() - start) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Short local time, e.g. 14:05. */
function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function dateLabel(d: Date, locale: string): string {
  return d.toLocaleDateString(locale === "ka" ? "ka-GE" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/* -------------------------------------------------------------------------- */

function ChildCard({ child }: { child: HomeChild }) {
  const t = useT();
  const meta = [
    child.ageYears !== null ? t("mhome.child.years").replace("{n}", String(child.ageYears)) : null,
    child.allergyCount > 0
      ? t("mhome.child.allergies").replace("{n}", String(child.allergyCount))
      : t("mhome.child.noAllergies"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link href={`/app/children/${child.id}`} className="mapp-child">
      <span className="mapp-child-blob" aria-hidden="true">
        {child.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={child.photoUrl} alt="" />
        ) : (
          <IconBaby size={24} />
        )}
      </span>
      <span className="mapp-child-body">
        <span className="mapp-child-name">{child.name}</span>
        <span className="mapp-child-meta">{meta}</span>
        {child.incomplete && (
          <span className="mapp-chip mapp-chip-warn">{t("mhome.child.incomplete")}</span>
        )}
      </span>
    </Link>
  );
}

/**
 * The full live-care layout from the spec. Rendered only when real custody data
 * is supplied — today nothing supplies it, so production shows the reduced card
 * above instead of inventing a carer's name.
 */
export function LiveCareDetail({ care }: { care: LiveCare }) {
  return (
    <div className="mapp-live-detail">
      <p className="mapp-live-who">
        {care.childName} · {care.carerName}
      </p>
      <p className="mapp-live-meta">
        {care.room} · {care.ratioLabel}
      </p>
      <div className="mapp-live-chips">
        <span className="mapp-chip">{care.nextEvent}</span>
        <span className="mapp-chip">{care.mood}</span>
      </div>
    </div>
  );
}

function LiveVisitCard({ data }: { data: HomeData }) {
  const t = useT();
  const visit = data.openVisit;
  const [now, setNow] = useState<Date | null>(null);

  // Tick once a minute. Starts null so server and first client render agree.
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  if (!visit) return null;

  return (
    <section className="mapp-live" aria-labelledby="mapp-live-h">
      <p className="mapp-eyebrow" id="mapp-live-h">
        {t("mhome.live.eyebrow")}
      </p>

      <div className="mapp-live-grid">
        <div className="mapp-live-timer">
          <span className="mapp-live-elapsed">
            {now ? elapsedLabel(visit.openedAt, now) : "—"}
          </span>
          <span className="mapp-live-since">
            {t("mhome.live.since").replace("{time}", timeLabel(visit.openedAt))}
          </span>
        </div>

        <div>
          {data.liveCare ? (
            <LiveCareDetail care={data.liveCare} />
          ) : (
            <p className="mapp-live-who">{t("mhome.live.care")}</p>
          )}
          <Link href="/app/tab" className="mapp-link">
            {t("mhome.live.open")} <IconArrow size={16} />
          </Link>
        </div>

        <div className="mapp-live-total">
          <span className="mapp-eyebrow">{t("mhome.live.total")}</span>
          <span className="mapp-total-amount">{formatGel(visit.totalGel)}</span>
        </div>
      </div>
    </section>
  );
}

function ChildrenSection({ children }: { children: HomeChild[] }) {
  const t = useT();

  if (children.length === 0) {
    return (
      <section className="mapp-section" aria-labelledby="mapp-kids-h">
        <h2 className="mapp-h2" id="mapp-kids-h">
          {t("mhome.children.title")}
        </h2>
        <div className="mapp-empty mapp-empty-hero">
          <p className="mapp-empty-title">{t("mhome.children.empty.title")}</p>
          <p className="mapp-empty-body">{t("mhome.children.empty.body")}</p>
          <Link href="/app/children/new" className="mapp-btn">
            {t("mhome.children.add")} <IconArrow size={16} />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="mapp-section" aria-labelledby="mapp-kids-h">
      <div className="mapp-section-head">
        <h2 className="mapp-h2" id="mapp-kids-h">
          {t("mhome.children.title")}
        </h2>
        <Link href="/app/children" className="mapp-link">
          {t("mhome.children.seeAll")}
        </Link>
      </div>
      {/* Add-child card is ALWAYS last and must never be the clipped one. */}
      <div className="mapp-kids scroll-snap">
        {children.map((c) => (
          <ChildCard key={c.id} child={c} />
        ))}
        <Link href="/app/children/new" className="mapp-child mapp-child-add">
          <span className="mapp-child-add-plus" aria-hidden="true">
            +
          </span>
          <span>{t("mhome.children.add")}</span>
        </Link>
      </div>
    </section>
  );
}

function NextBookingCard({ data }: { data: HomeData }) {
  const t = useT();
  const b = data.nextBooking;
  const locked = data.children.length === 0;

  if (!b) {
    return (
      <div className={locked ? "mapp-next mapp-next-locked" : "mapp-next"}>
        <p className="mapp-eyebrow">{t("mhome.next.eyebrow")}</p>
        <p className="mapp-next-title">{t("mhome.next.none.title")}</p>
        <p className="mapp-next-meta">
          {locked ? t("mhome.next.locked") : t("mhome.next.none.body")}
        </p>
        {!locked && (
          <Link href="/app/book" className="mapp-btn">
            {t("mhome.book")} <IconArrow size={16} />
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="mapp-next">
      <p className="mapp-eyebrow">{t("mhome.next.eyebrow")}</p>
      <p className="mapp-next-title">{b.serviceName ?? t("mhome.book")}</p>
      <p className="mapp-next-meta">
        {new Date(b.startAt).toLocaleDateString(undefined, {
          day: "numeric",
          month: "long",
        })}{" "}
        · {timeLabel(b.startAt)}–{timeLabel(b.endAt)}
      </p>
      <div className="mapp-next-actions">
        <Link href={`/app/bookings/${b.id}`} className="mapp-btn">
          {t("mhome.next.reschedule")}
        </Link>
        <Link href={`/app/bookings/${b.id}`} className="mapp-btn mapp-btn-ghost">
          {t("mhome.next.cancel")}
        </Link>
      </div>
    </div>
  );
}

function QuickBook() {
  const t = useT();
  const tiles = [
    { key: "mhome.quick.hair", Icon: IconScissors },
    { key: "mhome.quick.nails", Icon: IconHand },
    { key: "mhome.quick.facial", Icon: IconSparkle },
    { key: "mhome.quick.wellness", Icon: IconCup },
  ] as const;

  return (
    <div className="mapp-card">
      <p className="mapp-eyebrow">{t("mhome.quick.eyebrow")}</p>
      <div className="mapp-quick">
        {tiles.map((tile) => (
          <Link key={tile.key} href="/app/book" className="mapp-quick-tile">
            <tile.Icon size={22} />
            <span>{t(tile.key)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function BarCard() {
  const t = useT();
  return (
    <div className="mapp-bar">
      <p className="mapp-eyebrow">{t("mhome.bar.eyebrow")}</p>
      <p className="mapp-bar-title">{t("mhome.bar.title")}</p>
      <p className="mapp-bar-body">{t("mhome.bar.body")}</p>
      <Link href="/app/tab" className="mapp-btn mapp-btn-cream">
        {t("mhome.bar.cta")}
      </Link>
    </div>
  );
}

function PastVisits({ data }: { data: HomeData }) {
  const t = useT();
  return (
    <section className="mapp-section" aria-labelledby="mapp-past-h">
      <div className="mapp-section-head">
        <h2 className="mapp-h2" id="mapp-past-h">
          {t("mhome.past.title")}
        </h2>
        {data.pastVisits.length > 0 && (
          <Link href="/app/tab" className="mapp-link">
            {t("mhome.past.all")}
          </Link>
        )}
      </div>
      {data.pastVisits.length === 0 ? (
        <p className="mapp-empty-body">{t("mhome.past.empty")}</p>
      ) : (
        <ul className="mapp-past">
          {data.pastVisits.map((v) => (
            <li key={v.id}>
              <span>{v.date}</span>
              <span className="mapp-past-summary">{v.summary}</span>
              <span className="mapp-total-amount">{formatGel(v.totalGel)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */

export function HomeDashboard({ locale }: { locale: string }) {
  const t = useT();
  const router = useRouter();
  const [data, setData] = useState<HomeData | null>(null);
  const [failed, setFailed] = useState(false);

  const authz: AuthzFetchDeps = {
    fetch,
    redirect: (target) => router.replace(target),
    currentPath: "/app",
  };

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setData(await loadHome({ fetch, apiBase: apiBase(), authz }));
    } catch (e) {
      // An authz denial has already navigated away; stop rendering.
      if (e instanceof AuthzRedirect) return;
      setFailed(true);
    }
    // authz is rebuilt each render but is stable in behavior; deps kept minimal
    // deliberately so the load runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="mapp-page">
      <header className="mapp-top">
        <div>
          <p className="mapp-eyebrow">{dateLabel(new Date(), locale)}</p>
          <h1 className="mapp-h1">{t("mhome.greeting")}</h1>
        </div>
        <div className="mapp-top-actions">
          <LanguageSwitcher />
          {/* Also in the sidebar on desktop; here so it is reachable on a phone,
              where the sidebar is replaced by the bottom tabs. */}
          <SignOutButton className="mapp-link mapp-signout" />
          <Link href="/app/book" className="mapp-btn">
            {t("mhome.book")} <IconArrow size={16} />
          </Link>
        </div>
      </header>

      {failed || data?.degraded ? (
        <p role="alert" className="mapp-alert">
          {t("mhome.error")}{" "}
          <button type="button" className="mapp-link" onClick={() => void load()}>
            {t("mhome.retry")}
          </button>
        </p>
      ) : null}

      {data === null ? (
        <p className="mapp-empty-body">{t("mhome.loading")}</p>
      ) : (
        <>
          {/* Inserted ABOVE the children row when a visit is open. */}
          <LiveVisitCard data={data} />
          <ChildrenSection children={data.children} />
          <div className="mapp-split">
            <NextBookingCard data={data} />
            <div className="mapp-side-stack">
              <QuickBook />
              <BarCard />
            </div>
          </div>
          <PastVisits data={data} />
        </>
      )}
    </main>
  );
}
