# project_idea.md — Nanuna

**Nanuna is a beauty & wellness destination for mothers, where childcare is built in.** In a
single Tbilisi flagship, a mother gets hair, nail, facial, and wellness treatments while a
dedicated trained caregiver (a *Nanuna*) looks after her child in the same building — with a
rooftop café for a moment to herself. A web app ties it together: child profiles, booking,
a single auto-paid tab, and care metered by time.

## The problem

Mothers of young children lose access to self-care because there is nowhere to *go* with the
child. Today they leave the child with family, hire a babysitter, rush appointments, or skip
self-care entirely. Nanuna removes the childcare barrier and makes the whole visit — services,
care, café, retail — seamless and paid through one app.

## Audiences — who uses it

| Side | Who | What they do | Pays Nanuna? |
|---|---|---|---|
| Customer | **Mother** | Manages her account + child profile(s), books services, opens a visit on arrival, pays via wallet | **Yes** — pay-per-use wallet (services + metered childcare + café + retail) |
| Staff | **Reception / Admin** | Books appointments + walk-ins, checks children in/out, assigns Nanunas, posts café/retail charges, reconciles payments | No (operator) |
| Staff | **Nanuna (caregiver)** | Sees assigned children + allergies/special needs; logs check-in/out and activities | No (operator) |

The **child** is not a user — they have a mother-owned profile and are the subject of custody
and childcare metering. The value lives in the **cross-side handoff**: the mother safely hands
the child to a Nanuna, freeing her to consume services that all settle to one tab.

## The wedge and the prize

**Wedge:** childcare is the unlock — it is what gets a mother through the door at all.
**Prize:** once she is in, she consumes high-margin services, café, and retail on a single
frictionless tab, and returns regularly because nowhere else lets her do this.

## The single most important design fact

**The *visit* is the spine.** One open visit per mother per arrival accumulates every line item
— services, **per-hour metered childcare** (derived from custody check-in/out timestamps), café,
and retail — and settles atomically to her card-on-file wallet. A child is always in exactly one
custody state (checked-in to a named Nanuna, or released to the **registered mother only**), and
that custody record is simultaneously the **safety chain of custody** and the **childcare billing
meter**.

---

For the full, end-to-end domain — roles, entities, workflow phases, money flow, edge cases,
glossary — read [business_logic.md](business_logic.md). It is the source of truth. Every agent
in this SDLC loads it on every run.
