# Nanuna website

Public website for Nanuna (Tbilisi): a landing page and an online booking page.
Online booking is powered by the **MySalon integration API**; staff manage bookings in the MySalon CRM.

- Framework: Next.js 14 (React, TypeScript), Georgian + English.
- Run locally: `npm install` then `npm run dev` (http://localhost:3000).
- Checks: `npm run typecheck`, `npm run build`.
- Brand guide: `docs/brand-guide.md`.

## Status
- Landing page: done.
- `/book`: temporary "call us" page until the MySalon booking flow is built.

## The earlier full platform
The original, much larger version (backend, database, accounts, staff console, childcare tracking)
is preserved in the repository `ekachemia/nanuna-platform-backup`, and in this repository's history
before the `site-v2` branch.

## Secrets
Never commit MySalon's **secret key** (`sk_live_...`). Only the public key (`pk_live_...`) is meant for the browser.
