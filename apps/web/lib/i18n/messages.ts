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

    // --- us_mother_login: login form (AC-1) ---
    'login.title': 'შესვლა',
    'login.email.label': 'ელფოსტა',
    'login.password.label': 'პაროლი',
    'login.password.show': 'ჩვენება',
    'login.password.hide': 'დამალვა',
    'login.submit': 'შესვლა',
    'login.submitting': 'მიმდინარეობს...',
    'login.forgot': 'დაგავიწყდათ პაროლი?',
    'login.noAccount': 'ახალი ხართ Nanuna-ზე?',
    'login.signup': 'ანგარიშის შექმნა',
    'login.error.emailRequired': 'ელფოსტა სავალდებულოა.',
    'login.error.emailInvalid': 'შეიყვანეთ სწორი ელფოსტა.',
    'login.error.passwordRequired': 'პაროლი სავალდებულოა.',
    // Generic credentials error — never reveals whether the email exists (AC-3).
    'login.error.invalidCredentials': 'ელფოსტა ან პაროლი არასწორია.',
    'login.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Account-locked notice (AC-4 / EDGE-3) — approximate, no live countdown.
    'login.locked.message': 'ძალიან ბევრი მცდელობა. სცადეთ ხელახლა დაახლოებით 15 წუთში.',
    'login.locked.forgot': 'დაგავიწყდათ პაროლი? აღადგინეთ.',
    // Verify-email-first notice (AC-2) + resend.
    'login.unverified.message': 'გთხოვთ, შესვლამდე დაადასტუროთ ელფოსტა.',
    'login.unverified.resend': 'ხელახლა გამოგზავნა დადასტურების ბმული',
    'login.unverified.sending': 'იგზავნება...',
    'login.unverified.sent': 'დადასტურების ბმული ხელახლა გაიგზავნა.',
    'login.unverified.resendError': 'ხელახლა გაგზავნა ვერ მოხერხდა. სცადეთ მოგვიანებით.',

    // --- us_mother_login: forgot-password request (AC-5 / EDGE-1) ---
    'forgot.title': 'პაროლის აღდგენა',
    'forgot.subtitle': 'შეიყვანეთ ელფოსტა და გამოგიგზავნით აღდგენის ბმულს.',
    'forgot.email.label': 'ელფოსტა',
    'forgot.submit': 'ბმულის გამოგზავნა',
    'forgot.submitting': 'იგზავნება...',
    'forgot.backToLogin': 'დაბრუნება შესვლაზე',
    'forgot.error.emailRequired': 'ელფოსტა სავალდებულოა.',
    'forgot.error.emailInvalid': 'შეიყვანეთ სწორი ელფოსტა.',
    'forgot.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Neutral reset-link-sent confirmation (EDGE-1 — leaks no account existence).
    'forgot.sent.title': 'შეამოწმეთ თქვენი ელფოსტა',
    'forgot.sent.body': 'თუ ამ ელფოსტისთვის ანგარიში არსებობს, აღდგენის ბმული გამოგზავნილია.',
    'forgot.sent.retry': 'არ მიგიღიათ? სცადეთ ხელახლა',

    // --- us_mother_login: set-new-password (AC-6 / EDGE-2) ---
    'reset.title': 'ახალი პაროლის დაყენება',
    'reset.password.label': 'ახალი პაროლი',
    'reset.confirm.label': 'გაიმეორეთ პაროლი',
    'reset.password.hint': 'მინიმუმ 8 სიმბოლო.',
    'reset.submit': 'ახალი პაროლის დაყენება',
    'reset.submitting': 'მიმდინარეობს...',
    'reset.region': 'პაროლის აღდგენა',
    'reset.error.passwordTooShort': 'პაროლი უნდა იყოს მინიმუმ 8 სიმბოლო.',
    'reset.error.confirmMismatch': 'პაროლები არ ემთხვევა.',
    'reset.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Reset success (AC-6).
    'reset.success.title': 'თქვენი პაროლი შეიცვალა',
    'reset.success.login': 'შესვლა',
    // Reset failed — expired / used / invalid token (EDGE-2).
    'reset.failed.title': 'ბმული აღარ მოქმედებს',
    'reset.failed.body': 'ეს ბმული ვადაგასულია ან უკვე გამოყენებულია.',
    'reset.failed.requestNew': 'ახალი ბმულის მოთხოვნა',

    // --- us_staff_accounts: staff list (admin) ---
    'staff.list.title': 'პერსონალი',
    'staff.list.subtitle': 'ნახეთ პერსონალის ანგარიშები და როლები.',
    'staff.list.create': 'ანგარიშის შექმნა',
    'staff.list.loading': 'იტვირთება...',
    'staff.list.empty': 'პერსონალის ანგარიშები ჯერ არ არის. შექმენით პირველი.',
    'staff.list.error': 'პერსონალის ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'staff.list.retry': 'ხელახლა ცდა',
    'staff.list.col.email': 'ელფოსტა',
    'staff.list.col.role': 'როლი',
    'staff.list.col.status': 'სტატუსი',
    'staff.list.col.actions': 'მოქმედებები',
    // Role labels.
    'staff.role.reception_admin': 'მიმღების ადმინისტრატორი',
    'staff.role.nanuna': 'ნანუნა',
    'staff.role.admin': 'ადმინისტრატორი',
    // Account status labels.
    'staff.status.invite_pending': 'მოწვევა მოლოდინში',
    'staff.status.active': 'აქტიური',

    // --- us_staff_accounts: role-change control (AC-4) ---
    'staff.role.change.label': 'როლის შეცვლა',
    'staff.role.change.save': 'შენახვა',
    'staff.role.change.saving': 'ინახება...',
    'staff.role.change.success': 'როლი განახლდა.',
    'staff.role.change.lastAdmin': 'ბოლო ადმინისტრატორის როლის შეცვლა შეუძლებელია.',
    'staff.role.change.notFound': 'ეს ანგარიში ვერ მოიძებნა.',
    'staff.role.change.error': 'როლის შეცვლა ვერ მოხერხდა. სცადეთ ხელახლა.',

    // --- us_staff_accounts: create-staff form (AC-1 / EDGE-1) ---
    'staff.create.title': 'პერსონალის ანგარიშის შექმნა',
    'staff.create.subtitle': 'შეიყვანეთ ელფოსტა და აირჩიეთ როლი. მოწვევის ბმული გაიგზავნება ელფოსტაზე.',
    'staff.create.email.label': 'ელფოსტა',
    'staff.create.role.label': 'როლი',
    'staff.create.submit': 'მოწვევის გაგზავნა',
    'staff.create.submitting': 'იგზავნება...',
    'staff.create.cancel': 'გაუქმება',
    'staff.create.back': 'პერსონალი',
    'staff.create.error.emailRequired': 'ელფოსტა სავალდებულოა.',
    'staff.create.error.emailInvalid': 'შეიყვანეთ სწორი ელფოსტა.',
    'staff.create.error.roleRequired': 'აირჩიეთ როლი.',
    'staff.create.error.emailInUse': 'ეს ელფოსტა უკვე გამოყენებულია.',
    'staff.create.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Invite-sent confirmation.
    'staff.create.sent.title': 'მოწვევა გაიგზავნა',
    'staff.create.sent.body': 'მოწვევის ბმული გაიგზავნა ელფოსტაზე პაროლის დასაყენებლად.',
    'staff.create.sent.backToList': 'პერსონალის სიაში დაბრუნება',
    'staff.create.sent.another': 'კიდევ ერთის შექმნა',

    // --- us_staff_accounts: set-password (invitee, AC-2 / EDGE-3) ---
    'staff.accept.title': 'დააყენეთ თქვენი პაროლი',
    'staff.accept.subtitle': 'შექმენით პაროლი ანგარიშზე წვდომის დასაწყებად.',
    'staff.accept.password.label': 'პაროლი',
    'staff.accept.password.hint': 'მინიმუმ 8 სიმბოლო.',
    'staff.accept.confirm.label': 'გაიმეორეთ პაროლი',
    'staff.accept.submit': 'პაროლის დაყენება',
    'staff.accept.submitting': 'მიმდინარეობს...',
    'staff.accept.region': 'პაროლის დაყენება',
    'staff.accept.error.passwordTooShort': 'პაროლი უნდა იყოს მინიმუმ 8 სიმბოლო.',
    'staff.accept.error.confirmMismatch': 'პაროლები არ ემთხვევა.',
    'staff.accept.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Success — account usable.
    'staff.accept.success.title': 'პაროლი დაყენდა',
    'staff.accept.success.body': 'თქვენი ანგარიში გააქტიურდა. ახლა შეგიძლიათ შეხვიდეთ.',
    'staff.accept.success.login': 'შესვლა',
    // Invite expired / used (EDGE-3).
    'staff.accept.expired.title': 'მოწვევას ვადა გაუვიდა',
    'staff.accept.expired.body': 'ეს მოწვევის ბმული ვადაგასულია ან უკვე გამოყენებულია. სთხოვეთ ადმინისტრატორს ხელახლა გამოგზავნა.',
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

    // --- us_mother_login: login form (AC-1) ---
    'login.title': 'Log in',
    'login.email.label': 'Email',
    'login.password.label': 'Password',
    'login.password.show': 'Show',
    'login.password.hide': 'Hide',
    'login.submit': 'Log in',
    'login.submitting': 'Logging in…',
    'login.forgot': 'Forgot password?',
    'login.noAccount': 'New to Nanuna?',
    'login.signup': 'Create an account',
    'login.error.emailRequired': 'Email is required.',
    'login.error.emailInvalid': 'Enter a valid email address.',
    'login.error.passwordRequired': 'Password is required.',
    // Generic credentials error — never reveals whether the email exists (AC-3).
    'login.error.invalidCredentials': 'Invalid email or password.',
    'login.error.server': 'Something went wrong. Please try again.',
    // Account-locked notice (AC-4 / EDGE-3) — approximate, no live countdown.
    'login.locked.message': 'Too many attempts. Try again in about 15 minutes.',
    'login.locked.forgot': 'Forgot your password? Reset it.',
    // Verify-email-first notice (AC-2) + resend.
    'login.unverified.message': 'Please verify your email before logging in.',
    'login.unverified.resend': 'Resend verification email',
    'login.unverified.sending': 'Sending…',
    'login.unverified.sent': 'Verification link resent.',
    'login.unverified.resendError': "Couldn't resend. Please try again later.",

    // --- us_mother_login: forgot-password request (AC-5 / EDGE-1) ---
    'forgot.title': 'Reset your password',
    'forgot.subtitle': "Enter your email and we'll send a reset link.",
    'forgot.email.label': 'Email',
    'forgot.submit': 'Send reset link',
    'forgot.submitting': 'Sending…',
    'forgot.backToLogin': 'Back to log in',
    'forgot.error.emailRequired': 'Email is required.',
    'forgot.error.emailInvalid': 'Enter a valid email address.',
    'forgot.error.server': 'Something went wrong. Please try again.',
    // Neutral reset-link-sent confirmation (EDGE-1 — leaks no account existence).
    'forgot.sent.title': 'Check your email',
    'forgot.sent.body': "If an account exists for that email, we've sent a reset link.",
    'forgot.sent.retry': "Didn't get it? Try again",

    // --- us_mother_login: set-new-password (AC-6 / EDGE-2) ---
    'reset.title': 'Set a new password',
    'reset.password.label': 'New password',
    'reset.confirm.label': 'Confirm new password',
    'reset.password.hint': 'At least 8 characters.',
    'reset.submit': 'Set new password',
    'reset.submitting': 'Saving…',
    'reset.region': 'Password reset',
    'reset.error.passwordTooShort': 'Password must be at least 8 characters.',
    'reset.error.confirmMismatch': 'Passwords do not match.',
    'reset.error.server': 'Something went wrong. Please try again.',
    // Reset success (AC-6).
    'reset.success.title': 'Your password has been changed',
    'reset.success.login': 'Log in',
    // Reset failed — expired / used / invalid token (EDGE-2).
    'reset.failed.title': 'This link is no longer valid',
    'reset.failed.body': 'This reset link has expired or has already been used.',
    'reset.failed.requestNew': 'Request a new link',

    // --- us_staff_accounts: staff list (admin) ---
    'staff.list.title': 'Staff',
    'staff.list.subtitle': 'View staff accounts and their roles.',
    'staff.list.create': 'Create account',
    'staff.list.loading': 'Loading…',
    'staff.list.empty': 'No staff accounts yet. Create the first one.',
    'staff.list.error': "Couldn't load staff. Please try again.",
    'staff.list.retry': 'Try again',
    'staff.list.col.email': 'Email',
    'staff.list.col.role': 'Role',
    'staff.list.col.status': 'Status',
    'staff.list.col.actions': 'Actions',
    // Role labels.
    'staff.role.reception_admin': 'Reception admin',
    'staff.role.nanuna': 'Nanuna',
    'staff.role.admin': 'Admin',
    // Account status labels.
    'staff.status.invite_pending': 'Invite pending',
    'staff.status.active': 'Active',

    // --- us_staff_accounts: role-change control (AC-4) ---
    'staff.role.change.label': 'Change role',
    'staff.role.change.save': 'Save',
    'staff.role.change.saving': 'Saving…',
    'staff.role.change.success': 'Role updated.',
    'staff.role.change.lastAdmin': "The last admin's role can't be changed.",
    'staff.role.change.notFound': "This account couldn't be found.",
    'staff.role.change.error': "Couldn't change the role. Please try again.",

    // --- us_staff_accounts: create-staff form (AC-1 / EDGE-1) ---
    'staff.create.title': 'Create a staff account',
    'staff.create.subtitle': 'Enter an email and pick a role. An invite link will be emailed.',
    'staff.create.email.label': 'Email',
    'staff.create.role.label': 'Role',
    'staff.create.submit': 'Send invite',
    'staff.create.submitting': 'Sending…',
    'staff.create.cancel': 'Cancel',
    'staff.create.back': 'Staff',
    'staff.create.error.emailRequired': 'Email is required.',
    'staff.create.error.emailInvalid': 'Enter a valid email address.',
    'staff.create.error.roleRequired': 'Select a role.',
    'staff.create.error.emailInUse': 'This email is already in use.',
    'staff.create.error.server': 'Something went wrong. Please try again.',
    // Invite-sent confirmation.
    'staff.create.sent.title': 'Invite sent',
    'staff.create.sent.body': 'An invite link was emailed so they can set their password.',
    'staff.create.sent.backToList': 'Back to staff list',
    'staff.create.sent.another': 'Create another',

    // --- us_staff_accounts: set-password (invitee, AC-2 / EDGE-3) ---
    'staff.accept.title': 'Set your password',
    'staff.accept.subtitle': 'Create a password to start using your account.',
    'staff.accept.password.label': 'Password',
    'staff.accept.password.hint': 'At least 8 characters.',
    'staff.accept.confirm.label': 'Confirm password',
    'staff.accept.submit': 'Set password',
    'staff.accept.submitting': 'Saving…',
    'staff.accept.region': 'Set password',
    'staff.accept.error.passwordTooShort': 'Password must be at least 8 characters.',
    'staff.accept.error.confirmMismatch': 'Passwords do not match.',
    'staff.accept.error.server': 'Something went wrong. Please try again.',
    // Success — account usable.
    'staff.accept.success.title': 'Password set',
    'staff.accept.success.body': 'Your account is active. You can now log in.',
    'staff.accept.success.login': 'Log in',
    // Invite expired / used (EDGE-3).
    'staff.accept.expired.title': 'Invite expired',
    'staff.accept.expired.body':
      'This invite link has expired or has already been used. Ask an admin to re-send it.',
  },
} as const satisfies Record<Locale, Record<string, string>>;

/** Every message key (derived from the primary locale's catalog). */
export type MessageKey = keyof (typeof messages)['ka'];
