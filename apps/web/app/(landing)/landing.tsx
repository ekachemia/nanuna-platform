"use client";

import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";
import {
  HERO_IMAGE,
  CHILDCARE_IMAGE,
  ABOUT_IMAGE,
  BAR_IMAGE,
  SHOP_IMAGE,
} from "../../lib/home-images";
import { Sticker, Wave, Squiggle, Sparkle, Confetti, mtav } from "./landing-ui";
import { LandingLangSwitch } from "./landing-lang-switch";
import {
  IconArrow,
  IconHeart,
  IconBaby,
  IconCup,
  IconScissors,
  IconSparkle,
  IconX,
  IconMenu,
} from "./landing-icons";

/**
 * Nanuna home / landing page — built to `Nanuna Landing Spec.dc.html`
 * (claude.ai design project), which defines twelve bands at desktop 1440 and
 * mobile 390:
 *
 *   ticker · nav · hero · service cards · SALON · CHILDCARE · CAFÉ · SHOP ·
 *   one-tab · testimonials + visit-us · closing CTA · footer
 *
 * The spec's signature devices are load-bearing and kept at every width: the
 * 6px flat button shadow (--shadow-pop), ±1–1.5deg card tilts, a teal/coral
 * wave under each section heading, four-point sparkle marks beside the blob
 * photos, and stickers rotated between -7 and +6 degrees.
 *
 * BUTTONS ARE RATIONED. The page carries exactly one call to action — "Join us"
 * / შემოგვიერთდი → /signup — in the header and repeated once in the closing
 * band. The mobile drawer and the mobile sticky bar are the small-screen
 * stand-ins for the header button (it is hidden below 760px), not extra CTAs.
 * No other band has a button. Log in is reachable only as a text link in the
 * closing band, since the header no longer carries one.
 *
 * NO PRICES ANYWHERE. Service cards, the treatment list, the café menu and the
 * shop cards deliberately show no money, so the page never quotes a figure the
 * database is the real source for. That includes the childcare rate, which is
 * still an unmodelled placeholder — the care band explains how billing works
 * without naming an amount. Tests enforce both.
 *
 * Every user-visible string resolves through useT(); the catalog carries ka+en
 * parity (Georgian is the default locale). Treatment names, the café menu, the
 * shop products and the opening hours remain PLACEHOLDER content.
 */

/**
 * The one heading size on the page. The h1 was halved at the client's request
 * (from clamp(30px, 5vw, 52px)), which left every section h2 louder than the
 * page title; they now share this single scale, so h1 and h2 render identically
 * and no band shouts over the hero.
 */
const HEADING_SIZE = "clamp(15px, 2.5vw, 26px)";

/** Smooth-scroll to a section, honoring prefers-reduced-motion. */
function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: Math.max(0, el.offsetTop - 96),
    behavior: reduce ? "auto" : "smooth",
  });
}

function LandingNav() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const links = [
    { id: "home", label: t("landing.nav.home") },
    { id: "salon", label: t("landing.nav.services") },
    { id: "childcare", label: t("landing.nav.care") },
    { id: "bar", label: t("landing.nav.bar") },
    { id: "shop", label: t("landing.nav.shop") },
    { id: "contact", label: t("landing.nav.contact") },
  ];
  const go = (id: string) => {
    setOpen(false);
    scrollToId(id);
  };

  return (
    <header
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 120,
        background: "rgba(255,246,241,0.9)",
        backdropFilter: "blur(10px)",
        borderBottom: "1px solid var(--line)",
      }}
    >
      {/* ticker strip — the four pillars plus the tagline, spread evenly across
          the full width rather than clustered in the middle. */}
      <div className="ticker">
        <div className="ticker-track">
          {(
            [
              "landing.ticker.a",
              "landing.ticker.b",
              "landing.ticker.c",
              "landing.ticker.d",
              "landing.ticker.e",
            ] as const
          ).map((key, i) => (
            <Fragment key={key}>
              {/* The hero's wave rule, repeated between the items. */}
              {i > 0 && <Squiggle w={40} color="var(--peach)" />}
              <span>{mtav(t(key))}</span>
            </Fragment>
          ))}
        </div>
      </div>

      <div
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "8px 32px",
        }}
      >
        <button
          type="button"
          onClick={() => go("home")}
          aria-label="Nanuna"
          className="land-logo"
          style={{
            border: "none",
            background: "transparent",
            padding: 0,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <span className="land-logo-full">NANUNA</span>
          <span className="land-logo-mark" aria-hidden="true">
            N
          </span>
        </button>

        {/* center links — desktop (shown >=760px via .land-links) */}
        <nav
          className="land-links"
          style={{ gap: 2 }}
          aria-label={t("landing.nav.menu")}
        >
          {links.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => go(l.id)}
              className="f-display"
              style={{
                border: "none",
                background: "transparent",
                color: "var(--ink-soft)",
                borderRadius: 999,
                padding: "9px 12px",
                fontWeight: 700,
                fontSize: 14.5,
                whiteSpace: "nowrap",
                cursor: "pointer",
              }}
            >
              {l.label}
            </button>
          ))}
        </nav>

        {/* right cluster — exactly ONE auth control on the whole page header */}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <LandingLangSwitch />
          <Link href="/signup" className="btn btn-primary btn-sm land-join">
            {t("landing.nav.joinUs")}
          </Link>
          <button
            type="button"
            className="land-burger"
            aria-label={t("landing.nav.menu")}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            style={{
              border: "1px solid var(--line)",
              background: "#fff",
              borderRadius: 12,
              width: 40,
              height: 38,
              display: "grid",
              placeItems: "center",
              color: "var(--ink)",
              cursor: "pointer",
            }}
          >
            {open ? <IconX size={20} /> : <IconMenu size={20} />}
          </button>
        </div>
      </div>

      {/* mobile drawer (hidden >=760px via .land-menu) */}
      {open && (
        <div
          className="land-menu fade-up"
          style={{
            borderTop: "1px solid var(--line)",
            background: "var(--bg-warm)",
            padding: "8px 16px 16px",
          }}
        >
          {links.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => go(l.id)}
              className="f-display"
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                border: "none",
                background: "transparent",
                color: "var(--ink)",
                padding: "13px 8px",
                fontWeight: 700,
                fontSize: 16,
                borderBottom: "1px solid var(--line)",
                cursor: "pointer",
              }}
            >
              {l.label}
            </button>
          ))}
          <Link
            href="/signup"
            className="btn btn-primary btn-block"
            style={{ marginTop: 14 }}
            onClick={() => setOpen(false)}
          >
            {t("landing.nav.joinUs")}
          </Link>
        </div>
      )}
    </header>
  );
}

/** Eyebrow + heading + wave — the spec's section head, used by every band. */
function SectionHead({
  eyebrow,
  title,
  wave = "var(--green)",
  center = false,
  size = HEADING_SIZE,
}: {
  eyebrow: string;
  title: string;
  wave?: string;
  center?: boolean;
  size?: string;
}) {
  return (
    <div style={center ? { textAlign: "center" } : undefined}>
      <div className="h-eyebrow">{mtav(eyebrow)}</div>
      <h2
        className="f-display"
        style={{
          fontSize: size,
          fontWeight: 700,
          lineHeight: 1.08,
          margin: "10px 0 0",
          color: "var(--ink)",
        }}
      >
        {title}
      </h2>
      <div
        style={{
          marginTop: 12,
          display: center ? "flex" : "block",
          justifyContent: center ? "center" : undefined,
        }}
      >
        <Wave w={170} color={wave} />
      </div>
    </div>
  );
}

/** Blob-masked photo, or a tinted blob when no photograph exists yet. */
function BlobPhoto({
  src,
  alt,
  tint = "var(--peach-soft)",
  alt2 = false,
  height,
  // The blob is a wide ellipse and the image is object-fit: cover, so a photo
  // whose subject sits off-centre gets cropped through the face. `focus` moves
  // the crop window — same syntax as object-position.
  focus,
  children,
}: {
  src?: string | null;
  alt: string;
  tint?: string;
  alt2?: boolean;
  height: number | string;
  focus?: string;
  children?: ReactNode;
}) {
  return (
    <div className="blob-wrap" style={{ height }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          className={alt2 ? "blob-img blob-img-alt" : "blob-img"}
          style={focus ? { objectPosition: focus } : undefined}
        />
      ) : (
        <div
          role="img"
          aria-label={alt}
          className={alt2 ? "blob-img blob-img-alt" : "blob-img"}
          style={{ background: tint }}
        />
      )}
      {children}
    </div>
  );
}

export function Landing() {
  const t = useT();

  // The four things under one roof, each with its own illustration from
  // context/icons. No prices here or anywhere on the page.
  const services = [
    {
      art: "/icons/hair.png",
      icon: IconScissors,
      color: "var(--green)",
      tint: "var(--green-soft)",
      label: t("landing.svc.salon"),
      blurb: t("landing.svc.salon.b"),
      tilt: "tilt-a",
    },
    {
      art: "/icons/cafe.png",
      icon: IconCup,
      color: "var(--coral)",
      tint: "var(--coral-soft)",
      label: t("landing.svc.cafe"),
      blurb: t("landing.svc.cafe.b"),
      tilt: "tilt-b",
    },
    {
      art: "/icons/shop.png",
      icon: IconSparkle,
      color: "var(--mauve)",
      tint: "var(--peach)",
      label: t("landing.svc.shop"),
      blurb: t("landing.svc.shop.b"),
      tilt: "tilt-a",
    },
    {
      art: "/icons/children.png",
      icon: IconBaby,
      color: "var(--gold)",
      tint: "var(--peach-soft)",
      label: t("landing.svc.kids"),
      blurb: t("landing.svc.kids.b"),
      tilt: "tilt-b",
    },
  ];

  // Message keys are a literal union — every t() call below is spelled out
  // rather than built with a template literal, so a renamed key fails to compile.
  // Durations were removed at the client's request — the treatment rows now
  // carry name + description only, so the page states no duration it would
  // then have to honour at booking time.
  const treatments = [
    {
      name: t("landing.salon.t1.n"),
      desc: t("landing.salon.t1.d"),
      color: "var(--green)",
    },
    {
      name: t("landing.salon.t2.n"),
      desc: t("landing.salon.t2.d"),
      color: "var(--coral)",
    },
    {
      name: t("landing.salon.t3.n"),
      desc: t("landing.salon.t3.d"),
      color: "var(--mauve)",
    },
    {
      name: t("landing.salon.t4.n"),
      desc: t("landing.salon.t4.d"),
      color: "var(--gold)",
    },
  ];

  const facts = [
    t("landing.care.f1"),
    t("landing.care.f2"),
    t("landing.care.f3"),
    t("landing.care.f4"),
  ];

  // The café menu, as three cards side by side: grown-ups, kids, sweets.
  // Still no prices — same rule as the treatment list and the shop cards.
  const menus = [
    {
      key: "adults",
      title: t("landing.menu.adults.title"),
      groups: [
        {
          label: null,
          rows: [
            { n: t("landing.menu.a1.n"), d: t("landing.menu.a1.d") },
            { n: t("landing.menu.a2.n"), d: t("landing.menu.a2.d") },
            { n: t("landing.menu.a3.n"), d: t("landing.menu.a3.d") },
            { n: t("landing.menu.a4.n"), d: t("landing.menu.a4.d") },
            { n: t("landing.menu.a5.n"), d: t("landing.menu.a5.d") },
            { n: t("landing.menu.a6.n"), d: t("landing.menu.a6.d") },
            { n: t("landing.menu.a7.n"), d: t("landing.menu.a7.d") },
            { n: t("landing.menu.a8.n"), d: t("landing.menu.a8.d") },
          ],
        },
        {
          label: t("landing.menu.adults.drinks"),
          rows: [
            { n: t("landing.menu.ad1.n"), d: t("landing.menu.ad1.d") },
            { n: t("landing.menu.ad2.n"), d: t("landing.menu.ad2.d") },
            { n: t("landing.menu.ad3.n"), d: t("landing.menu.ad3.d") },
          ],
        },
      ],
    },
    {
      key: "kids",
      title: t("landing.menu.kids.title"),
      // The allergen promise belongs on the children's card: it is the one
      // menu whose contents the child profile actually filters.
      note: t("landing.bar.allergen"),
      groups: [
        {
          label: null,
          rows: [
            { n: t("landing.menu.k1.n"), d: t("landing.menu.k1.d") },
            { n: t("landing.menu.k2.n"), d: t("landing.menu.k2.d") },
            { n: t("landing.menu.k3.n"), d: t("landing.menu.k3.d") },
            { n: t("landing.menu.k4.n"), d: t("landing.menu.k4.d") },
            { n: t("landing.menu.k5.n"), d: t("landing.menu.k5.d") },
            { n: t("landing.menu.k6.n"), d: t("landing.menu.k6.d") },
          ],
        },
        {
          label: t("landing.menu.kids.drinks"),
          rows: [
            { n: t("landing.menu.kd1.n"), d: t("landing.menu.kd1.d") },
            { n: t("landing.menu.kd2.n"), d: t("landing.menu.kd2.d") },
            { n: t("landing.menu.kd3.n"), d: t("landing.menu.kd3.d") },
            { n: t("landing.menu.kd4.n"), d: t("landing.menu.kd4.d") },
          ],
        },
      ],
    },
    {
      key: "sweets",
      title: t("landing.menu.sweets.title"),
      sub: t("landing.menu.sweets.sub"),
      tinted: true,
      groups: [
        {
          label: null,
          rows: [
            { n: t("landing.menu.s1.n"), d: t("landing.menu.s1.d") },
            { n: t("landing.menu.s2.n"), d: t("landing.menu.s2.d") },
          ],
        },
      ],
    },
  ];

  // `provisional` suppresses the star rating: five stars above placeholder copy
  // would read as a real review score. Flip to false with the first real quote.
  const testimonials = [
    { quote: t("landing.tst.1.q"), name: t("landing.tst.1.n"), provisional: true },
    { quote: t("landing.tst.2.q"), name: t("landing.tst.2.n"), provisional: true },
  ];

  // Client-supplied category illustrations, in the order they were given.
  // They stand in for product photography on purpose: the shop stocks one-off
  // pieces, so a photograph of "a candle" would show something that may not be
  // in stock. Backgrounds are already knocked out, so each sits on its tint.
  const products = [
    {
      name: t("landing.shop.p1.n"),
      material: t("landing.shop.p1.m"),
      tint: "var(--peach)",
      art: "/shop/handmade.png",
    },
    {
      name: t("landing.shop.p2.n"),
      material: t("landing.shop.p2.m"),
      tint: "var(--green-soft)",
      art: "/shop/candles.png",
    },
    {
      name: t("landing.shop.p3.n"),
      material: t("landing.shop.p3.m"),
      tint: "var(--coral-soft)",
      art: "/shop/home.png",
    },
  ];

  const footerCols = [
    {
      label: t("landing.f.col1"),
      items: [t("landing.f.col1.a"), t("landing.f.col1.b"), t("landing.f.col1.c")],
    },
    {
      label: t("landing.f.col2"),
      items: [t("landing.f.col2.a"), t("landing.f.col2.b"), t("landing.f.col2.c")],
    },
  ];

  return (
    <div
      className="landing"
      style={{
        position: "relative",
        overflow: "hidden",
        minHeight: "100vh",
        background: "var(--bg)",
      }}
    >
      <LandingNav />

      <div style={{ position: "relative", overflow: "hidden", paddingTop: 104 }}>
        <Confetti
          dots={[
            { t: 90, l: "8%", c: "var(--gold)", s: 14 },
            { t: 160, r: "10%", l: "auto", c: "var(--green)", s: 20 },
            { t: 340, l: "5%", c: "var(--mauve)", s: 12 },
            { t: 60, l: "62%", c: "var(--coral)", s: 16, o: 0.6 },
          ]}
        />

        {/* ---------------- hero ---------------- */}
        <section id="home" className="sect" style={{ paddingBottom: 40 }}>
          <div className="hero-grid" style={{ display: "grid", gap: 36, alignItems: "center" }}>
            <div className="fade-up">
              <Sticker rotate={-2.5} bg="var(--coral)" style={{ marginBottom: 18 }}>
                {t("landing.hero.badge")}
              </Sticker>
              <h1
                className="f-display"
                style={{
                  fontSize: HEADING_SIZE,
                  fontWeight: 700,
                  lineHeight: 1.06,
                  margin: "0 0 14px",
                  letterSpacing: "-0.01em",
                  color: "var(--ink)",
                }}
              >
                {t("landing.hero.t1")}
                <br />
                <span className="mark">
                  <span>{t("landing.hero.mark")}</span>
                </span>{" "}
                {t("landing.hero.t2")}
              </h1>
              <Wave w={230} color="var(--green)" strokeWidth={3.4} />
              <p
                style={{
                  fontSize: 17,
                  lineHeight: 1.7,
                  color: "var(--ink-soft)",
                  maxWidth: 480,
                  margin: "20px 0 28px",
                }}
              >
                {t("landing.hero.sub")}
              </p>
            </div>

            <BlobPhoto src={HERO_IMAGE} alt={t("landing.hero.imgAlt")} height="min(520px, 78vw)">
              <span style={{ position: "absolute", right: -8, top: 48 }}>
                <Sticker rotate={6} bg="var(--coral)">
                  {t("landing.sticker.slots")}
                </Sticker>
              </span>
              <span style={{ position: "absolute", left: -6, bottom: 40 }}>
                <Sticker rotate={-7} bg="var(--green)">
                  <IconHeart size={14} style={{ verticalAlign: -2 }} />{" "}
                  {t("landing.sticker.nanny")}
                </Sticker>
              </span>
              <Sparkle size={20} color="var(--gold)" style={{ left: 30, top: 8 }} />
              <Sparkle size={16} color="var(--green)" style={{ right: 60, bottom: 2 }} />
            </BlobPhoto>
          </div>
        </section>

        {/* ---------------- four service cards ---------------- */}
        <section id="services" className="sect">
          <SectionHead
            eyebrow={t("landing.services.eyebrow")}
            title={t("landing.services.title")}
            wave="var(--mauve)"
            center
          />
          {/* Same behaviour as the shop row: four across on desktop, a horizontal
              snap-scroll on a phone. */}
          <div className="svc-grid scroll-x" style={{ marginTop: 30 }}>
            {services.map((s) => {
              const I = s.icon;
              return (
                <div
                  key={s.label}
                  className={`card ${s.tilt}`}
                  style={{ padding: "26px 22px", textAlign: "center" }}
                >
                  <div
                    className="svc-badge"
                    style={
                      s.art
                        ? ({ ["--badge-rim" as string]: s.tint } as React.CSSProperties)
                        : { background: s.color, borderColor: s.color }
                    }
                  >
                    {s.art ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.art} alt="" width={84} height={84} />
                    ) : (
                      <I size={28} />
                    )}
                  </div>
                  <div
                    className="f-display"
                    style={{ fontSize: 17, fontWeight: 700, color: "var(--green-deep)" }}
                  >
                    {s.label}
                  </div>
                  <div
                    style={{
                      fontSize: 13.5,
                      color: "var(--ink-soft)",
                      marginTop: 8,
                      lineHeight: 1.6,
                    }}
                  >
                    {s.blurb}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ---------------- 1 / 4 · salon ---------------- */}
        <section id="salon" className="sect">
          <div className="salon-grid">
            <div>
              <SectionHead
                eyebrow={t("landing.salon.eyebrow")}
                title={t("landing.salon.title")}
                wave="var(--mauve)"
              />
              <p
                style={{
                  marginTop: 18,
                  maxWidth: 560,
                  fontSize: 15.5,
                  lineHeight: 1.7,
                  color: "var(--ink-soft)",
                }}
              >
                {t("landing.salon.body")}
              </p>

              <div className="card" style={{ marginTop: 24, maxWidth: 560, overflow: "hidden" }}>
                {treatments.map((tr, i) => (
                  <div
                    key={tr.name}
                    style={{
                      padding: "16px 20px",
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      borderBottom:
                        i < treatments.length - 1 ? "1.5px solid var(--line)" : "none",
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        flex: "none",
                        width: 40,
                        height: 40,
                        borderRadius: "50%",
                        background: tr.color,
                        color: "#fff",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <IconSparkle size={18} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        className="f-display"
                        style={{ fontWeight: 700, fontSize: 15, color: "var(--ink)" }}
                      >
                        {tr.name}
                      </div>
                      <div style={{ marginTop: 2, fontSize: 13, color: "var(--ink-soft)" }}>
                        {tr.desc}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

            </div>

            <BlobPhoto src={ABOUT_IMAGE} alt={t("landing.salon.imgAlt")} height="min(460px, 72vw)">
              <span style={{ position: "absolute", right: -10, top: 30 }}>
                <Sticker rotate={6} bg="var(--green)">
                  {t("landing.salon.sticker")}
                </Sticker>
              </span>
              <Sparkle size={18} color="var(--coral)" style={{ left: 18, bottom: 20 }} />
            </BlobPhoto>
          </div>
        </section>

        {/* ---------------- 2 / 4 · childcare ---------------- */}
        <section id="childcare" className="band band-peach" style={{ scrollMarginTop: 96 }}>
          <div style={{ maxWidth: 1180, margin: "0 auto" }}>
            <div className="childcare-grid" style={{ display: "grid", gap: 36, alignItems: "center" }}>
              <BlobPhoto
                src={CHILDCARE_IMAGE}
                alt={t("landing.care.imgAlt")}
                height="min(400px, 70vw)"
                alt2
              >
                <span style={{ position: "absolute", right: 18, top: -10 }}>
                  <Sticker rotate={-6} bg="var(--green)">
                    {t("landing.sticker.safe")}
                  </Sticker>
                </span>
              </BlobPhoto>

              <div>
                <SectionHead
                  eyebrow={t("landing.care.eyebrow")}
                  title={t("landing.care.title")}
                  wave="var(--coral)"
                />
                <p
                  style={{
                    marginTop: 18,
                    maxWidth: 560,
                    fontSize: 15.5,
                    lineHeight: 1.7,
                    color: "var(--ink-soft)",
                  }}
                >
                  {t("landing.care.body")}
                </p>

                <div className="facts-grid" style={{ marginTop: 22, maxWidth: 560 }}>
                  {facts.map((f) => (
                    <div key={f} className="fact">
                      <span className="fact-tick" aria-hidden="true">
                        ✓
                      </span>
                      <span style={{ fontSize: 13.5, color: "var(--ink)", lineHeight: 1.5 }}>
                        {f}
                      </span>
                    </div>
                  ))}
                </div>

              </div>
            </div>
          </div>
        </section>

        {/* ---------------- 3 / 4 · rooftop café ---------------- */}
        <section id="bar" className="sect" style={{ paddingTop: 60 }}>
          <div className="bar-grid">
            <div>
              <SectionHead
                eyebrow={t("landing.bar.eyebrow")}
                title={t("landing.bar.title")}
                wave="var(--green)"
                  />
              <p
                style={{
                  marginTop: 18,
                  maxWidth: 500,
                  fontSize: 15.5,
                  lineHeight: 1.7,
                  color: "var(--ink-soft)",
                }}
              >
                {t("landing.bar.body")}
              </p>
            </div>

            {/* Taller than the other bands' photos, and the crop is pulled up:
                the subject sits high in this frame, so a short wide blob cuts
                straight through her face. */}
            <BlobPhoto
              src={BAR_IMAGE}
              alt={t("landing.bar.imgAlt")}
              height="min(400px, 68vw)"
              focus="center 32%"
            />
          </div>

          {/* The three menus, side by side on a wide screen and stacked on a
              phone. Sweets is the short one, so it takes the narrow column. */}
          <div className="h-eyebrow" style={{ marginTop: 44 }}>
            {mtav(t("landing.bar.menu"))}
          </div>
          <div className="menu-grid" style={{ marginTop: 16 }}>
            {menus.map((m) => (
              <div
                key={m.key}
                className="card menu-card"
                style={m.tinted ? { background: "var(--peach-soft)" } : undefined}
              >
                <h3
                  className="f-display"
                  style={{
                    margin: 0,
                    fontSize: 17,
                    fontWeight: 700,
                    color: "var(--green-deep)",
                  }}
                >
                  {m.title}
                </h3>
                {m.sub && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: 13,
                      fontStyle: "italic",
                      color: "var(--ink-soft)",
                    }}
                  >
                    {m.sub}
                  </div>
                )}

                {m.groups.map((group, gi) => (
                  <div key={group.label ?? `g${gi}`} style={{ marginTop: gi === 0 ? 16 : 20 }}>
                    {group.label && (
                      <div className="h-eyebrow" style={{ fontSize: 11.5, marginBottom: 12 }}>
                        {mtav(group.label)}
                      </div>
                    )}
                    <div className="menu-list">
                      {group.rows.map((row) => (
                        <div key={row.n} className="menu-item">
                          <div className="menu-item-n f-display">{row.n}</div>
                          <div className="menu-item-d">{row.d}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {m.note && <p className="menu-note">{m.note}</p>}
              </div>
            ))}
          </div>
        </section>

        {/* ---------------- 4 / 4 · shop ---------------- */}
        <section id="shop" className="band band-peach-soft" style={{ scrollMarginTop: 96 }}>
          <div style={{ maxWidth: 1180, margin: "0 auto" }}>
            {/* No product photography exists yet. Rather than render an empty
                blob (which reads as a broken image), the band drops to a single
                column until SHOP_IMAGE is set. */}
            <div className={SHOP_IMAGE ? "shop-grid" : undefined}>
              {SHOP_IMAGE && (
                <BlobPhoto
                  src={SHOP_IMAGE}
                  alt={t("landing.shop.imgAlt")}
                  height="min(400px, 70vw)"
                  alt2
                >
                  <span style={{ position: "absolute", left: -12, top: 16 }}>
                    <Sticker rotate={-7} bg="var(--coral)">
                      {t("landing.shop.sticker")}
                    </Sticker>
                  </span>
                </BlobPhoto>
              )}

              <div>
                <SectionHead
                  eyebrow={t("landing.shop.eyebrow")}
                  title={t("landing.shop.title")}
                  wave="var(--green)"
                />
                <p
                  style={{
                    marginTop: 18,
                    maxWidth: 560,
                    fontSize: 15.5,
                    lineHeight: 1.7,
                    color: "var(--ink-soft)",
                  }}
                >
                  {t("landing.shop.body")}
                </p>

                <div
                  className="prod-grid scroll-x"
                  style={{ marginTop: 24, maxWidth: SHOP_IMAGE ? 620 : undefined }}
                >
                  {products.map((p) => (
                    <div key={p.name} className="card" style={{ overflow: "hidden" }}>
                      {/* Square media area — the illustrations are drawn to a
                          roughly square frame, so a wide band left them
                          floating with air down both sides.
                          The image is positioned absolutely: as a normal child
                          its own aspect ratio wins and a portrait illustration
                          stretches the box, so the three cards stop matching. */}
                      <div
                        aria-hidden="true"
                        style={{
                          position: "relative",
                          aspectRatio: "1 / 1",
                          background: p.tint,
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={p.art}
                          alt=""
                          style={{
                            // Percentage inset, not a pixel one: the artwork
                            // then keeps the same proportion of the tile at
                            // every breakpoint instead of looking bigger as
                            // the card narrows.
                            position: "absolute",
                            inset: "17%",
                            width: "66%",
                            height: "66%",
                            objectFit: "contain",
                          }}
                        />
                      </div>
                      <div style={{ padding: 16 }}>
                        <div
                          className="f-display"
                          style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)" }}
                        >
                          {p.name}
                        </div>
                        <div style={{ marginTop: 4, fontSize: 13, color: "var(--ink-soft)" }}>
                          {p.material}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <p
                  style={{
                    margin: "20px 0 0",
                    fontSize: 13,
                    lineHeight: 1.6,
                    color: "var(--ink-soft)",
                  }}
                >
                  {t("landing.shop.note")}
                </p>
              </div>
            </div>
          </div>
        </section>


        {/* ---------------- testimonials + visit us ---------------- */}
        <section id="contact" className="sect" style={{ paddingTop: 60 }}>
          <div className="tst-grid">
            {testimonials.map((ts) => (
              <div key={ts.quote} className="card" style={{ padding: 26 }}>
                {!ts.provisional && (
                  <div
                    aria-hidden="true"
                    style={{ color: "var(--gold)", fontSize: 17, letterSpacing: "0.1em" }}
                  >
                    ★★★★★
                  </div>
                )}
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: "var(--ink-soft)" }}>
                  {ts.quote}
                </p>
                <div
                  className="f-display"
                  style={{ marginTop: 16, fontSize: 13, fontWeight: 700, color: "var(--ink-soft)" }}
                >
                  {ts.name}
                </div>
              </div>
            ))}

            <div
              className="card"
              style={{ padding: 26, background: "var(--coral)", color: "#fff" }}
            >
              <div className="f-display" style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: "0.04em" }}>
                {mtav(t("landing.visit.eyebrow"))}
              </div>
              <div
                className="f-display"
                style={{ marginTop: 12, fontSize: 22, fontWeight: 700, lineHeight: 1.2 }}
              >
                {t("landing.c.addr")}
              </div>
              <div style={{ marginTop: 10, fontSize: 13.5, lineHeight: 1.7 }}>
                {t("landing.visit.hours")}
              </div>
              <a
                href={`tel:${t("landing.c.phone").replace(/\s/g, "")}`}
                className="f-display"
                style={{ display: "inline-block", marginTop: 16, fontSize: 15, fontWeight: 700, color: "#fff" }}
              >
                {t("landing.c.phone")}
              </a>
            </div>
          </div>
        </section>

        {/* ---------------- closing CTA ---------------- */}
        <section className="band band-peach" style={{ textAlign: "center" }}>
          <div style={{ maxWidth: 720, margin: "0 auto" }}>
            <h2
              className="f-display"
              style={{
                fontSize: HEADING_SIZE,
                fontWeight: 700,
                margin: 0,
                color: "var(--ink)",
              }}
            >
              {t("landing.foot.title")}
            </h2>
            <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
              <Wave w={150} color="var(--green)" />
            </div>
            <p style={{ margin: "14px 0 0", fontSize: 15.5, lineHeight: 1.7, color: "var(--ink-soft)" }}>
              {t("landing.foot.sub")}
            </p>
            <div style={{ marginTop: 26 }}>
              <Link href="/signup" className="btn btn-primary btn-lg">
                {t("landing.cta.join")} <IconArrow size={18} />
              </Link>
            </div>
            <div style={{ marginTop: 16 }}>
              <Link
                href="/login"
                className="f-display"
                style={{ color: "var(--ink-soft)", fontWeight: 700, fontSize: 14 }}
              >
                {t("landing.cta.login")}
              </Link>
            </div>
          </div>
        </section>

        {/* ---------------- footer ---------------- */}
        <footer style={{ background: "var(--green-deep)", color: "var(--bg)", padding: "40px 22px" }}>
          <div className="foot-grid" style={{ maxWidth: 1180, margin: "0 auto" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: "50%",
                    background: "var(--green)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <IconBaby size={18} />
                </span>
                <span className="f-display" style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>
                  nanuna
                </span>
              </div>
              <p style={{ margin: "12px 0 0", maxWidth: 280, fontSize: 13, lineHeight: 1.8, color: "var(--peach)" }}>
                {t("landing.f.desc")}
              </p>
              <p style={{ margin: "8px 0 0", fontSize: 13, lineHeight: 1.8, color: "var(--peach)" }}>
                {t("landing.c.addr")}
              </p>
            </div>

            {footerCols.map((col) => (
              <div key={col.label} style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                <span className="f-display" style={{ fontWeight: 700, fontSize: 14, color: "#fff" }}>
                  {col.label}
                </span>
                {col.items.map((it) => (
                  <span key={it} style={{ fontSize: 13, color: "var(--peach)" }}>
                    {it}
                  </span>
                ))}
              </div>
            ))}

            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              <span className="f-display" style={{ fontWeight: 700, fontSize: 14, color: "#fff" }}>
                {t("landing.f.col3")}
              </span>
              <span style={{ fontSize: 13, color: "var(--peach)" }}>{t("landing.c.phone")}</span>
              <span style={{ fontSize: 13, color: "var(--peach)" }}>{t("landing.c.ig")}</span>
            </div>
          </div>

          <div
            style={{
              maxWidth: 1180,
              margin: "30px auto 0",
              paddingTop: 18,
              borderTop: "1px solid rgba(255,255,255,0.15)",
              fontSize: 12.5,
              color: "var(--peach)",
            }}
          >
            {t("landing.foot.copy")}
          </div>
        </footer>

        {/* sticky join bar — mobile only, per the spec's touch rules */}
        <div className="sticky-join">
          <Link href="/signup" className="btn btn-primary btn-block">
            {t("landing.cta.join")} <IconArrow size={18} />
          </Link>
        </div>
      </div>
    </div>
  );
}
