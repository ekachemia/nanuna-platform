# Nanuna — Brand Tokens ("Coral Crush")

> Source of truth for the visual system. Drives the Figma design system and the eventual
> frontend (Next.js theme / CSS variables / Tailwind config). The four **core** colors were
> provided by the founder; neutrals + semantics + tints/shades are the extension needed to build
> a usable UI. Logo: see `brand/` (file pending).

## Core palette (provided)

| Token | Hex | Role |
|---|---|---|
| `peach` | `#FFDED2` | Soft tint — card fills, subtle backgrounds, hover wash |
| `coral` | `#FF7A59` | **Accent** — primary CTAs, highlights, active states |
| `salmon` | `#F0A28C` | Secondary — supporting fills, coral hover/pressed bridge |
| `teal` | `#0E8C8B` | **Primary** — nav, headers, links, key surfaces, trust |

## Extended palette (added to complete the system)

### Brand scales (tints/shades for states)
| Token | Hex | Use |
|---|---|---|
| `teal-700` | `#0A6E6D` | Teal hover / pressed |
| `teal-50` | `#E0F0EF` | Teal tint background |
| `coral-700` | `#E85C3C` | Coral hover / pressed |
| `coral-50` | `#FFE7DF` | Coral tint background |

### Neutrals (warm-toned to sit with coral/peach)
| Token | Hex | Use |
|---|---|---|
| `ink` | `#0C2B2B` | Primary text (deep teal-charcoal, warmer than black) |
| `body` | `#3D4B4A` | Body text / secondary |
| `muted` | `#7E8C8A` | Tertiary text, placeholders, captions |
| `border` | `#ECE0D9` | Hairlines, input borders, dividers (warm) |
| `surface` | `#FFFFFF` | Cards, sheets |
| `bg` | `#FFF8F4` | App background (warm off-white, peach-leaning) |

### Semantic
| Token | Hex | Use |
|---|---|---|
| `success` | `#2E9E7A` | Confirmations, settled, verified |
| `warning` | `#E8A33D` | Caution, payment_pending |
| `error` | `#D64545` | Errors, blocks, no-show (kept distinct from coral accent) |
| `info` | `#0E8C8B` | Informational (reuses teal) |

### Status pills (domain — maps to business_logic state machines)
| State | Fill | Text |
|---|---|---|
| `in_care` | `teal-50` | `teal-700` |
| `released` | `border` | `body` |
| `open` (visit) | `coral-50` | `coral-700` |
| `settled` | `#E3F3EC` | `success` |
| `payment_pending` | `#FBEFD8` | `warning` |
| `booked` | `teal-50` | `teal-700` |
| `cancelled` / `no_show` | `#FBE3E3` | `error` |

## Typography (Georgian + English — both faces cover ქართული)

| Role | Family | Weights |
|---|---|---|
| Display / Headings | **Noto Serif Georgian** | 600 / 700 |
| Body / UI | **FiraGO** | 400 / 500 / 600 |
| Numeric / data (tabular) | FiraGO (tabular figures) | 400 / 500 |

> **Figma substitution note:** FiraGO and Noto Serif Georgian were **not available** in the Figma
> instance used for the design file, so the Figma design system uses **Noto Sans Georgian** as a
> single bilingual superfamily (ExtraBold/Bold for display+headings, Medium/Regular for body).
> The production frontend should still load **FiraGO** (body) + **Noto Serif Georgian** (display)
> via webfonts (both on Google Fonts) for the intended serif/sans contrast — both cover ქართული.

### Type scale (px / line-height)
| Token | Size / LH | Weight | Face |
|---|---|---|---|
| display | 48 / 56 | 700 | Noto Serif Georgian |
| h1 | 34 / 42 | 700 | Noto Serif Georgian |
| h2 | 26 / 34 | 600 | Noto Serif Georgian |
| h3 | 20 / 28 | 600 | FiraGO |
| body-lg | 17 / 26 | 400 | FiraGO |
| body | 15 / 24 | 400 | FiraGO |
| label | 14 / 20 | 500 | FiraGO |
| caption | 13 / 18 | 400 | FiraGO |
| overline | 12 / 16 (tracked +6%) | 600 | FiraGO |

## Spacing, radius, elevation

- **Spacing scale (4pt):** 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64
- **Radius:** `sm` 8 · `md` 12 · `lg` 20 (cards) · `xl` 28 · `pill` 999 — soft/rounded to match the nurturing, child-friendly tone
- **Elevation (warm-tinted shadows):**
  - `e1`: 0 1px 2px rgba(12,43,43,.06), 0 1px 3px rgba(12,43,43,.08)
  - `e2`: 0 4px 12px rgba(12,43,43,.08)
  - `e3`: 0 12px 28px rgba(12,43,43,.12)

## Usage principles

- **Teal = structure, Coral = action.** Calm teal for nav/headers/links; reserve vivid coral for the single most important action on a screen so it stays high-signal.
- **Peach for warmth, not noise.** Use peach/salmon for soft fills and section washes, never for text.
- **Error ≠ coral.** Coral is a positive accent; destructive/blocking states use `error` red so meaning stays unambiguous (matters for the safety blocks: ratio cap, mother-only release, close-blocked).
- **WCAG AA:** body text uses `ink`/`body` on `surface`/`bg` (passes AA). Coral CTAs use white text — verify contrast at small sizes; for small coral text, use `coral-700`.
