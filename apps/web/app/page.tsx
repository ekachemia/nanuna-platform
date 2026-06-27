import Link from "next/link";

/**
 * Nanuna landing / home.
 * On-brand Coral Crush: teal structural hero, coral CTA, warm bg, soft rounded cards.
 * Entry points mirror the Public/Auth shell in ux/app_map.md (Sign up · Log in).
 */
export default function HomePage() {
  return (
    <main>
      {/* Hero — teal = structure/trust */}
      <section
        style={{
          backgroundColor: "var(--color-teal)",
          color: "#ffffff",
          padding: "var(--space-64) var(--space-24)",
        }}
      >
        <div style={{ maxWidth: 880, margin: "0 auto" }}>
          <p
            style={{
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              fontSize: 12,
              fontWeight: 600,
              color: "var(--color-peach)",
              margin: "0 0 var(--space-12)",
            }}
          >
            Nanuna · ნანუნა
          </p>
          <h1 style={{ color: "#ffffff", fontSize: 48, lineHeight: 1.15 }}>
            Beauty &amp; wellness with built-in childcare
          </h1>
          {/* Bilingual touch — Georgian primary, English secondary */}
          <p
            lang="ka"
            style={{
              color: "var(--color-peach)",
              fontSize: 20,
              margin: "0 0 var(--space-8)",
            }}
          >
            სილამაზე და კეთილდღეობა — დედებისთვის თბილისში
          </p>
          <p
            style={{
              color: "rgba(255,255,255,0.92)",
              fontSize: 17,
              maxWidth: 560,
              margin: "0 0 var(--space-32)",
            }}
          >
            For mothers in Tbilisi: book a treatment, and we look after your
            children while you take a moment for yourself.
          </p>
          <div
            style={{
              display: "flex",
              gap: "var(--space-16)",
              flexWrap: "wrap",
            }}
          >
            <Link href="/signup" className="btn-primary">
              Get started · დაიწყე
            </Link>
            <Link
              href="/login"
              className="btn-secondary"
              style={{
                backgroundColor: "transparent",
                color: "#ffffff",
                borderColor: "#ffffff",
              }}
            >
              Log in · შესვლა
            </Link>
          </div>
        </div>
      </section>

      {/* Entry cards — areas from the app map */}
      <section
        style={{
          maxWidth: 880,
          margin: "0 auto",
          padding: "var(--space-48) var(--space-24)",
        }}
      >
        <h2>Where to next?</h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "var(--space-24)",
            marginTop: "var(--space-24)",
          }}
        >
          <article className="card">
            <h3>New here?</h3>
            <p>
              Create a free account, add your children, and book your first
              visit.
            </p>
            <Link href="/signup" className="btn-primary">
              Sign up
            </Link>
          </article>

          <article className="card">
            <h3>Already with us?</h3>
            <p>
              Log in to manage bookings, your wallet, and your children&apos;s
              profiles.
            </p>
            <Link href="/login" className="btn-secondary">
              Log in
            </Link>
          </article>

          <article className="card">
            <h3>Staff &amp; caregivers</h3>
            <p>
              Reception and Nanuna caregivers sign in with the same login to
              reach their console.
            </p>
            <Link href="/login" className="btn-secondary">
              Staff log in
            </Link>
          </article>
        </div>
      </section>

      <footer
        style={{
          borderTop: "1px solid var(--color-border)",
          padding: "var(--space-24)",
          textAlign: "center",
          color: "var(--color-muted)",
          fontSize: 13,
        }}
      >
        Nanuna · ნანუნა — Tbilisi
      </footer>
    </main>
  );
}
