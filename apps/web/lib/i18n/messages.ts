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

    // --- us_mother_signup: signup form ---
    'signup.title': 'ანგარიშის შექმნა',
    'signup.subtitle': 'შეიყვანეთ ელფოსტა და პაროლი, რომ დაიწყოთ Nanuna-ს გამოყენება.',
    'signup.email.label': 'ელფოსტა',
    'signup.password.label': 'პაროლი',
    'signup.password.hint': 'მინიმუმ 8 სიმბოლო.',
    'signup.confirm.label': 'გაიმეორეთ პაროლი',
    'signup.submit': 'რეგისტრაცია',
    'signup.submitting': 'მიმდინარეობს...',
    'signup.haveAccount': 'უკვე გაქვთ ანგარიში?',
    'signup.login': 'შესვლა',
    'signup.error.emailRequired': 'ელფოსტა სავალდებულოა.',
    'signup.error.emailInvalid': 'შეიყვანეთ სწორი ელფოსტა.',
    'signup.error.passwordTooShort': 'პაროლი უნდა იყოს მინიმუმ 8 სიმბოლო.',
    'signup.error.confirmMismatch': 'პაროლები არ ემთხვევა.',
    'signup.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',

    // --- us_mother_signup: already-registered notice (D-2) ---
    'signup.exists.title': 'ეს ელფოსტა უკვე დარეგისტრირებულია',
    'signup.exists.body': 'ამ ელფოსტით ანგარიში უკვე არსებობს. გთხოვთ, შეხვიდეთ.',
    'signup.exists.login': 'შესვლაზე გადასვლა',

    // --- us_mother_signup: check-your-email (success) + resend (AC-5) ---
    'checkEmail.title': 'შეამოწმეთ თქვენი ელფოსტა',
    'checkEmail.body': 'გამოგზავნილია დადასტურების ბმული. გახსენით ის ანგარიშის გასააქტიურებლად.',
    'checkEmail.resend.prompt': 'არ მიგიღიათ წერილი?',
    'checkEmail.resend.action': 'ხელახლა გამოგზავნა',
    'checkEmail.resend.sending': 'იგზავნება...',
    'checkEmail.resend.sent': 'დადასტურების ბმული ხელახლა გაიგზავნა.',
    'checkEmail.resend.error': 'ხელახლა გაგზავნა ვერ მოხერხდა. სცადეთ მოგვიანებით.',

    // --- us_mother_signup: verification result (AC-2 / EDGE-2/3/4) ---
    'verify.loading': 'მიმდინარეობს დადასტურება...',
    'verify.region': 'ელფოსტის დადასტურება',
    'verify.success.title': 'ელფოსტა დადასტურდა',
    'verify.success.body': 'თქვენი ანგარიში გააქტიურდა. ახლა შეგიძლიათ შეხვიდეთ.',
    'verify.success.login': 'შესვლა',
    'verify.already.title': 'უკვე დადასტურებულია',
    'verify.already.body': 'ეს ანგარიში უკვე დადასტურებულია. გთხოვთ, შეხვიდეთ.',
    'verify.expired.title': 'ბმულს ვადა გაუვიდა',
    'verify.expired.body': 'დადასტურების ბმულს ვადა გაუვიდა ან არასწორია. გამოითხოვეთ ახალი.',
    'verify.invalid.title': 'ბმული არასწორია',
    'verify.invalid.body': 'ეს ბმული არასწორია ან ვადაგასულია. გამოითხოვეთ ახალი.',
    'verify.resend.label': 'ელფოსტა',
    'verify.resend.action': 'ახალი ბმულის გამოთხოვა',
    'verify.resend.sending': 'იგზავნება...',
    'verify.resend.sent': 'ახალი დადასტურების ბმული გაიგზავნა.',
    'verify.resend.error': 'გაგზავნა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'verify.resend.emailRequired': 'შეიყვანეთ თქვენი ელფოსტა.',
  },
  en: {
    'forbidden.title': "You don't have access to this",
    'forbidden.body': "This page or item isn't available to your account.",
    'forbidden.primary': 'Back to home',
    'forbidden.back': 'Go back',
    'forbidden.region': 'Access restricted',

    'sessionExpired.banner': 'Your session has expired. Please log in again.',

    // --- us_mother_signup: signup form ---
    'signup.title': 'Create your account',
    'signup.subtitle': 'Enter your email and a password to start using Nanuna.',
    'signup.email.label': 'Email',
    'signup.password.label': 'Password',
    'signup.password.hint': 'At least 8 characters.',
    'signup.confirm.label': 'Confirm password',
    'signup.submit': 'Sign up',
    'signup.submitting': 'Signing up…',
    'signup.haveAccount': 'Already have an account?',
    'signup.login': 'Log in',
    'signup.error.emailRequired': 'Email is required.',
    'signup.error.emailInvalid': 'Enter a valid email address.',
    'signup.error.passwordTooShort': 'Password must be at least 8 characters.',
    'signup.error.confirmMismatch': 'Passwords do not match.',
    'signup.error.server': 'Something went wrong. Please try again.',

    // --- us_mother_signup: already-registered notice (D-2) ---
    'signup.exists.title': 'This email is already registered',
    'signup.exists.body': 'An account already exists for this email. Please log in.',
    'signup.exists.login': 'Go to log in',

    // --- us_mother_signup: check-your-email (success) + resend (AC-5) ---
    'checkEmail.title': 'Check your email',
    'checkEmail.body': 'We sent a verification link. Open it to activate your account.',
    'checkEmail.resend.prompt': "Didn't get the email?",
    'checkEmail.resend.action': 'Resend verification',
    'checkEmail.resend.sending': 'Sending…',
    'checkEmail.resend.sent': 'Verification link resent.',
    'checkEmail.resend.error': "Couldn't resend. Please try again later.",

    // --- us_mother_signup: verification result (AC-2 / EDGE-2/3/4) ---
    'verify.loading': 'Verifying…',
    'verify.region': 'Email verification',
    'verify.success.title': 'Email verified',
    'verify.success.body': 'Your account is active. You can now log in.',
    'verify.success.login': 'Log in',
    'verify.already.title': 'Already verified',
    'verify.already.body': 'This account is already verified. Please log in.',
    'verify.expired.title': 'Link expired',
    'verify.expired.body': 'This verification link has expired or is invalid. Request a new one.',
    'verify.invalid.title': 'Invalid link',
    'verify.invalid.body': 'This link is invalid or expired. Request a new one.',
    'verify.resend.label': 'Email',
    'verify.resend.action': 'Send a new link',
    'verify.resend.sending': 'Sending…',
    'verify.resend.sent': 'A new verification link has been sent.',
    'verify.resend.error': "Couldn't send. Please try again.",
    'verify.resend.emailRequired': 'Enter your email.',
  },
} as const satisfies Record<Locale, Record<string, string>>;

/** Every message key (derived from the primary locale's catalog). */
export type MessageKey = keyof (typeof messages)['ka'];
