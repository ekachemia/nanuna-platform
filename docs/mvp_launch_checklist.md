# Nanuna — MVP Launch Checklist

> Everything needed to ship the MVP (the in-venue visit loop with **desk payment**; in-app
> wallet/auto-charge is Wave 2). Status: ✅ done · ⏳ in progress · ☐ to do · 👤 needs you / external account.
> Last updated 2026-06-27.

The MVP = 24 stories across 6 epics: **identity · profiles · scheduling · childcare · billing · notifications** (payments epic is Wave 2).

---

## 0. Done so far
- ✅ PRD, domain (`business_logic.md`), service decomposition, 28 story specs, UX app-map + per-story UX
- ✅ Stack chosen (TS · NestJS · Next.js · Supabase/Postgres · Drizzle · Resend · Vitest/Playwright)
- ✅ MVP roadmap + epic waves; pre-dev optimization report
- ✅ Tech design + independent review for all **24 MVP stories** → advanced to `stage:dev` (14 `security-required`)
- ✅ Monorepo scaffold (apps/web, services/api, packages/types, supabase, CI) — typechecks + web builds
- ✅ Brand system (`brand/coral_crush.md`) + web theme wired

---

## 1. Engineering — build the 24 MVP stories  ⏳
Each story: `/sdlc-build <id> be` → `/sdlc-verify <id> be` → `/sdlc-build <id> fe` → `/sdlc-verify <id> fe` → (Security if flagged) → PR review → done. **Dependency build order:**

- ☐ **identity** (4): `us_role_access_control` (authz spine — first), `us_mother_signup`, `us_mother_login`, `us_staff_accounts`
- ☐ **profiles** (3): create / edit / reception-manage child
- ☐ **scheduling** (5): service_catalog, providers_rooms, book_appointment, walk_in_booking, cancel_reschedule
- ☐ **childcare** (4): checkin_assign, child_release, childcare_metering, nanuna_dashboard
- ☐ **billing** (5): open_visit, close_visit, cafe_retail_catalog, post_charges, void_line_item *(incl. desk mark-paid → settled)*
- ☐ **notifications** (3): email_verification, booking_confirmation_email, receipt_email
- ☐ **Security stage** for the 14 `security-required` stories (authz/PII/child-safety/money) — confirmed findings block merge
- ☐ All **golden-race parallel-transaction tests** green (no-double-book, single-open-visit, custody integrity, ratio cap, mother-only release, exactly-once metering)
- ☐ `/sdlc-optimize post-dev` after build (realised effort + cleanup)

## 2. Infrastructure & third parties  👤 (needs your accounts)
- 👤 **Supabase project** (prod; ideally a staging too): create → record `SUPABASE_URL`, anon key, service-role key
  - ☐ Auth: email confirmations ON, password min 8, redirect URLs, JWT `app_metadata.role`
  - ☐ Custom **SMTP = Resend** (so auth verification email sends via Resend)
  - ☐ Storage bucket `child-photos` (private + RLS path-scoped to the owning mother)
  - ☐ Apply migrations (`supabase db reset` / `db push`); enable `citext` + `btree_gist`
- 👤 **Resend**: account + **verified sending domain** (SPF/DKIM/DMARC DNS) + API key; React Email templates (GE+EN: verification, booking confirm, 2h reminder, receipt)
- 👤 **Hosting**: Vercel project (web) + env; Fly.io app (NestJS API) + secrets; wire both to Supabase
- 👤 **Local dev**: install **Docker Desktop** + **Supabase CLI** (`brew install supabase/tap/supabase`), then `corepack enable`, `pnpm install`, `supabase start`, `supabase db reset`
- 👤 **Domain name** + DNS for the app and email
- ☐ Secrets management (Vercel/Fly env, GitHub Actions secrets) — never commit keys

## 3. Repo & process  ⏳
- 👤 **Commit + push** scaffold + all design artifacts to **`ekachemia/nanuna-platform`** (currently in the template working copy; `origin` still points at the template, `nanuna` remote → product repo). Repoint `origin` or adopt the product repo as the dev target.
- ☐ Make **CI green** on the product repo (the scaffolded `ci.yml` uses pnpm/action-setup; add a Postgres/Supabase service for the golden-race integration tests)
- ☐ Branch protection + required checks on `main`; PR review gate
- ☐ Keep the **Administrator** service running (or host it) for board transitions during build
- ☐ Wave-2 packs: generate `context_pack.md` for the 4 payments stories when designed

## 4. Compliance & legal  👤 (flagged in PRD — real before launch)
- 👤 **Georgia data-protection law** — children's health data (allergies/medical) + payment data are sensitive: privacy policy, lawful basis/consent, retention + redaction (already in `audit_log` design), data-subject rights (incl. child-profile erasure — currently an Open Question)
- 👤 **Childcare licensing / safeguarding** — on-premise child supervision: licensing, staff vetting/background checks, caregiver ratios (system enforces 1:2)
- 👤 **Terms of Service + Privacy Policy + cookie/consent** published in app
- 👤 **PCI / desk payment** — MVP takes payment at the desk (cash/venue POS terminal); ensure the POS is PCI-compliant. (In-app card tokenization is Wave 2.)
- ☐ Security review decision on **Q-1** (explicit "email already registered" vs anti-enumeration)

## 5. Product content & operations  👤
- 👤 **Finalize OPEN values:** childcare **hourly rate**, **cancellation fee amount**, service prices (GEL), café/retail prices *(ratio cap already set = 2)*
- 👤 **Seed catalog data:** treatments + prices, providers, rooms, café/retail items
- 👤 **Staff accounts:** create `admin`, then `reception_admin` + `nanuna` accounts; train reception on the console + Nanunas on the dashboard
- 👤 **Translations:** Georgian + English for all UI + email copy (WCAG AA + correct Georgian rendering)
- ☐ **Wave-2 prep (non-blocking):** `/sdlc-research <processor>` for a GEL + PCI-tokenizing payment processor

## 6. Pre-launch validation  ☐
- ☐ E2e smoke of core journeys: **J1** mother onboarding (signup→verify→login→add child→book) and **J3** the full reception visit lifecycle (arrive→open visit→check-in/assign→charges→release→close→mark-paid→receipt)
- ☐ Accessibility (WCAG AA) audit; Georgian + English pass
- ☐ Monitoring/logging, error tracking (e.g. Sentry), DB backups, uptime
- ☐ Perf sanity for single-location load
- ☐ **UAT at the venue** with real reception + Nanuna staff before opening to mothers

## 7. Design-doc hygiene (non-blocking)  ☐
- ☐ `business_logic.md` §M reconciliation note for new tables introduced in tech (`login_attempts`, `custody_release_tokens`, `custody_activity`, `scheduled_notifications`) + the Supabase auth.users/public.users split
- ☐ Confirm the 1 story missing a `ux.md` (27/28) before its FE build
- ☐ Resume the Figma UI design (parked) — design system + screens — in a paid Figma seat or as coded screens

---

### Critical path to a usable MVP
**Supabase + Resend live (§2)** → **build identity → profiles → scheduling ∥ childcare → billing → notifications (§1)** → **seed catalog + staff (§5)** → **compliance sign-off (§4)** → **UAT (§6)** → launch.
