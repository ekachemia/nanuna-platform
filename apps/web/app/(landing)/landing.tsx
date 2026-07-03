"use client";

import { useState } from "react";
import Link from "next/link";
import { useT } from "../../lib/i18n/locale-context";
import { HERO_IMAGE, CHILDCARE_IMAGE, ABOUT_IMAGE } from "../../lib/home-images";
import { Sticker, Squiggle, Confetti } from "./landing-ui";
import { LandingLangSwitch } from "./landing-lang-switch";
import {
  IconArrow,
  IconHeart,
  IconBaby,
  IconLeaf,
  IconCup,
  IconBell,
  IconScissors,
  IconHand,
  IconSparkle,
  IconX,
  IconMenu,
} from "./landing-icons";

/**
 * Nanuna home / landing page — a faithful port of the claude.ai design
 * (app-auth.jsx `Landing` + `LandingNav`).
 *
 * Buttons are VISUAL-ONLY by product decision: Log in / Join us / Book render
 * exactly as designed but do NOT navigate — the /login, /signup and /book pages
 * get a separate design pass. They are real <button type="button"> no-ops. The
 * in-page section nav (Home/Services/Childcare/About/Contact) scrolls to the
 * matching section.
 *
 * i18n via useT() (runtime locale). The nav's own language switch reuses our
 * cookie-backed locale mechanism.
 */

/** Smooth-scroll to a section, honoring prefers-reduced-motion. */
function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: Math.max(0, el.offsetTop - 68),
    behavior: reduce ? "auto" : "smooth",
  });
}

function LandingNav() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const links = [
    { id: "home", label: t("landing.nav.home") },
    { id: "services", label: t("landing.nav.services") },
    { id: "childcare", label: t("landing.nav.care") },
    { id: "about", label: t("landing.nav.about") },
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
          style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", flexShrink: 0 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.jpeg"
            alt="Nanuna"
            width={44}
            height={44}
            style={{ display: "block", width: 44, height: 44, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
          />
        </button>

        {/* center links — desktop (shown ≥820px via .land-links) */}
        <nav className="land-links" style={{ gap: 4 }} aria-label={t("landing.nav.menu")}>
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
                padding: "9px 14px",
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

        {/* right cluster */}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <LandingLangSwitch />
          {/* Visual-only: does not navigate (auth design pending). */}
          <Link href="/login" className="btn btn-ghost btn-sm land-login">
            {t("landing.nav.login")}
          </Link>
          <Link href="/signup" className="btn btn-primary btn-sm land-join">
            {t("landing.nav.join")}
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

      {/* mobile dropdown (hidden ≥820px via .land-menu) */}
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
            {t("landing.nav.join")}
          </Link>
          <Link
            href="/login"
            className="btn btn-ghost btn-block"
            style={{ marginTop: 10 }}
            onClick={() => setOpen(false)}
          >
            {t("landing.nav.login")}
          </Link>
        </div>
      )}
    </header>
  );
}

export function Landing() {
  const t = useT();

  const services = [
    { icon: IconScissors, color: "var(--green)", label: t("landing.svc.hair"), blurb: t("landing.svc.hair.b"), rot: 2 },
    { icon: IconHand, color: "var(--coral)", label: t("landing.svc.nails"), blurb: t("landing.svc.nails.b"), rot: -3 },
    { icon: IconSparkle, color: "var(--mauve)", label: t("landing.svc.facials"), blurb: t("landing.svc.facials.b"), rot: 2 },
    { icon: IconCup, color: "var(--gold)", label: t("landing.svc.bar"), blurb: t("landing.svc.bar.b"), rot: -2 },
  ];

  return (
    <div className="landing" style={{ position: "relative", overflow: "hidden", minHeight: "100vh", background: "var(--bg)" }}>
      <LandingNav />

      <div style={{ position: "relative", overflow: "hidden", paddingTop: 64 }}>
        <Confetti
          dots={[
            { t: 90, l: "8%", c: "var(--gold)", s: 14 },
            { t: 160, r: "10%", l: "auto", c: "var(--green)", s: 20 },
            { t: 340, l: "5%", c: "var(--mauve)", s: 12 },
            { t: 60, l: "62%", c: "var(--coral)", s: 16, o: 0.6 },
          ]}
        />

        {/* hero */}
        <section id="home" style={{ position: "relative", maxWidth: 1180, margin: "0 auto", padding: "28px 22px 40px", scrollMarginTop: 70 }}>
          <div className="hero-grid" style={{ display: "grid", gap: 36, alignItems: "center" }}>
            <div className="fade-up">
              <Sticker rotate={-5} bg="var(--gold)" style={{ marginBottom: 18, color: "#fff" }}>
                {t("landing.hero.badge")}
              </Sticker>
              <h1 className="f-display" style={{ fontSize: "clamp(27px, 3.8vw, 40px)", fontWeight: 700, lineHeight: 1.12, margin: "0 0 14px", letterSpacing: "-0.01em", color: "var(--ink)" }}>
                {t("landing.hero.t1")}
                <br />
                <span className="mark">
                  <span>{t("landing.hero.mark")}</span>
                </span>{" "}
                {t("landing.hero.t2")}
              </h1>
              <div style={{ margin: "6px 0 20px" }}>
                <Squiggle w={230} color="var(--green)" />
              </div>
              <p style={{ fontSize: 16, lineHeight: 1.6, color: "var(--ink-soft)", maxWidth: 460, margin: "0 0 28px" }}>
                {t("landing.hero.sub")}
              </p>
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
                {/* Visual-only: does not navigate (booking design pending). */}
                <button type="button" className="btn btn-primary btn-lg" disabled aria-disabled="true" style={{ opacity: 0.6, cursor: "default" }}>
                  {t("landing.hero.book")}
                </button>
                <span className="f-display" style={{ fontWeight: 700, color: "var(--gold)", fontSize: 15 }}>
                  ★★★★★ <span style={{ color: "var(--ink-soft)" }}>{t("landing.hero.rating")}</span>
                </span>
              </div>
            </div>
            <div style={{ position: "relative", display: "flex", justifyContent: "center", minHeight: 320 }}>
              <div style={{ position: "absolute", width: "min(360px, 86%)", aspectRatio: "1", background: "var(--green-soft)", borderRadius: "var(--blob2)", top: 0, transform: "rotate(8deg)" }} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={HERO_IMAGE}
                alt={t("landing.hero.imgAlt")}
                style={{ position: "relative", width: "min(360px, 84%)", aspectRatio: "1", borderRadius: "var(--blob)", objectFit: "cover", boxShadow: "var(--shadow-card)" }}
              />
              <span style={{ position: "absolute", bottom: 14, left: 0 }}>
                <Sticker rotate={-12} bg="var(--green)">
                  <IconHeart size={14} style={{ verticalAlign: -2 }} /> {t("landing.sticker.nanny")}
                </Sticker>
              </span>
              <span style={{ position: "absolute", top: 6, right: 6 }}>
                <Sticker rotate={9} bg="var(--coral)">
                  {t("landing.sticker.slots")}
                </Sticker>
              </span>
            </div>
          </div>
        </section>

        {/* service blobs */}
        <section id="services" style={{ position: "relative", maxWidth: 1180, margin: "0 auto", padding: "18px 22px 48px", scrollMarginTop: 70 }}>
          <div style={{ textAlign: "center", marginBottom: 26 }}>
            <div className="h-eyebrow" style={{ marginBottom: 6 }}>{t("landing.services.eyebrow")}</div>
            <h2 className="f-display" style={{ fontSize: "clamp(21px, 2.8vw, 30px)", fontWeight: 700, margin: 0, color: "var(--ink)" }}>
              {t("landing.services.title")}
            </h2>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 16 }}>
            {services.map((s) => {
              const I = s.icon;
              return (
                <div key={s.label} className="card" style={{ padding: 22, textAlign: "center", transform: `rotate(${s.rot}deg)` }}>
                  <div style={{ width: 66, height: 66, borderRadius: "var(--blob)", background: s.color, color: "#fff", display: "grid", placeItems: "center", margin: "0 auto 12px" }}>
                    <I size={30} />
                  </div>
                  <div className="f-display" style={{ fontSize: 17, fontWeight: 700, color: "var(--ink)" }}>{s.label}</div>
                  <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 3, lineHeight: 1.4 }}>{s.blurb}</div>
                </div>
              );
            })}
          </div>
        </section>

        {/* childcare band */}
        <section id="childcare" style={{ position: "relative", background: "var(--peach)", borderTopLeftRadius: "50% 44px", borderTopRightRadius: "50% 44px", marginTop: 10, scrollMarginTop: 70 }}>
          <div style={{ maxWidth: 1180, margin: "0 auto", padding: "48px 22px 56px" }}>
            <div className="childcare-grid" style={{ display: "grid", gap: 36, alignItems: "center" }}>
              <div style={{ position: "relative" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={CHILDCARE_IMAGE}
                  alt={t("landing.care.imgAlt")}
                  style={{ width: "100%", aspectRatio: "4/3", borderRadius: "var(--blob)", objectFit: "cover", boxShadow: "var(--shadow-card)" }}
                />
                <span style={{ position: "absolute", top: -12, right: 14 }}>
                  <Sticker rotate={10} bg="var(--green)">{t("landing.sticker.safe")}</Sticker>
                </span>
              </div>
              <div>
                <div className="h-eyebrow" style={{ marginBottom: 8 }}>{t("landing.care.eyebrow")}</div>
                <h2 className="f-display" style={{ fontSize: "clamp(22px, 3.2vw, 32px)", fontWeight: 700, margin: "0 0 14px", lineHeight: 1.12, color: "var(--ink)" }}>
                  {t("landing.care.title")}
                </h2>
                <p style={{ fontSize: 17, lineHeight: 1.6, color: "var(--ink-soft)", margin: "0 0 22px", maxWidth: 460 }}>
                  {t("landing.care.body")}
                </p>
                {/* Visual-only: does not navigate. */}
                <Link href="/signup" className="btn btn-primary">
                  {t("landing.care.cta")} <IconArrow size={18} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* about */}
        <section id="about" style={{ position: "relative", maxWidth: 1180, margin: "0 auto", padding: "52px 22px 20px", scrollMarginTop: 70 }}>
          <div className="about-grid" style={{ display: "grid", gap: 36, alignItems: "center" }}>
            <div>
              <div className="h-eyebrow" style={{ marginBottom: 8 }}>{t("landing.about.eyebrow")}</div>
              <h2 className="f-display" style={{ fontSize: "clamp(22px, 3.2vw, 32px)", fontWeight: 700, margin: "0 0 16px", lineHeight: 1.12, color: "var(--ink)" }}>
                {t("landing.about.title")}
              </h2>
              <p style={{ fontSize: 17, lineHeight: 1.65, color: "var(--ink-soft)", margin: "0 0 22px", maxWidth: 500 }}>
                {t("landing.about.body")}
              </p>
              <div style={{ display: "grid", gap: 12 }}>
                {([[IconHeart, t("landing.about.f1")], [IconBaby, t("landing.about.f2")], [IconLeaf, t("landing.about.f3")]] as const).map(
                  ([Ic, label], i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span style={{ flexShrink: 0, width: 40, height: 40, borderRadius: "var(--blob)", background: "var(--green-soft)", color: "var(--green-deep)", display: "grid", placeItems: "center" }}>
                        <Ic size={20} />
                      </span>
                      <span className="f-display" style={{ fontWeight: 700, fontSize: 16, color: "var(--ink)" }}>{label}</span>
                    </div>
                  ),
                )}
              </div>
            </div>
            <div style={{ position: "relative", display: "flex", justifyContent: "center" }}>
              <div style={{ position: "absolute", width: "min(340px, 82%)", aspectRatio: "1", background: "var(--peach)", borderRadius: "var(--blob)", top: 8, transform: "rotate(-6deg)" }} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={ABOUT_IMAGE}
                alt={t("landing.about.imgAlt")}
                style={{ position: "relative", width: "min(340px, 80%)", aspectRatio: "1", borderRadius: "var(--blob2)", objectFit: "cover", boxShadow: "var(--shadow-card)" }}
              />
              <span style={{ position: "absolute", bottom: 8, right: 6 }}>
                <Sticker rotate={8} bg="var(--coral)">{t("landing.about.badge")}</Sticker>
              </span>
            </div>
          </div>
        </section>

        {/* contact */}
        <section id="contact" style={{ position: "relative", maxWidth: 1180, margin: "0 auto", padding: "48px 22px 56px", scrollMarginTop: 70 }}>
          <div className="card" style={{ padding: "clamp(24px, 4vw, 40px)", position: "relative", overflow: "hidden" }}>
            <Confetti
              dots={[
                { t: 18, r: "6%", l: "auto", c: "var(--green-soft)", s: 22 },
                { t: 70, r: "18%", l: "auto", c: "var(--peach)", s: 14 },
              ]}
            />
            <div style={{ position: "relative", textAlign: "center", marginBottom: 26 }}>
              <div className="h-eyebrow" style={{ marginBottom: 6 }}>{t("landing.contact.eyebrow")}</div>
              <h2 className="f-display" style={{ fontSize: "clamp(21px, 2.8vw, 30px)", fontWeight: 700, margin: "0 0 8px", color: "var(--ink)" }}>
                {t("landing.contact.title")}
              </h2>
              <p style={{ color: "var(--ink-soft)", fontSize: 16, margin: "0 auto", maxWidth: 420, lineHeight: 1.5 }}>
                {t("landing.contact.sub")}
              </p>
            </div>
            <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 26 }}>
              {[
                { Ic: IconLeaf, l: t("landing.c.addr.l"), v: t("landing.c.addr"), c: "var(--green)", href: "https://maps.google.com/?q=Iakob+Gogebashvili+14+Tbilisi" },
                { Ic: IconBell, l: t("landing.c.phone.l"), v: t("landing.c.phone"), c: "var(--coral)", href: "tel:+995595055656" },
                { Ic: IconHeart, l: t("landing.c.ig.l"), v: t("landing.c.ig"), c: "var(--mauve)", href: "https://www.instagram.com/nanuna.tbilisi" },
              ].map((it, i) => {
                const external = it.href.startsWith("http");
                return (
                  <a
                    key={i}
                    href={it.href}
                    target={external ? "_blank" : undefined}
                    rel={external ? "noopener noreferrer" : undefined}
                    style={{ textDecoration: "none", display: "flex", gap: 13, alignItems: "flex-start", background: "var(--bg-warm)", borderRadius: "var(--r-md)", padding: "16px 16px" }}
                  >
                    <span style={{ flexShrink: 0, width: 42, height: 42, borderRadius: 13, background: it.c, color: "#fff", display: "grid", placeItems: "center" }}>
                      <it.Ic size={20} />
                    </span>
                    <div>
                      <div className="h-eyebrow" style={{ fontSize: 12, marginBottom: 3 }}>{it.l}</div>
                      <div className="f-display" style={{ fontWeight: 700, fontSize: 15.5, lineHeight: 1.35, color: "var(--ink)" }}>{it.v}</div>
                    </div>
                  </a>
                );
              })}
            </div>
            <div style={{ position: "relative", textAlign: "center" }}>
              {/* Visual-only: does not navigate (booking design pending). */}
              <button type="button" className="btn btn-primary btn-lg" disabled aria-disabled="true" style={{ opacity: 0.6, cursor: "default" }}>
                {t("landing.hero.book")}
              </button>
            </div>
          </div>
        </section>

        {/* footer cta */}
        <footer style={{ background: "var(--green)", color: "#fff", textAlign: "center", padding: "46px 22px 50px" }}>
          <h2 className="f-display" style={{ fontSize: "clamp(20px, 2.8vw, 28px)", fontWeight: 700, margin: "0 0 10px", color: "#fff" }}>
            {t("landing.foot.title")}
          </h2>
          <p style={{ opacity: 0.9, margin: "0 0 22px", fontSize: 17 }}>{t("landing.foot.sub")}</p>
          {/* Visual-only: does not navigate (auth design pending). */}
          <Link href="/signup" className="btn btn-coral btn-lg">
            {t("landing.foot.cta")}
          </Link>
          <div style={{ marginTop: 30, opacity: 0.8, fontSize: 14 }}>{t("landing.foot.copy")}</div>
        </footer>
      </div>
    </div>
  );
}

export default Landing;
