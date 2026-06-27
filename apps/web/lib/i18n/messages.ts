/**
 * Bilingual message catalog (Georgian primary, English secondary) — CLAUDE.md
 * Stack: "i18n for Georgian + English". Every user-visible string in the app
 * MUST come from here (FE i18n gate), never be hardcoded in a component.
 *
 * This is the minimal catalog established by us_role_access_control (no i18n
 * util existed before). It currently covers the two cross-cutting authz screens
 * (Forbidden /403, Session-expired /login?expired=1). Other stories append their
 * own keys to this same catalog as they land.
 *
 * Copy for the two screens is taken verbatim from stories/us_role_access_control/ux.md
 * (§Copy / Labels) and is deliberately NEUTRAL — it never names a resource, id,
 * or owner, and is identical for "doesn't exist" vs "exists-but-forbidden"
 * (EDGE-1 anti-enumeration).
 */

export const LOCALES = ['ka', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** Georgian is the primary locale (matches <html lang="ka"> in app/layout.tsx). */
export const DEFAULT_LOCALE: Locale = 'ka';

export const messages = {
  ka: {
    'forbidden.title': 'თქვენ არ გაქვთ წვდომა ამ გვერდზე',
    'forbidden.body':
      'ეს გვერდი ან ჩანაწერი თქვენი ანგარიშისთვის ხელმისაწვდომი არ არის.',
    'forbidden.primary': 'მთავარ გვერდზე',
    'forbidden.back': 'უკან დაბრუნება',
    'forbidden.region': 'წვდომა შეზღუდულია',

    'sessionExpired.banner': 'თქვენი სესია ამოიწურა. გთხოვთ, ხელახლა შეხვიდეთ.',
  },
  en: {
    'forbidden.title': "You don't have access to this",
    'forbidden.body': "This page or item isn't available to your account.",
    'forbidden.primary': 'Back to home',
    'forbidden.back': 'Go back',
    'forbidden.region': 'Access restricted',

    'sessionExpired.banner': 'Your session has expired. Please log in again.',
  },
} as const satisfies Record<Locale, Record<string, string>>;

/** Every message key (derived from the primary locale's catalog). */
export type MessageKey = keyof (typeof messages)['ka'];
