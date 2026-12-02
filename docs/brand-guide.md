# Nanuna — Brand Tokens ("Coral Crush")

> Source of truth for the visual system. Drives the Figma design system and the eventual
> frontend (Next.js theme / CSS variables / Tailwind config). The four **core** colors were
> provided by the founder; neutrals + semantics + tints/shades are the extension needed to build
> a usable UI. Logo: see `brand/` (file pending).

> **Palette updated 2 Dec 2026.** Core colors are now Deep teal `#205B57`, Terracotta `#C87964`,
> Soft sand `#E9D8C9` and Ivory `#FAF7F2`. Token names below (`teal`, `coral`, `peach`) are kept so
> existing code keeps working; `coral` now means terracotta and `peach` now means soft sand. Small
> terracotta text must use `coral-700` (`#9C5440`), because `#C87964` is too pale to read at small sizes.
> The website styles live in `app/globals.css` (landing page) and `app/book/booking.css` (booking page).

## Core palette (provided)

| Token | Hex | Role |
|---|---|---|
| `peach` | `#E9D8C9` | Soft tint — card fills, subtle backgrounds, hover wash |
| `coral` | `#C87964` | **Accent** — primary CTAs, highlights, active states |
| `salmon` | `#D9A08E` | Secondary — supporting fills, coral hover/pressed bridge |
| `teal` | `#205B57` | **Primary** — nav, headers, links, key surfaces, trust |

## Extended palette (added to complete the system)

### Brand scales (tints/shades for states)
| Token | Hex | Use |
|---|---|---|
| `teal-700` | `#174744` | Teal hover / pressed |
| `teal-50` | `#E1ECEA` | Teal tint background |
| `coral-700` | `#9C5440` | Coral hover / pressed |
| `coral-50` | `#F2E4D8` | Coral tint background |

### Neutrals (warm-toned to sit with coral/peach)
| Token | Hex | Use |
|---|---|---|
| `ink` | `#163432` | Primary text (deep teal-charcoal, warmer than black) |
| `body` | `#3F5A57` | Body text / secondary |
| `muted` | `#6B827F` | Tertiary text, placeholders, captions |
| `border` | `#E4D3C4` | Hairlines, input borders, dividers (warm) |
| `surface` | `#FFFFFF` | Cards, sheets |
| `bg` | `#FAF7F2` | App background (warm off-white, peach-leaning) |

### Semantic
| Token | Hex | Use |
|---|---|---|
| `success` | `#2E9E7A` | Confirmations, settled, verified |
| `warning` | `#E8A33D` | Caution, payment_pending |
| `error` | `#D64545` | Errors, blocks, no-show (kept distinct from coral accent) |
| `info` | `#205B57` | Informational (reuses teal) |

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
  - `e1`: 0 1px 2px rgba(22, 52, 50,.06), 0 1px 3px rgba(22, 52, 50,.08)
  - `e2`: 0 4px 12px rgba(22, 52, 50,.08)
  - `e3`: 0 12px 28px rgba(22, 52, 50,.12)

## Usage principles

- **Teal = structure, Coral = action.** Calm teal for nav/headers/links; reserve vivid coral for the single most important action on a screen so it stays high-signal.
- **Peach for warmth, not noise.** Use peach/salmon for soft fills and section washes, never for text.
- **Error ≠ coral.** Coral is a positive accent; destructive/blocking states use `error` red so meaning stays unambiguous (matters for the safety blocks: ratio cap, mother-only release, close-blocked).
- **WCAG AA:** body text uses `ink`/`body` on `surface`/`bg` (passes AA). Coral CTAs use white text — verify contrast at small sizes; for small coral text, use `coral-700`.
