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

    // --- us_create_child_profile: children list ---
    'children.list.title': 'ჩემი ბავშვები',
    'children.list.subtitle': 'მართეთ თქვენი ბავშვების პროფილები.',
    'children.list.add': 'ბავშვის დამატება',
    'children.list.loading': 'იტვირთება...',
    'children.list.empty':
      'ჯერ ბავშვი არ დაგიმატებიათ. დაამატეთ პროფილი, რომ ნანუნამ უსაფრთხოდ მიხედოს.',
    'children.list.error': 'თქვენი ბავშვების ჩატვირთვა ვერ მოხერხდა.',
    'children.list.retry': 'ხელახლა ცდა',
    'children.list.region': 'ბავშვების სია',
    'children.list.age': '{n} წლის',
    'children.list.noPhoto': 'ფოტო არ არის',

    // --- us_create_child_profile: add child form (AC-1/AC-2/AC-4) ---
    'children.add.title': 'ბავშვის დამატება',
    'children.add.subtitle': 'შეავსეთ ბავშვის სახელი და დაბადების თარიღი.',
    'children.add.required.heading': 'სავალდებულო',
    'children.add.optional.heading': 'დამატებითი ინფორმაცია (არასავალდებულო)',
    'children.add.sensitivity.banner':
      'ალერგია, სამედიცინო ჩანაწერები და ფოტო მგრძნობიარე ჯანმრთელობის მონაცემებია — ხილვადია მხოლოდ თქვენთვის და უფლებამოსილი პერსონალისთვის.',
    'children.add.name.label': 'ბავშვის სახელი',
    'children.add.dob.label': 'დაბადების თარიღი',
    'children.add.allergies.label': 'ალერგიები',
    'children.add.medicalNotes.label': 'სამედიცინო ჩანაწერები',
    'children.add.specialNeeds.label': 'სპეციალური საჭიროებები',
    'children.add.preferences.label': 'პრეფერენციები',
    'children.add.charCount': '{n}/{max}',
    'children.add.save': 'შენახვა',
    'children.add.saving': 'ინახება...',
    'children.add.cancel': 'გაუქმება',
    'children.add.back': 'ჩემი ბავშვები',
    'children.add.errorSummary.heading': 'გთხოვთ, შეასწოროთ ქვემოთ მითითებული ველები',
    'children.add.error.nameRequired': 'სახელი სავალდებულოა',
    'children.add.error.dobRequired': 'მიუთითეთ მართებული დაბადების თარიღი (არა მომავალში)',
    'children.add.error.dobInvalid': 'მიუთითეთ მართებული დაბადების თარიღი (არა მომავალში)',
    'children.add.error.textTooLong': 'ტექსტი ძალიან გრძელია',
    'children.add.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',

    // --- us_create_child_profile: photo upload control (EDGE-3) ---
    'children.photo.add': 'ფოტოს დამატება',
    'children.photo.remove': 'წაშლა',
    'children.photo.hint': 'არასავალდებულო. ხილვადია მხოლოდ უფლებამოსილი პერსონალისთვის.',
    'children.photo.uploading': 'ფოტო იტვირთება...',
    'children.photo.preview': 'ფოტოს გადახედვა',
    'children.photo.failed':
      'ფოტო ვერ შეინახა. პროფილი მაინც დაემატა — ფოტოს ხელახლა ცდა შეგიძლიათ.',
    'children.photo.retry': 'ხელახლა ცდა',

    // --- us_create_child_profile: create success / profile view (AC-1) ---
    'children.created.toast': 'ბავშვი დაემატა',
    'children.view.region': 'ბავშვის პროფილი',
    'children.view.sensitive.heading': 'მგრძნობიარე ჯანმრთელობის მონაცემები',
    'children.view.sensitive.note': 'ხილვადია მხოლოდ თქვენთვის და უფლებამოსილი პერსონალისთვის.',
    'children.view.notProvided': 'არ არის მითითებული',
    'children.view.backToList': 'ჩემი ბავშვების სიაში დაბრუნება',
    'children.view.addAnother': 'კიდევ ერთის დამატება',

    // --- us_edit_child_profile: profile view / edit / archive ---
    'children.view.loading': 'პროფილი იტვირთება...',
    'children.view.error': 'პროფილის ჩატვირთვა ვერ მოხერხდა.',
    'children.view.retry': 'ხელახლა ცდა',
    'children.view.notFound.heading': 'პროფილი ვერ მოიძებნა',
    'children.view.notFound.body':
      'ეს პროფილი არ არის ხელმისაწვდომი. შესაძლოა ის დაარქივებულია ან არ არსებობს.',
    'children.view.edit': 'რედაქტირება',
    'children.view.archive': 'პროფილის დაარქივება',
    'children.view.archivedBadge': 'დაარქივებული',
    'children.view.archivedNote':
      'ეს პროფილი დაარქივებულია. ის დამალულია აქტიური ბავშვების სიიდან, მაგრამ ისტორია შენახულია.',
    'children.view.age': '{n} წლის',
    'children.edit.title': 'პროფილის რედაქტირება',
    'children.edit.subtitle': 'განაახლეთ ბავშვის ინფორმაცია.',
    'children.edit.save': 'ცვლილებების შენახვა',
    'children.edit.saving': 'ინახება...',
    'children.edit.cancel': 'გაუქმება',
    'children.edit.back': 'პროფილზე დაბრუნება',
    'children.edit.saved': 'ცვლილებები შენახულია',
    'children.edit.noChange': 'ცვლილებები არ შეგიტანიათ.',
    'children.archive.confirm.heading': 'დავაარქივოთ ეს პროფილი?',
    'children.archive.confirm.body':
      'ბავშვი დაიმალება აქტიური სიიდან, მაგრამ წარსული ჩანაწერები (მოვლა და გადახდები) შენახული დარჩება. წაშლა არ ხდება.',
    'children.archive.confirm.action': 'დიახ, დაარქივება',
    'children.archive.confirm.cancel': 'გაუქმება',
    'children.archive.archiving': 'არქივირება...',
    'children.archive.done': 'პროფილი დაარქივებულია',
    'children.archive.alreadyArchived': 'ეს პროფილი უკვე დაარქივებულია.',
    'children.archive.blocked.heading': 'ამ ბავშვის დაარქივება ვერ ხერხდება',
    'children.archive.blocked.body':
      'ბავშვი ამჟამად მოვლაშია. დაარქივებამდე ის ჯერ უნდა გაიყვანოთ.',
    'children.archive.blocked.dismiss': 'გასაგებია',
    'children.archive.error': 'ვერ მოხერხდა. სცადეთ ხელახლა.',

    // --- us_reception_manage_child: desk (operator-on-behalf) ---
    'reception.title': 'ბავშვის პროფილის მართვა (მიმღება)',
    'reception.subtitle':
      'აირჩიეთ დედა, შემდეგ შექმენით ან დაარედაქტირეთ მისი ბავშვის პროფილი მისი სახელით.',
    // Attribution indicator — change recorded as the operator on the mother's behalf.
    'reception.attribution': 'ცვლილება ფიქსირდება თქვენ (ოპერატორი) მიერ, დედის სახელით.',
    'reception.attribution.region': 'ატრიბუცია',
    // Step 1 — find/select + confirm the target mother.
    'reception.mother.heading': 'აირჩიეთ დედა',
    'reception.mother.help':
      'შეიყვანეთ დედის ანგარიშის იდენტიფიკატორი (ID) და დაადასტურეთ, სანამ მის ბავშვს მართავთ.',
    'reception.mother.label': 'დედის ID',
    'reception.mother.confirm': 'დადასტურება',
    'reception.mother.change': 'დედის შეცვლა',
    'reception.mother.selected': 'არჩეული დედა',
    'reception.mother.error.required': 'დედის ID სავალდებულოა.',
    'reception.mother.error.invalid': 'შეიყვანეთ სწორი დედის ID.',
    'reception.mother.error.notFound':
      'ამ ID-ით დედის ანგარიში ვერ მოიძებნა. ჯერ შექმენით ანგარიში.',
    // Manage panel — actions on the confirmed mother's behalf.
    'reception.manage.heading': 'ბავშვის მართვა',
    'reception.manage.add': 'ბავშვის დამატება',
    'reception.manage.edit': 'არსებული ბავშვის რედაქტირება',
    'reception.manage.editHelp': 'შეიყვანეთ ბავშვის ID მისი პროფილის ჩასატვირთად.',
    'reception.manage.childId.label': 'ბავშვის ID',
    'reception.manage.load': 'ჩატვირთვა',
    'reception.manage.notFound': 'ბავშვი ვერ მოიძებნა.',
    // Create success on behalf.
    'reception.created.toast': 'ბავშვი დაემატა დედის სახელით',
    // Edit on behalf.
    'reception.edit.heading': 'პროფილის რედაქტირება (დედის სახელით)',
    'reception.edit.save': 'ცვლილებების შენახვა',
    'reception.edit.saving': 'ინახება...',
    'reception.edit.saved': 'ცვლილებები შენახულია',
    'reception.edit.noChange': 'ცვლილებები არ შეგიტანიათ.',
    'reception.edit.archive': 'პროფილის დაარქივება',
    // Archive on behalf (AC-5).
    'reception.archive.confirm.heading': 'დავაარქივოთ ეს პროფილი?',
    'reception.archive.confirm.body':
      'ბავშვი დაიმალება აქტიური სიიდან, მაგრამ წარსული ჩანაწერები შენახული დარჩება. წაშლა არ ხდება.',
    'reception.archive.confirm.action': 'დიახ, დაარქივება',
    'reception.archive.confirm.cancel': 'გაუქმება',
    'reception.archive.archiving': 'არქივირება...',
    'reception.archive.done': 'პროფილი დაარქივებულია',
    'reception.archive.alreadyArchived': 'ეს პროფილი უკვე დაარქივებულია.',
    'reception.archive.blocked.heading': 'ამ ბავშვის დაარქივება ვერ ხერხდება',
    'reception.archive.blocked.body':
      'ბავშვი ამჟამად მოვლაშია. დაარქივებამდე ის ჯერ უნდა გაიყვანოთ.',
    'reception.archive.blocked.dismiss': 'გასაგებია',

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

    // --- us_service_catalog: catalog list ---
    'catalog.list.title': 'სერვისების კატალოგი',
    'catalog.list.subtitle': 'მართეთ დასაჯავშნი მკურნალობები — კატეგორია, ხანგრძლივობის მინიშნება და ფასი.',
    'catalog.list.create': 'სერვისის დამატება',
    'catalog.list.loading': 'იტვირთება სერვისები…',
    'catalog.list.error': 'სერვისების ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'catalog.list.retry': 'სცადეთ ხელახლა',
    'catalog.list.empty': 'სერვისები ჯერ არ არის. დაამატეთ პირველი.',
    'catalog.list.emptyInactive': 'არააქტიური სერვისები არ არის.',
    // Filter (active / inactive / all).
    'catalog.filter.label': 'სტატუსის ფილტრი',
    'catalog.filter.active': 'აქტიური',
    'catalog.filter.inactive': 'არააქტიური',
    'catalog.filter.all': 'ყველა',
    // Table columns.
    'catalog.col.name': 'დასახელება',
    'catalog.col.category': 'კატეგორია',
    'catalog.col.duration': 'ხანგრძლივობა (მინიშნება)',
    'catalog.col.price': 'ფასი (დღგ-ის ჩათვლით)',
    'catalog.col.status': 'სტატუსი',
    'catalog.col.actions': 'მოქმედებები',
    'catalog.duration.minutes': 'წთ',
    'catalog.status.active': 'აქტიური',
    'catalog.status.inactive': 'არააქტიური',
    // Row actions.
    'catalog.row.edit': 'რედაქტირება',
    'catalog.row.deactivate': 'დეაქტივაცია',
    'catalog.row.reactivate': 'რეაქტივაცია',
    'catalog.row.actionError': 'მოქმედება ვერ შესრულდა. სცადეთ ხელახლა.',
    'catalog.row.notFound': 'ეს სერვისი ვეღარ მოიძებნა.',
    // Category labels (enum).
    'catalog.category.hair': 'თმა',
    'catalog.category.nail': 'ფრჩხილი',
    'catalog.category.facial': 'სახის მოვლა',
    'catalog.category.wellness': 'ველნესი',
    // Deactivate confirmation (soft, not a hard delete — D-1).
    'catalog.deactivate.confirm.heading': 'დავაარქივოთ ეს სერვისი?',
    'catalog.deactivate.confirm.body':
      'სერვისი გაქრება დასაჯავშნ სიიდან, მაგრამ წარსული ჯავშნები შენარჩუნდება. არაფერი იშლება.',
    'catalog.deactivate.confirm.action': 'დიახ, დეაქტივაცია',
    'catalog.deactivate.confirm.cancel': 'გაუქმება',
    'catalog.deactivate.confirm.working': 'მიმდინარეობს…',
    // --- us_service_catalog: create / edit form ---
    'catalog.create.title': 'სერვისის დამატება',
    'catalog.create.subtitle': 'შეიყვანეთ დასახელება, კატეგორია, ხანგრძლივობის მინიშნება და დღგ-ის ჩათვლით ფასი.',
    'catalog.create.submit': 'სერვისის შექმნა',
    'catalog.create.submitting': 'მიმდინარეობს…',
    'catalog.edit.title': 'სერვისის რედაქტირება',
    'catalog.edit.subtitle': 'განაახლეთ სერვისის ველები. არსებული ჯავშნები ხელახლა არ ფასდება.',
    'catalog.edit.submit': 'ცვლილებების შენახვა',
    'catalog.edit.submitting': 'ინახება…',
    'catalog.edit.loading': 'იტვირთება სერვისი…',
    'catalog.edit.notFound': 'ეს სერვისი ვეღარ მოიძებნა.',
    'catalog.edit.noRepricing':
      'შენიშვნა: ფასის ან ხანგრძლივობის შეცვლა არ ცვლის უკვე გაკეთებულ ჯავშნებს.',
    'catalog.form.back': 'უკან კატალოგზე',
    'catalog.form.cancel': 'გაუქმება',
    'catalog.form.name.label': 'დასახელება',
    'catalog.form.category.label': 'კატეგორია',
    'catalog.form.category.placeholder': '—',
    'catalog.form.duration.label': 'ნაგულისხმევი ხანგრძლივობა (წუთი, მინიშნება)',
    'catalog.form.duration.hint': 'მინიშნება მხოლოდ — დაჯავშნისას ნამდვილი ხანგრძლივობა შეიძლება განსხვავდებოდეს.',
    'catalog.form.price.label': 'ფასი (₾, დღგ-ის ჩათვლით)',
    'catalog.form.price.hint': 'საბოლოო დასარიცხი თანხა, დღგ-ის ჩათვლით.',
    'catalog.form.error.nameRequired': 'დასახელება სავალდებულოა.',
    'catalog.form.error.categoryRequired': 'აირჩიეთ კატეგორია.',
    'catalog.form.error.durationInvalid': 'შეიყვანეთ დადებითი მთელი რიცხვი (წუთები).',
    'catalog.form.error.priceInvalid': 'შეიყვანეთ ნულზე მეტი ფასი (მაქს. 2 ათწილადი).',
    'catalog.form.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    'catalog.create.success.title': 'სერვისი შეიქმნა',
    'catalog.create.success.body': 'ახალი სერვისი დაემატა აქტიურ კატალოგს.',
    'catalog.create.success.backToList': 'კატალოგზე დაბრუნება',
    'catalog.create.success.another': 'სხვის დამატება',
    'catalog.edit.success.title': 'სერვისი განახლდა',
    'catalog.edit.success.backToList': 'კატალოგზე დაბრუნება',

    // --- us_open_visit: Today / Arrivals (open-visit action) ---
    'today.title': 'დღევანდელი მისვლები',
    'today.subtitle': 'იპოვეთ მისული დედა და გახსენით მისი ვიზიტი.',
    'today.mother.heading': 'აირჩიეთ დედა',
    'today.mother.help':
      'შეიყვანეთ დედის იდენტიფიკატორი (ID) ვიზიტის გასახსნელად. ჯავშანი სავალდებულო არ არის.',
    'today.mother.label': 'დედის ID',
    'today.mother.error.required': 'დედის ID სავალდებულოა.',
    'today.mother.error.invalid': 'შეიყვანეთ სწორი დედის ID.',
    'today.empty': 'დღეს ჯერ არავინ მისულა. დედა ID-ით მაინც შეგიძლიათ მოძებნოთ.',
    'today.open.action': 'ვიზიტის გახსნა',
    'today.open.opening': 'იხსნება…',
    'today.open.error.unknownMother': 'უცნობი დედა — ეს პირი რეგისტრირებული დედა არ არის.',
    'today.open.error.server': 'ვიზიტის გახსნა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'today.open.announce': 'ვიზიტი გაიხსნა.',

    // --- us_open_visit: Visit Tab (canonical) — opened-state delta ---
    'visit.tab.title': 'ვიზიტის ანგარიში',
    'visit.tab.loading': 'ანგარიში იტვირთება…',
    'visit.tab.error': 'ანგარიშის ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'visit.tab.retry': 'სცადეთ ხელახლა',
    'visit.tab.status.open': 'ღია',
    'visit.tab.status.payment_pending': 'გადახდის მოლოდინში',
    'visit.tab.status.settled': 'დახურული',
    'visit.tab.mother': 'დედა',
    'visit.tab.openedAt': 'გაიხსნა',
    'visit.tab.openedBy': 'გახსნა',
    'visit.tab.total.label': 'ჯამი (დღგ-ის ჩათვლით)',
    'visit.tab.reused.banner': 'ამ დედას უკვე აქვს ღია ვიზიტი — ნაჩვენებია არსებული ანგარიში.',
    'visit.tab.reused.dismiss': 'დახურვა',
    'visit.tab.col.item': 'ერთეული',
    'visit.tab.col.type': 'ტიპი',
    'visit.tab.col.amount': 'თანხა',
    'visit.tab.col.actions': 'მოქმედებები',
    'visit.tab.empty': 'ჯერ არცერთი დარიცხვა. სერვისები, ბავშვის მოვლა, კაფე და მაღაზია აქ გამოჩნდება.',

    // --- us_open_visit: mother's own tab (/app/tab) ---
    'mytab.title': 'ჩემი ანგარიში',
    'mytab.loading': 'ანგარიში იტვირთება…',
    'mytab.error': 'ანგარიშის ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'mytab.retry': 'სცადეთ ხელახლა',
    'mytab.empty': 'ამჟამად ღია ვიზიტი არ გაქვთ.',

    // --- us_providers_rooms: bookable resources console (providers & rooms) ---
    'resources.page.title': 'სპეციალისტები და ოთახები',
    'resources.page.subtitle':
      'მართეთ დასაჯავშნი რესურსები, რომლებზეც შემოწმდება ორმაგი ჯავშნის აკრძალვა.',
    'resources.tab.providers': 'სპეციალისტები',
    'resources.tab.rooms': 'ოთახები',
    'resources.tablist.label': 'რესურსის ტიპი',

    'resources.filter.label': 'სტატუსის ფილტრი',
    'resources.filter.active': 'აქტიური',
    'resources.filter.inactive': 'არააქტიური',
    'resources.filter.all': 'ყველა',
    'resources.filter.clear': 'ფილტრის გასუფთავება',

    'resources.status.active': 'აქტიური',
    'resources.status.inactive': 'არააქტიური',
    'resources.col.name': 'სახელი',
    'resources.col.category': 'კატეგორია',
    'resources.col.status': 'სტატუსი',
    'resources.col.actions': 'მოქმედებები',
    'resources.row.edit': 'რედაქტირება',
    'resources.row.deactivate': 'დეაქტივაცია',
    'resources.row.reactivate': 'რეაქტივაცია',
    'resources.row.actionError': 'მოქმედება ვერ შესრულდა. სცადეთ ხელახლა.',
    'resources.row.notFound': 'ეს ჩანაწერი ვეღარ მოიძებნა.',
    'resources.row.reactivated': 'ხელახლა გააქტიურდა',

    'resources.category.hair': 'თმა',
    'resources.category.nail': 'ფრჩხილი',
    'resources.category.facial': 'სახის მოვლა',
    'resources.category.wellness': 'ველნესი',

    // Providers list
    'resources.providers.create': 'ახალი სპეციალისტი',
    'resources.providers.loading': 'იტვირთება სპეციალისტები…',
    'resources.providers.error': 'ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'resources.providers.retry': 'სცადეთ ხელახლა',
    'resources.providers.empty': 'სპეციალისტები ჯერ არ არის.',
    'resources.providers.emptyActive': 'აქტიური სპეციალისტი არ მოიძებნა.',
    'resources.providers.emptyInactive': 'არააქტიური სპეციალისტი არ მოიძებნა.',

    // Rooms list
    'resources.rooms.create': 'ახალი ოთახი',
    'resources.rooms.loading': 'იტვირთება ოთახები…',
    'resources.rooms.error': 'ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'resources.rooms.retry': 'სცადეთ ხელახლა',
    'resources.rooms.empty': 'ოთახები ჯერ არ არის.',
    'resources.rooms.emptyActive': 'აქტიური ოთახი არ მოიძებნა.',
    'resources.rooms.emptyInactive': 'არააქტიური ოთახი არ მოიძებნა.',

    // Provider create / edit
    'resources.provider.create.title': 'ახალი სპეციალისტი',
    'resources.provider.create.submit': 'შექმნა',
    'resources.provider.create.submitting': 'მიმდინარეობს…',
    'resources.provider.create.success.title': 'სპეციალისტი შეიქმნა',
    'resources.provider.create.success.body': 'ახალი სპეციალისტი დაემატა.',
    'resources.provider.create.success.backToList': 'სიაში დაბრუნება',
    'resources.provider.create.success.another': 'სხვის დამატება',
    'resources.provider.edit.title': 'სპეციალისტის რედაქტირება',
    'resources.provider.edit.submit': 'ცვლილებების შენახვა',
    'resources.provider.edit.submitting': 'ინახება…',
    'resources.provider.edit.loading': 'იტვირთება სპეციალისტი…',
    'resources.provider.edit.notFound': 'ეს სპეციალისტი ვეღარ მოიძებნა.',
    'resources.provider.edit.success.title': 'სპეციალისტი განახლდა',
    'resources.provider.edit.success.backToList': 'სიაში დაბრუნება',

    // Room create / edit
    'resources.room.create.title': 'ახალი ოთახი',
    'resources.room.create.submit': 'შექმნა',
    'resources.room.create.submitting': 'მიმდინარეობს…',
    'resources.room.create.success.title': 'ოთახი შეიქმნა',
    'resources.room.create.success.body': 'ახალი ოთახი დაემატა.',
    'resources.room.create.success.backToList': 'სიაში დაბრუნება',
    'resources.room.create.success.another': 'სხვის დამატება',
    'resources.room.edit.title': 'ოთახის რედაქტირება',
    'resources.room.edit.submit': 'ცვლილებების შენახვა',
    'resources.room.edit.submitting': 'ინახება…',
    'resources.room.edit.loading': 'იტვირთება ოთახი…',
    'resources.room.edit.notFound': 'ეს ოთახი ვეღარ მოიძებნა.',
    'resources.room.edit.success.title': 'ოთახი განახლდა',
    'resources.room.edit.success.backToList': 'სიაში დაბრუნება',

    // Shared form labels / errors
    'resources.form.back': 'უკან სიაზე',
    'resources.form.cancel': 'გაუქმება',
    'resources.form.name.label': 'სახელი',
    'resources.form.roomName.label': 'ოთახის დასახელება',
    'resources.form.category.label': 'კატეგორია',
    'resources.form.category.placeholder': '—',
    'resources.form.error.nameRequired': 'სახელი სავალდებულოა.',
    'resources.form.error.roomNameRequired': 'ოთახის დასახელება სავალდებულოა.',
    'resources.form.error.categoryRequired': 'აირჩიეთ სწორი კატეგორია.',
    'resources.form.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    'resources.form.dupHint': 'მსგავსი სახელი უკვე არსებობს — ეს დაშვებულია.',

    // Deactivate confirmation (D-1 soft; EDGE-1 future bookings kept)
    'resources.deactivate.provider.heading': 'გავხადოთ ეს სპეციალისტი არააქტიური?',
    'resources.deactivate.room.heading': 'გავხადოთ ეს ოთახი არააქტიური?',
    'resources.deactivate.body':
      'ის აღარ შემოთავაზდება ახალ ჯავშნებზე და გამოირიცხება ხელმისაწვდომობიდან, თუმცა არსებული ჯავშნები შენარჩუნდება. შესაძლებელია ხელახლა გააქტიურება. ის არ იშლება.',
    'resources.deactivate.bookingsWarning':
      'მომავალი ჯავშნები დარჩება — საჭიროების შემთხვევაში ხელით გადაანაცვლეთ. დეაქტივაცია მათ ავტომატურად არ აუქმებს.',
    'resources.deactivate.action': 'დადასტურება',
    'resources.deactivate.working': 'მიმდინარეობს…',
    'resources.deactivate.cancel': 'გაუქმება',

    // ── Café & retail catalog (us_cafe_retail_catalog) ──
    'cafeCatalog.list.title': 'კაფე და საცალო ნივთები',
    'cafeCatalog.list.subtitle':
      'მართეთ ფასების სია, რომლიდანაც რეცეპცია ამატებს კაფე/საცალო ხარჯებს ტაბზე.',
    'cafeCatalog.list.create': 'ახალი ნივთი',
    'cafeCatalog.list.loading': 'იტვირთება ნივთები…',
    'cafeCatalog.list.error': 'ნივთების ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'cafeCatalog.list.retry': 'სცადეთ ხელახლა',
    'cafeCatalog.list.empty': 'კაფე ან საცალო ნივთები ჯერ არ არის. დაამატეთ ერთი, რომ დაიწყოთ ხარჯების დამატება.',
    'cafeCatalog.list.emptyInactive': 'არააქტიური ნივთები არ არის.',

    'cafeCatalog.filter.label': 'სტატუსის ფილტრი',
    'cafeCatalog.filter.active': 'აქტიური',
    'cafeCatalog.filter.inactive': 'არააქტიური',
    'cafeCatalog.filter.all': 'ყველა',

    'cafeCatalog.col.name': 'დასახელება',
    'cafeCatalog.col.kind': 'ტიპი',
    'cafeCatalog.col.price': 'ფასი (₾, დღგ-ის ჩათვლით)',
    'cafeCatalog.col.status': 'სტატუსი',
    'cafeCatalog.col.actions': 'მოქმედებები',

    'cafeCatalog.kind.cafe': 'კაფე',
    'cafeCatalog.kind.retail': 'საცალო',
    'cafeCatalog.status.active': 'აქტიური',
    'cafeCatalog.status.inactive': 'არააქტიური',

    'cafeCatalog.row.edit': 'რედაქტირება',
    'cafeCatalog.row.deactivate': 'გათიშვა',
    'cafeCatalog.row.reactivate': 'გააქტიურება',
    'cafeCatalog.row.actionError': 'მოქმედება ვერ შესრულდა. სცადეთ ხელახლა.',
    'cafeCatalog.row.notFound': 'ეს ნივთი ვეღარ მოიძებნა.',

    'cafeCatalog.deactivate.confirm.heading': 'გავთიშოთ ეს ნივთი?',
    'cafeCatalog.deactivate.confirm.body':
      'ის აღარ გამოჩნდება ხარჯების დამატებისას. წარსული ხარჯები, რომლებმაც ის გამოიყენეს, შენარჩუნდება — ის არ იშლება.',
    'cafeCatalog.deactivate.confirm.action': 'გათიშვა',
    'cafeCatalog.deactivate.confirm.cancel': 'გაუქმება',
    'cafeCatalog.deactivate.confirm.working': 'მიმდინარეობს…',

    'cafeCatalog.create.title': 'ახალი კაფე / საცალო ნივთი',
    'cafeCatalog.create.subtitle': 'შეიყვანეთ ტიპი, დასახელება და დღგ-ის ჩათვლით ფასი.',
    'cafeCatalog.create.submit': 'ნივთის შენახვა',
    'cafeCatalog.create.submitting': 'მიმდინარეობს…',
    'cafeCatalog.create.success.title': 'ნივთი შეიქმნა',
    'cafeCatalog.create.success.body': 'ახალი ნივთი დაემატა აქტიურ სიას.',
    'cafeCatalog.create.success.backToList': 'სიაზე დაბრუნება',
    'cafeCatalog.create.success.another': 'სხვის დამატება',

    'cafeCatalog.edit.title': 'ნივთის რედაქტირება',
    'cafeCatalog.edit.subtitle': 'განაახლეთ ნივთის დასახელება ან ფასი.',
    'cafeCatalog.edit.submit': 'ცვლილებების შენახვა',
    'cafeCatalog.edit.submitting': 'ინახება…',
    'cafeCatalog.edit.loading': 'იტვირთება ნივთი…',
    'cafeCatalog.edit.notFound': 'ეს ნივთი ვეღარ მოიძებნა.',
    'cafeCatalog.edit.noRepricing':
      'ახალი ფასი მოქმედებს მხოლოდ მომავალ ხარჯებზე — უკვე დამატებული ხარჯები ინარჩუნებს თავდაპირველ თანხას.',
    'cafeCatalog.edit.success.title': 'ნივთი განახლდა',
    'cafeCatalog.edit.success.backToList': 'სიაზე დაბრუნება',

    'cafeCatalog.form.back': 'უკან სიაზე',
    'cafeCatalog.form.cancel': 'გაუქმება',
    'cafeCatalog.form.kind.label': 'ტიპი',
    'cafeCatalog.form.kind.placeholder': '—',
    'cafeCatalog.form.name.label': 'დასახელება',
    'cafeCatalog.form.price.label': 'ფასი (₾, დღგ-ის ჩათვლით)',
    'cafeCatalog.form.price.hint': 'საბოლოო დასარიცხი თანხა, დღგ-ის ჩათვლით.',
    'cafeCatalog.form.error.kindRequired': 'აირჩიეთ კაფე ან საცალო.',
    'cafeCatalog.form.error.nameRequired': 'დასახელება სავალდებულოა.',
    'cafeCatalog.form.error.priceInvalid': 'შეიყვანეთ ნულზე მეტი ფასი (მაქს. 2 ათწილადი).',
    'cafeCatalog.form.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',

    // --- us_child_checkin_assign: child check-in & Nanuna assignment ---
    'checkin.title': 'ბავშვების მიღება',
    'checkin.subtitle': 'შეიყვანეთ მიმდინარე ბავშვების ID და მიიღეთ ისინი მოვლაში. აღმზრდელი ენიჭება ავტომატურად.',
    // Selection list of child IDs the operator enters (no mother/child search on this surface).
    'checkin.select.heading': 'მისაღები ბავშვები',
    'checkin.select.help': 'დაამატეთ თითო ბავშვის ID. მოვლას იწყებს დედის გახსნილ ვიზიტზე.',
    'checkin.child.label': 'ბავშვის ID',
    'checkin.child.add': 'ბავშვის დამატება',
    'checkin.child.remove': 'წაშლა',
    'checkin.autoAssign.note': 'აღმზრდელი ენიჭება ავტომატურად.',
    'checkin.submit': 'მიღება',
    'checkin.submitting': 'მიმდინარეობს...',
    'checkin.error.noneSelected': 'აირჩიეთ მინიმუმ ერთი ბავშვი.',
    'checkin.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // No open visit (EDGE-3) — full-screen notice, cannot proceed.
    'checkin.noOpenVisit.heading': 'ჯერ გახსენით ვიზიტი',
    'checkin.noOpenVisit.body': 'ამ დედას არ აქვს გახსნილი ვიზიტი. ბავშვის მისაღებად ჯერ გახსენით ვიზიტი.',
    'checkin.noOpenVisit.back': 'დღეს / მისვლები',
    // Auto-assignment result list (AC-2 / AC-5).
    'checkin.result.heading': 'მიღების შედეგი',
    'checkin.result.mixedHeading': 'ზოგიერთი ბავშვის მიღება ვერ მოხერხდა',
    'checkin.result.blocked': 'დაბლოკილია',
    'checkin.result.assigned': 'მიღებულია',
    'checkin.result.assignedTo': 'აღმზრდელი',
    'checkin.result.at': 'დრო',
    'checkin.result.done': 'დასრულება',
    'checkin.result.viewVisit': 'ვიზიტის დათვალიერება',
    // Per-child blocked outcomes.
    'checkin.blocked.ratioCap': 'აღმზრდელი არ არის ხელმისაწვდომი — ყველა აღმზრდელს ჰყავს მაქსიმუმ 2 ბავშვი.',
    'checkin.blocked.alreadyInCare': 'ეს ბავშვი უკვე მოვლაშია.',
    'checkin.blocked.childArchived': 'ეს ბავშვი დაარქივებულია და მისი მიღება შეუძლებელია.',
    'checkin.blocked.notFound': 'ბავშვი ვერ მოიძებნა.',
    // Ratio-cap / no-caregiver whole-screen block (AC-3 / EDGE-4).
    'checkin.capBlock.heading': 'აღმზრდელი არ არის ხელმისაწვდომი',
    'checkin.capBlock.body': 'ყველა აღმზრდელს ჰყავს მაქსიმუმ 2 ბავშვი. გაათავისუფლეთ ბავშვი ან სცადეთ მოგვიანებით.',
    'checkin.capBlock.reassurance': 'ბავშვი არ მიღებულა.',
    'checkin.capBlock.retry': 'ხელახლა ცდა',
    'checkin.capBlock.back': 'ვიზიტზე დაბრუნება',
    // In-care confirmation (AC-1 terminal success).
    'checkin.confirm.heading': 'მიღებულია',
    'checkin.confirm.since': 'მოვლაშია',

    // --- us_child_release: release to the registered mother (mother PIN/QR confirm) ---
    'release.title': 'ბავშვის გათავისუფლება',
    'release.subtitle':
      'შეიყვანეთ ბავშვის ID, შემდეგ დაადასტურეთ დედის კოდით მისაცემად.',
    // Child context (read-only — confirm the right child before any token)
    'release.child.heading': 'ბავშვი',
    'release.child.label': 'ბავშვის ID',
    'release.child.help': 'შეიყვანეთ იმ ბავშვის ID, რომელსაც იბარებენ.',
    'release.error.childRequired': 'შეიყვანეთ ბავშვის ID.',
    // Mother-confirmation capture (the heart of the screen; D-1, DL-2)
    'release.confirm.heading': 'დაადასტურეთ დედასთან',
    'release.confirm.help': 'სთხოვეთ დედას გახსნას აპლიკაცია და აჩვენოს კოდი.',
    'release.tab.qr': 'QR სკანირება',
    'release.tab.pin': 'PIN შეყვანა',
    'release.qr.label': 'QR კოდი',
    'release.qr.help': 'ასკანერეთ ან ჩასვით დედის აპლიკაციის კოდი.',
    'release.pin.label': 'PIN კოდი',
    'release.pin.help': 'შეიყვანეთ დედის აპლიკაციის PIN.',
    'release.submit': 'გათავისუფლება',
    'release.submitting': 'მიმდინარეობს...',
    'release.reassurance':
      'ბავშვი თავისუფლდება მხოლოდ რეგისტრირებული დედის დადასტურებით.',
    'release.error.tokenRequired': 'შეიყვანეთ დედის კოდი.',
    'release.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Confirmation-mismatch block (AC-3 / EDGE-1 / EDGE-4 — NEUTRAL, non-disclosing)
    'release.refused.heading': 'ვერ ვათავისუფლებთ ამ ბავშვს',
    'release.refused.body':
      'ეს დადასტურება არ ვარგა ამ ბავშვისთვის. სთხოვეთ რეგისტრირებულ დედას აჩვენოს მიმდინარე კოდი.',
    'release.refused.retry': 'თავიდან ცდა',
    // Release confirmation (AC-1/AC-4 terminal success)
    'release.done.heading': 'გათავისუფლდა',
    'release.done.at': 'გაცემის დრო',
    'release.done.metering': 'მოვლის საფასური დაემატა ვიზიტს.',
    'release.done.another': 'სხვა ბავშვის გათავისუფლება',
    'release.done.back': 'დღეს / მისვლები',
    // Already-released / concurrent-loser (EDGE-2 / EDGE-3 — neutral, not an error)
    'release.already.heading': 'უკვე გათავისუფლებულია',
    'release.already.body': 'ეს ბავშვი უკვე გათავისუფლდა. ხელახალი მოქმედება საჭირო არ არის.',

    // --- us_post_charges: line-items table types + post café/retail picker ---
    'visit.tab.type.service': 'სერვისი',
    'visit.tab.type.childcare': 'ბავშვის მოვლა',
    'visit.tab.type.cafe': 'კაფე',
    'visit.tab.type.retail': 'საცალო',
    'visit.tab.lineItems.loading': 'დარიცხვები იტვირთება…',
    'visit.tab.lineItems.error': 'დარიცხვების ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'visit.tab.lineItems.retry': 'სცადეთ ხელახლა',
    'postCharge.action': 'კაფე / საცალო დარიცხვის დამატება',
    'postCharge.panel.title': 'კაფე / საცალო დარიცხვის დამატება',
    'postCharge.search.label': 'ნივთის ძებნა',
    'postCharge.search.placeholder': 'მოძებნე ნივთი',
    'postCharge.qty.label': 'რაოდენობა',
    'postCharge.lineAmount.label': 'დარიცხვის თანხა',
    'postCharge.submit': 'დარიცხვა',
    'postCharge.submitting': 'მიმდინარეობს…',
    'postCharge.cancel': 'გაუქმება',
    'postCharge.loading': 'ნივთები იტვირთება…',
    'postCharge.loadError': 'ნივთების ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'postCharge.noMatch': 'აქტიური ნივთი ვერ მოიძებნა.',
    'postCharge.empty': 'აქტიური კაფე ან საცალო ნივთი არ არის. დაამატეთ კატალოგში.',
    'postCharge.empty.link': 'კატალოგში გადასვლა',
    'postCharge.error.visitNotOpen':
      'ვიზიტი დახურულია — დარიცხვა ვეღარ დაემატება. დახურვის შემდგომი კორექცია არის დაბრუნება.',
    'postCharge.error.itemUnavailable': 'ეს ნივთი აღარ არის ხელმისაწვდომი.',
    'postCharge.error.server': 'დარიცხვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    'postCharge.posted.announce': 'დარიცხვა დაემატა.',

    // --- us_close_visit: close & finalize the tab, desk mark-paid, settlement outcome ---
    'visit.tab.status.closed': 'დახურული',
    // Close action + confirmation
    'closeVisit.action': 'ვიზიტის დახურვა',
    'closeVisit.inCare.chip': 'ბავშვები ჯერ მოვლაშია',
    'closeVisit.confirm.title': 'დავხუროთ ვიზიტი და გადავიხადოთ?',
    'closeVisit.confirm.total': 'გადასახდელი ჯამი (დღგ-ის ჩათვლით)',
    'closeVisit.confirm.body':
      'ეს საბოლოოდ დაასრულებს ანგარიშს და დედის საფულიდან თანხას ერთხელ ჩამოჭრის. ამის გაუქმება შეუძლებელია — დახურვის შემდგომი კორექცია არის დაბრუნება.',
    'closeVisit.confirm.submit': 'დახურვა და გადახდა',
    'closeVisit.confirm.submitting': 'მიმდინარეობს…',
    'closeVisit.confirm.cancel': 'გაუქმება',
    'closeVisit.error.server': 'ვიზიტის დახურვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Children-still-in-care blocker (§10 safety gate)
    'closeVisit.blocker.title': 'ვერ დაიხურება — ბავშვები ჯერ მოვლაშია',
    'closeVisit.blocker.body': 'ვიზიტის დახურვამდე გაუშვით ყველა ბავშვი:',
    'closeVisit.blocker.nanuna': 'ნანუნა',
    'closeVisit.blocker.goToRelease': 'გასაშვებად გადასვლა',
    'closeVisit.blocker.back': 'ანგარიშზე დაბრუნება',
    // Mark-paid (desk settlement)
    'markPaid.action': 'გადახდილად მონიშვნა',
    'markPaid.submitting': 'მიმდინარეობს…',
    'markPaid.error.visitNotClosed': 'ვიზიტი ჯერ არ არის დახურული — ჯერ დახურეთ.',
    'markPaid.error.server': 'გადახდის მონიშვნა ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Settlement outcome
    'settlement.finalizing': 'მიმდინარეობს დასრულება…',
    'settlement.settled.banner': 'ვიზიტი გადახდილია.',
    'settlement.closed.banner': 'ვიზიტი დახურულია — გადასახდელია',

    // --- us_void_line_item: void a line item pre-settlement (reason dialog, voided row) ---
    // Per-row action + voided-row display on the canonical Visit Tab
    'void.row.action': 'გაუქმება',
    'void.row.action.aria': 'გააუქმე დარიცხვა: {item}',
    'void.badge': 'გაუქმებული',
    'void.reason.prefix': 'მიზეზი:',
    // Void confirmation dialog
    'void.dialog.title': 'გავაუქმოთ ეს დარიცხვა?',
    'void.dialog.item.label': 'დარიცხვა',
    'void.dialog.reason.label': 'მიზეზი (სავალდებულო)',
    'void.dialog.reason.hint': 'შეიყვანეთ მიზეზი დარიცხვის გასაუქმებლად',
    'void.dialog.helper':
      'დარიცხვა რჩება ანგარიშზე „გაუქმებულის“ ნიშნით და გამოაკლდება ჯამს.',
    'void.dialog.reason.required': 'დარიცხვის გასაუქმებლად საჭიროა მიზეზი.',
    'void.dialog.confirm': 'დარიცხვის გაუქმება',
    'void.dialog.submitting': 'მიმდინარეობს…',
    'void.dialog.cancel': 'გაუქმება',
    // Errors surfaced in the dialog
    'void.error.visitSettled': 'ვიზიტი დახურულია — კორექცია ახლა დაბრუნებაა.',
    'void.error.server': 'გაუქმება ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Settled-tab hint (no void offered; refund path instead)
    'void.settled.hint': 'ვიზიტი დახურულია — კორექცია ახლა დაბრუნებაა.',
    // aria-live announcement on a successful void
    'void.announce': 'დარიცხვა გაუქმდა — ჯამი ახლა',

    // ── Landing / home page (design port). Copy verbatim from the claude.ai
    //    design (app-i18n.jsx). Buttons are visual-only pending auth/booking. ──
    // nav
    'landing.nav.home': 'მთავარი',
    'landing.nav.services': 'სერვისები',
    'landing.nav.care': 'ბავშვზე ზრუნვა',
    'landing.nav.about': 'ჩვენ შესახებ',
    'landing.nav.contact': 'კონტაქტი',
    'landing.nav.login': 'შესვლა',
    'landing.nav.join': 'დაწყება',
    'landing.nav.menu': 'მენიუ',
    // hero
    'landing.hero.badge': '✿ სალონი დედებისთვის',
    'landing.hero.t1': 'სილამაზის სალონი დედებისთვის,',
    'landing.hero.mark': 'სადაც პატარებს',
    'landing.hero.t2': 'ნანუნები ეფოფინებიან',
    'landing.hero.sub':
      'თმა, ფრჩხილები და სახის მოვლა თბილ, ლამაზ სივრცეში — სანამ ჩვენი მზრუნველი ძიძა შენს პატარებს გაართობს. ბარში კი გემრიელი სასმელით დაისვენე.',
    'landing.hero.book': 'მალე',
    'landing.hero.rating': 'დედებს უყვართ',
    'landing.sticker.nanny': 'ძიძა ადგილზეა',
    'landing.sticker.slots': 'დღეს: 4 თავისუფალი დრო!',
    'landing.sticker.safe': 'უსაფრთხო და სახალისო!',
    'landing.hero.imgAlt': 'დედა ისვენებს სახის მოვლის პროცედურაზე',
    // services
    'landing.services.eyebrow': 'რას გთავაზობთ',
    'landing.services.title': 'ცოტ-ცოტა ყველაფერი საამო',
    'landing.svc.hair': 'თმა',
    'landing.svc.nails': 'ფრჩხილები',
    'landing.svc.facials': 'სახის მოვლა',
    'landing.svc.bar': 'სახურავის კაფე',
    'landing.svc.hair.b': 'შეჭრა, შეღებვა და დახუხვა',
    'landing.svc.nails.b': 'მანიკური, პედიკური, გელი',
    'landing.svc.facials.b': 'ბზინვარება და დატენიანება',
    'landing.svc.bar.b': 'ყავა, ჩაი და ჯანსაღი კერძები',
    // childcare
    'landing.care.eyebrow': 'ზრუნვა ადგილზე',
    'landing.care.title': 'შენი პატარები საიმედო ხელშია',
    'landing.care.body':
      'დაამატე თითოეული ბავშვის პროფილი — სახელი, ასაკი, ალერგიები და ის პატარა დეტალები, რაც მათ ამშვიდებს — და ჩვენი კვალიფიციური ძიძა ყველაფერს გაითვალისწინებს, სანამ შენ ისვენებ.',
    'landing.care.cta': 'დაწყება',
    'landing.care.imgAlt': 'ბედნიერი ბავშვები სათამაშო კუთხეში',
    // about
    'landing.about.eyebrow': 'რა არის ნანუნა',
    'landing.about.title': 'ახალი სივრცე, შექმნილი დედებისთვის',
    'landing.about.body':
      'NANUNA არის სივრცე, სადაც საკუთარ თავზე ზრუნვისთვის აღარ გჭირდებათ ბავშვის დამტოვებლის ძებნა. სანამ თმას ან ფრჩხილს იწესრიგებთ, პროცედურას იტარებთ და ყავას მიირთმევთ, თქვენი პატარა ჩვენი „ნანუნების“ მზრუნველ ხელებშია. აპლიკაციაში რამდენიმე წამში დაჯავშნით მომსახურებას, შექმნით ბავშვის პროფილს, მიუთითებთ ალერგიებსა და საჭიროებებს, ხოლო ვიდეოკამერებით ნებისმიერ დროს თვალს ადევნებთ თქვენს პატარას.',
    'landing.about.f1': 'თავდადებული ნანუნები უვლიან თქვენს პატარას',
    'landing.about.f2': 'სახურავის კაფე თბილისის ხედებით',
    'landing.about.f3': 'დაჯავშნა, მართვა და გადახდა — აპში',
    'landing.about.imgAlt': 'ნანუნას სალონის ინტერიერი',
    'landing.about.badge': '✿ nanuna',
    // contact
    'landing.contact.eyebrow': 'გვესტუმრეთ',
    'landing.contact.title': 'მოგვწერეთ ან მოგვაკითხეთ',
    'landing.contact.sub':
      'სიამოვნებით მიგიღებთ თქვენ და თქვენს პატარებს. მოგვაკითხეთ, დაგვირეკეთ ან მოგვწერეთ.',
    'landing.c.addr.l': 'მისამართი',
    'landing.c.addr': 'იაკობ გოგებაშვილის 14, თბილისი',
    'landing.c.phone.l': 'ტელეფონი',
    'landing.c.phone': '+995 595 05 56 56',
    'landing.c.ig.l': 'ინსტაგრამი',
    'landing.c.ig': '@nanuna.tbilisi',
    // footer
    'landing.foot.title': 'მოდი ნანუნაში',
    'landing.foot.sub':
      'შემოუერთდი Nanuna-ს და დღესვე დაჯავშნე პირველი ვიზიტი.',
    'landing.foot.cta': 'შექმენი ანგარიში',
    'landing.foot.copy': '© 2026 Nanuna · სალონი დედებისთვის',
    // --- us_book_appointment: mother self-service booking (Journey J2) ---
    // Step 1 — Service browse / select
    'book.browse.title': 'დაჯავშნე სერვისი',
    'book.browse.subtitle': 'აირჩიე მკურნალობა და დაჯავშნე თავისუფალი დრო.',
    'book.browse.loading': 'სერვისები იტვირთება…',
    'book.browse.error': 'სერვისების ჩატვირთვა ვერ მოხერხდა.',
    'book.browse.retry': 'სცადეთ ხელახლა',
    'book.browse.empty': 'ამჟამად სერვისები მიუწვდომელია.',
    'book.browse.durationHint': 'ჩვეულებრივ {n} წთ — ხანგრძლივობას ჯავშნისას აირჩევთ',
    'book.browse.vatIncl': 'დღგ-ის ჩათვლით',
    'book.browse.select': 'არჩევა',
    // Step 2 — Slot picker
    'book.slot.title': 'აირჩიე დრო',
    'book.slot.horizonHelper': 'დაჯავშნა შესაძლებელია 1 საათიდან 30 დღემდე',
    'book.slot.start.label': 'დაწყების დრო',
    'book.slot.provider.label': 'სპეციალისტი',
    'book.slot.room.label': 'ოთახი',
    'book.slot.provider.placeholder': 'აირჩიე სპეციალისტი',
    'book.slot.room.placeholder': 'აირჩიე ოთახი',
    'book.slot.loading': 'ხელმისაწვდომობა იტვირთება…',
    'book.slot.error': 'ხელმისაწვდომობის შემოწმება ვერ მოხერხდა.',
    'book.slot.retry': 'სცადეთ ხელახლა',
    'book.slot.noResources': 'ამ სერვისისთვის თავისუფალი რესურსი არ არის.',
    'book.slot.continue': 'გაგრძელება',
    'book.slot.back': 'უკან',
    // Step 3 — Duration adjust
    'book.duration.title': 'რამდენ ხანს?',
    'book.duration.hint': 'შემოთავაზებული {n} წთ — საჭიროებისამებრ შეცვალეთ',
    'book.duration.label': 'ხანგრძლივობა (წუთი)',
    'book.duration.window': 'დრო: {window}',
    'book.duration.review': 'გადახედე ჯავშანს',
    'book.duration.back': 'უკან',
    // Step 4 — Booking review & confirm
    'book.review.title': 'გადახედე და დაადასტურე',
    'book.review.service': 'სერვისი',
    'book.review.provider': 'სპეციალისტი',
    'book.review.room': 'ოთახი',
    'book.review.window': 'დრო',
    'book.review.price': 'ფასი',
    'book.review.vatIncl': 'დღგ-ის ჩათვლით',
    'book.review.confirm': 'დაადასტურე ჯავშანი',
    'book.review.confirming': 'მიმდინარეობს…',
    'book.review.edit': 'შეცვლა',
    'book.review.error.server': 'ჯავშნის დადასტურება ვერ მოხერხდა.',
    'book.review.retry': 'სცადეთ ხელახლა',
    // Window validation (client-side, EDGE-3 / AC-4)
    'book.window.error.durationInvalid': 'ხანგრძლივობა უნდა იყოს 0-ზე მეტი.',
    'book.window.error.leadTooSoon': 'დაწყება უნდა იყოს მინიმუმ 1 საათის შემდეგ.',
    'book.window.error.horizonTooFar': 'დაჯავშნა შესაძლებელია მაქსიმუმ 30 დღით ადრე.',
    // Step 5 — Booking confirmed
    'book.confirmed.title': 'ჯავშანი დადასტურდა!',
    'book.confirmed.announce': 'ჯავშანი დადასტურდა.',
    'book.confirmed.emailNote': 'დადასტურებას ელფოსტით მიიღებთ.',
    'book.confirmed.viewBookings': 'ჩემი ჯავშნები',
    'book.confirmed.another': 'სხვა ჯავშანი',
    // Slot-unavailable notice (AC-2 / EDGE-1 — recoverable)
    'book.unavailable.title': 'ეს დრო ახლახან დაიკავა',
    'book.unavailable.body':
      'ამ სპეციალისტს ან ოთახს უკვე დაიკავეს გადაფარულ დროზე. აირჩიეთ სხვა დრო — არც დაჯავშნა და არც გადახდა მომხდარა.',
    'book.unavailable.retry': 'აირჩიე სხვა დრო',
    'book.unavailable.inactive':
      'ეს რესურსი აღარ არის ხელმისაწვდომი. აირჩიეთ სხვა დრო ან რესურსი.',
    'book.unavailable.horizon':
      'არჩეული დრო აღარ ჯდება დასაშვებ ფანჯარაში. აირჩიეთ სხვა დრო.',
    // My Bookings list (AC-6)
    'bookings.title': 'ჩემი ჯავშნები',
    'bookings.subtitle': 'შენი ჯავშნები.',
    'bookings.loading': 'ჯავშნები იტვირთება…',
    'bookings.error': 'ჯავშნების ჩატვირთვა ვერ მოხერხდა.',
    'bookings.retry': 'სცადეთ ხელახლა',
    'bookings.empty': 'ჯერ ჯავშანი არ გაქვთ.',
    'bookings.book': 'დაჯავშნე სერვისი',
    'bookings.status.booked': 'დაჯავშნილი',
    'bookings.status.in_progress': 'მიმდინარე',
    'bookings.status.done': 'დასრულებული',
    'bookings.status.cancelled': 'გაუქმებული',
    'bookings.status.no_show': 'არ გამოცხადდა',
    // us_cancel_reschedule: link into booking detail (J4)
    'bookings.open': 'ჯავშნის ნახვა',

    // --- us_cancel_reschedule: Booking detail + cancel/reschedule/no-show (J4) ---
    // Booking detail
    'cr.detail.title': 'ჯავშანი',
    'cr.detail.loading': 'ჯავშანი იტვირთება…',
    'cr.detail.error': 'ჯავშნის ჩატვირთვა ვერ მოხერხდა.',
    'cr.detail.retry': 'სცადეთ ხელახლა',
    'cr.detail.notFound': 'ჯავშანი ვერ მოიძებნა.',
    'cr.detail.back': 'ჩემს ჯავშნებში დაბრუნება',
    'cr.detail.field.service': 'სერვისი',
    'cr.detail.field.provider': 'სპეციალისტი',
    'cr.detail.field.room': 'ოთახი',
    'cr.detail.field.window': 'დრო',
    'cr.detail.field.status': 'სტატუსი',
    'cr.detail.field.fee': 'გაუქმების საფასური',
    // Actions
    'cr.action.cancel': 'გაუქმება',
    'cr.action.reschedule': 'გადანაცვლება',
    'cr.action.noShow': 'მონიშვნა: არ მოვიდა',
    'cr.action.reverseNoShow': 'არ-მოსვლის გაუქმება',
    // 24h hint on detail
    'cr.hint.free': 'გაუქმება უფასოა (ვიზიტამდე 24 საათზე მეტია).',
    'cr.hint.fee': 'ახლა გაუქმებაზე ფიქსირებული საფასური დაგერიცხებათ (ვიზიტამდე 24 საათზე ნაკლებია).',
    // EDGE-4 — started/done booking
    'cr.locked.note': 'ეს ჯავშანი დაიწყო ან დასრულდა და იმართება ვიზიტიდან.',
    // Cancel confirmation dialog
    'cr.cancel.title': 'გავაუქმოთ ეს ჯავშანი?',
    'cr.cancel.body.free': 'გააუქმებთ 24 საათზე ადრე — საფასური არ დაგერიცხებათ.',
    'cr.cancel.body.fee':
      'ეს ხდება ვიზიტამდე 24 საათში, ამიტომ გაუქმების ფიქსირებული საფასური დაგერიცხებათ ანგარიშსწორებისას.',
    'cr.cancel.keep': 'ჯავშნის შენარჩუნება',
    'cr.cancel.confirm': 'გაუქმების დადასტურება',
    'cr.cancel.confirming': 'მიმდინარეობს…',
    'cr.cancel.error': 'გაუქმება ვერ მოხერხდა.',
    'cr.cancel.done': 'ჯავშანი გაუქმდა.',
    'cr.cancel.alreadyCancelled': 'ეს ჯავშანი უკვე გაუქმებულია.',
    'cr.cancel.invalidState': 'ეს ჯავშანი დაიწყო ან დასრულდა და ვერ გაუქმდება აქედან.',
    // Reschedule slot picker
    'cr.res.title': 'აირჩიე ახალი დრო',
    'cr.res.horizonHelper': '1 საათიდან 30 დღემდე.',
    'cr.res.start.label': 'დაწყების დრო',
    'cr.res.provider.label': 'სპეციალისტი',
    'cr.res.provider.keep': 'იგივე სპეციალისტი',
    'cr.res.room.label': 'ოთახი',
    'cr.res.room.keep': 'იგივე ოთახი',
    'cr.res.duration.label': 'ხანგრძლივობა (წუთი)',
    'cr.res.loading': 'ხელმისაწვდომობა იტვირთება…',
    'cr.res.error': 'ჩატვირთვა ვერ მოხერხდა.',
    'cr.res.back': 'უკან',
    'cr.res.confirm': 'გადანაცვლების დადასტურება',
    'cr.res.confirming': 'მიმდინარეობს…',
    'cr.res.done': 'ჯავშანი გადანაცვლდა.',
    'cr.res.unavailable':
      'ეს დრო აღარ არის ხელმისაწვდომი. თქვენი ჯავშანი უცვლელი დარჩა — აირჩიეთ სხვა დრო.',
    'cr.res.horizon': 'არჩეული დრო აღემატება დასაშვებ ფანჯარას (1 საათი – 30 დღე). აირჩიეთ სხვა დრო.',
    'cr.res.invalidWindow': 'დასრულების დრო უნდა იყოს დაწყების დროზე გვიან.',
    'cr.res.invalidState': 'ეს ჯავშანი ვეღარ გადანაცვლდება.',
    'cr.res.serverError': 'გადანაცვლება ვერ მოხერხდა.',
    // No-show confirmation (operator)
    'cr.noShow.title': 'მოვნიშნოთ როგორც „არ მოვიდა“?',
    'cr.noShow.body':
      'ვიზიტის დრო გავიდა მისვლის გარეშე. ფიქსირებული საფასური ჩაიწერება და დაერიცხება ანგარიშსწორებისას.',
    'cr.noShow.keep': 'გაუქმება',
    'cr.noShow.confirm': 'დადასტურება',
    'cr.noShow.confirming': 'მიმდინარეობს…',
    'cr.noShow.done': 'მონიშნულია როგორც „არ მოვიდა“.',
    'cr.noShow.error': 'ვერ მოხერხდა.',
    'cr.noShow.notPassed': 'ვიზიტის დრო ჯერ არ გასულა.',
    'cr.noShow.invalidState': 'ეს ჯავშანი ვერ მოინიშნება როგორც „არ მოვიდა“.',
    // Reverse no-show (operator)
    'cr.reverse.title': 'გავაუქმოთ „არ მოვიდა“?',
    'cr.reverse.body': 'ჯავშანი დაუბრუნდება „დაჯავშნილს“ და საფასური მოიხსნება.',
    'cr.reverse.keep': 'გაუქმება',
    'cr.reverse.confirm': 'დადასტურება',
    'cr.reverse.confirming': 'მიმდინარეობს…',
    'cr.reverse.done': '„არ მოვიდა“ გაუქმდა; საფასური მოიხსნა.',
    'cr.reverse.error': 'ვერ მოხერხდა.',
    'cr.reverse.invalidState': 'მხოლოდ „არ მოვიდა“ ჯავშანი შეიძლება გაუქმდეს.',
    // Fee-applied notice
    'cr.fee.title': 'დაფიქსირდა საფასური',
    'cr.fee.body': 'ფიქსირებული {fee} საფასური დაგერიცხებათ შემდეგი ანგარიშსწორებისას.',
    'cr.fee.bodyGeneric': 'ფიქსირებული საფასური დაგერიცხებათ შემდეგი ანგარიშსწორებისას.',
    'cr.fee.dismiss': 'გასაგებია',

    // --- us_walk_in_booking: reception creates an on-arrival walk-in (J3) ---
    'walkin.title': 'ახალი ვიზიტი (walk-in)',
    'walkin.subtitle': 'შექმენით მისვლისთანავე ვიზიტი მოსულ დედას.',
    'walkin.loading': 'იტვირთება…',
    'walkin.error': 'ჩატვირთვა ვერ მოხერხდა.',
    'walkin.retry': 'სცადეთ ხელახლა',
    // Mother (server-validated as role=mother; no search in contract — id confirmed)
    'walkin.mother.heading': 'დედა',
    'walkin.mother.label': 'დედის იდენტიფიკატორი',
    'walkin.mother.help': 'დაადასტურეთ მოსული დედის იდენტიფიკატორი.',
    'walkin.mother.error.required': 'აირჩიეთ დედა.',
    'walkin.mother.error.invalid': 'შეიყვანეთ სწორი იდენტიფიკატორი.',
    // Service (active only)
    'walkin.service.label': 'სერვისი',
    'walkin.service.placeholder': 'აირჩიეთ სერვისი',
    'walkin.service.empty': 'აქტიური სერვისი არ არის.',
    // Window (start = now, D-2/AC-4; no lead/horizon)
    'walkin.window.starts': 'დაწყება (ახლა)',
    'walkin.duration.label': 'ხანგრძლივობა (წუთი)',
    'walkin.duration.hint': 'შემოთავაზებული {n} წთ — საჭიროებისამებრ შეცვალეთ',
    'walkin.window.error.durationInvalid': 'ხანგრძლივობა უნდა იყოს დადებითი.',
    // Provider / Room pickers (active only; Free/Busy visibility EDGE-2)
    'walkin.provider.label': 'სპეციალისტი',
    'walkin.provider.placeholder': 'აირჩიეთ სპეციალისტი',
    'walkin.room.label': 'ოთახი',
    'walkin.room.placeholder': 'აირჩიეთ ოთახი',
    'walkin.availability.title': 'ახლა თავისუფალი',
    'walkin.availability.free': 'თავისუფალი',
    'walkin.availability.busy': 'დაკავებული',
    'walkin.availability.noProviders':
      'ამ მომენტში თავისუფალი სპეციალისტი არ არის — აირჩიეთ სხვა დრო ან დაელოდეთ.',
    'walkin.availability.noRooms':
      'ამ მომენტში თავისუფალი ოთახი არ არის — აირჩიეთ სხვა დრო ან დაელოდეთ.',
    // Footer actions
    'walkin.cancel': 'გაუქმება',
    'walkin.submit': 'შექმნა',
    'walkin.submitting': 'მიმდინარეობს…',
    'walkin.submit.error': 'შექმნა ვერ მოხერხდა.',
    // Resource-busy notice (§M+3.1 / AC-2 / EDGE-1 — recoverable)
    'walkin.busy.title': 'ეს რესურსი დაკავებულია',
    'walkin.busy.body':
      'ეს სპეციალისტი ან ოთახი ახლახან დაიკავეს გადაფარულ დროზე. აირჩიეთ სხვა — ჩანაწერი არ შექმნილა.',
    'walkin.busy.retry': 'აირჩიე სხვა',
    // Inactive resource (EDGE-3) reached via a stale form
    'walkin.inactive':
      'ეს რესურსი აღარ არის ხელმისაწვდომი. აირჩიეთ სხვა.',
    // Confirmed (D-1 — status in_progress)
    'walkin.confirmed.title': 'Walk-in შეიქმნა',
    'walkin.confirmed.announce': 'Walk-in შეიქმნა.',
    'walkin.confirmed.status': 'სტატუსი',
    'walkin.confirmed.statusInProgress': 'მიმდინარე',
    'walkin.confirmed.service': 'სერვისი',
    'walkin.confirmed.provider': 'სპეციალისტი',
    'walkin.confirmed.room': 'ოთახი',
    'walkin.confirmed.another': 'კიდევ ერთი walk-in',

    // --- us_nanuna_dashboard: caregiver (nanuna) app (J5) ---
    // Dashboard (AC-1 / EDGE-1)
    'caregiver.dashboard.title': 'ჩემი მოვლაში მყოფი ბავშვები',
    'caregiver.dashboard.subtitle': 'ამჟამად თქვენზე მიბმული ბავშვები.',
    'caregiver.dashboard.region': 'ჩემი მოვლაში მყოფი ბავშვები',
    'caregiver.dashboard.loading': 'იტვირთება…',
    'caregiver.dashboard.error': 'ვერ მოხერხდა ჩატვირთვა.',
    'caregiver.dashboard.retry': 'ხელახლა ცდა',
    'caregiver.dashboard.inCareSince': 'მოვლაშია {time}-დან',
    'caregiver.dashboard.age': '{n} წლის',
    // Empty state (EDGE-1)
    'caregiver.empty.heading': 'ამჟამად ბავშვები არ გყავთ მოვლაში',
    'caregiver.empty.body':
      'როცა ბავშვს მიიღებენ და თქვენ მოგანდობენ, ის აქ გამოჩნდება.',
    // Safety badges (§4 — icon + text, never colour alone)
    'caregiver.badge.allergy': 'ალერგია',
    'caregiver.badge.medical': 'სამედიცინო',
    'caregiver.badge.specialNeeds': 'სპეციალური საჭიროება',
    // Care card (AC-2)
    'caregiver.card.region': 'ბავშვის მოვლის ბარათი',
    'caregiver.card.loading': 'იტვირთება…',
    'caregiver.card.error': 'ვერ მოხერხდა ჩატვირთვა.',
    'caregiver.card.retry': 'ხელახლა ცდა',
    'caregiver.card.back': 'დაბრუნება',
    'caregiver.card.allergies': 'ალერგია',
    'caregiver.card.medicalNotes': 'სამედიცინო ჩანაწერები',
    'caregiver.card.specialNeeds': 'სპეციალური საჭიროებები',
    'caregiver.card.preferences': 'პრეფერენციები',
    'caregiver.card.allergies.none': 'ალერგია არ არის მითითებული',
    'caregiver.card.medicalNotes.none': 'სამედიცინო ჩანაწერი არ არის',
    'caregiver.card.specialNeeds.none': 'სპეციალური საჭიროება არ არის მითითებული',
    'caregiver.card.preferences.none': 'პრეფერენცია არ არის მითითებული',
    // Not (or no longer) her child — EDGE-2 / EDGE-3 (calm, no data)
    'caregiver.card.notYours.heading': 'ეს ბავშვი აღარ არის თქვენს მოვლაში',
    'caregiver.card.notYours.body':
      'ამ ბავშვზე წვდომა თქვენ არ გაქვთ. დაბრუნდით თქვენს ბავშვების სიაზე.',
    'caregiver.card.notYours.back': 'დაფაზე დაბრუნება',
    // Log activity (AC-4)
    'caregiver.activity.title': 'აქტივობის ჩაწერა',
    'caregiver.activity.label': 'ჩანაწერი',
    'caregiver.activity.placeholder': 'დაამატეთ ჩანაწერი (მაგ. ჭამა, ძილი, თამაში)',
    'caregiver.activity.save': 'შენახვა',
    'caregiver.activity.saving': 'ინახება…',
    'caregiver.activity.saved': 'ჩანაწერი შენახულია',
    'caregiver.activity.error.empty': 'შენახვამდე დაამატეთ ჩანაწერი',
    'caregiver.activity.error.server': 'ვერ მოხერხდა. სცადეთ ხელახლა.',
    // Recent entries feed
    'caregiver.activity.recent.heading': 'ბოლო ჩანაწერები',
    'caregiver.activity.recent.empty': 'ჯერ არცერთი აქტივობა არ არის ჩაწერილი',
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

    // --- us_create_child_profile: children list ---
    'children.list.title': 'My Children',
    'children.list.subtitle': 'Manage your children’s profiles.',
    'children.list.add': 'Add child',
    'children.list.loading': 'Loading…',
    'children.list.empty':
      "You haven't added a child yet. Add a profile so a Nanuna can care for her safely.",
    'children.list.error': "Couldn't load your children.",
    'children.list.retry': 'Try again',
    'children.list.region': 'Children list',
    'children.list.age': '{n} yrs',
    'children.list.noPhoto': 'No photo',

    // --- us_create_child_profile: add child form (AC-1/AC-2/AC-4) ---
    'children.add.title': 'Add a child',
    'children.add.subtitle': "Enter the child's name and date of birth.",
    'children.add.required.heading': 'Required',
    'children.add.optional.heading': 'Care details (optional)',
    'children.add.sensitivity.banner':
      'Allergies, medical notes and the photo are sensitive health data — visible only to you and authorized staff.',
    'children.add.name.label': "Child's name",
    'children.add.dob.label': 'Date of birth',
    'children.add.allergies.label': 'Allergies',
    'children.add.medicalNotes.label': 'Medical notes',
    'children.add.specialNeeds.label': 'Special needs',
    'children.add.preferences.label': 'Preferences',
    'children.add.charCount': '{n}/{max}',
    'children.add.save': 'Save',
    'children.add.saving': 'Saving…',
    'children.add.cancel': 'Cancel',
    'children.add.back': 'My Children',
    'children.add.errorSummary.heading': 'Please fix the fields below',
    'children.add.error.nameRequired': 'Name is required',
    'children.add.error.dobRequired': 'Enter a valid date of birth (not in the future)',
    'children.add.error.dobInvalid': 'Enter a valid date of birth (not in the future)',
    'children.add.error.textTooLong': 'This text is too long',
    'children.add.error.server': 'Something went wrong. Please try again.',

    // --- us_create_child_profile: photo upload control (EDGE-3) ---
    'children.photo.add': 'Add photo',
    'children.photo.remove': 'Remove',
    'children.photo.hint': 'Optional. Visible only to authorized staff.',
    'children.photo.uploading': 'Uploading photo…',
    'children.photo.preview': 'Photo preview',
    'children.photo.failed':
      "Photo wasn't saved. The profile was still added — you can retry the photo.",
    'children.photo.retry': 'Retry',

    // --- us_create_child_profile: create success / profile view (AC-1) ---
    'children.created.toast': 'Child added',
    'children.view.region': 'Child profile',
    'children.view.sensitive.heading': 'Sensitive health data',
    'children.view.sensitive.note': 'Visible only to you and authorized staff.',
    'children.view.notProvided': 'Not provided',
    'children.view.backToList': 'Back to My Children',
    'children.view.addAnother': 'Add another',

    // --- us_edit_child_profile: profile view / edit / archive ---
    'children.view.loading': 'Loading profile…',
    'children.view.error': "Couldn't load this profile.",
    'children.view.retry': 'Try again',
    'children.view.notFound.heading': 'Profile not found',
    'children.view.notFound.body':
      "This profile isn't available. It may have been archived or may not exist.",
    'children.view.edit': 'Edit',
    'children.view.archive': 'Archive profile',
    'children.view.archivedBadge': 'Archived',
    'children.view.archivedNote':
      'This profile is archived. It is hidden from your active children, but its history is kept.',
    'children.view.age': '{n} yrs',
    'children.edit.title': 'Edit profile',
    'children.edit.subtitle': "Update your child's details.",
    'children.edit.save': 'Save changes',
    'children.edit.saving': 'Saving…',
    'children.edit.cancel': 'Cancel',
    'children.edit.back': 'Back to profile',
    'children.edit.saved': 'Changes saved',
    'children.edit.noChange': "You haven't made any changes.",
    'children.archive.confirm.heading': 'Archive this profile?',
    'children.archive.confirm.body':
      'The child will be hidden from your active list, but past records (care and payments) are kept. Nothing is deleted.',
    'children.archive.confirm.action': 'Yes, archive',
    'children.archive.confirm.cancel': 'Cancel',
    'children.archive.archiving': 'Archiving…',
    'children.archive.done': 'Profile archived',
    'children.archive.alreadyArchived': 'This profile is already archived.',
    'children.archive.blocked.heading': "This child can't be archived",
    'children.archive.blocked.body':
      'The child is currently in care. Release them first, then archive the profile.',
    'children.archive.blocked.dismiss': 'Got it',
    'children.archive.error': 'Something went wrong. Please try again.',

    // --- us_reception_manage_child: desk (operator-on-behalf) ---
    'reception.title': 'Manage a child profile (reception)',
    'reception.subtitle':
      "Select a mother, then create or edit her child's profile on her behalf.",
    // Attribution indicator — change recorded as the operator on the mother's behalf.
    'reception.attribution': 'This change is recorded as you (operator), on the mother’s behalf.',
    'reception.attribution.region': 'Attribution',
    // Step 1 — find/select + confirm the target mother.
    'reception.mother.heading': 'Select a mother',
    'reception.mother.help':
      "Enter the mother's account ID and confirm before managing her child.",
    'reception.mother.label': 'Mother ID',
    'reception.mother.confirm': 'Confirm',
    'reception.mother.change': 'Change mother',
    'reception.mother.selected': 'Selected mother',
    'reception.mother.error.required': 'Mother ID is required.',
    'reception.mother.error.invalid': 'Enter a valid mother ID.',
    'reception.mother.error.notFound':
      "No mother account was found for that ID. Create the account first.",
    // Manage panel — actions on the confirmed mother's behalf.
    'reception.manage.heading': 'Manage a child',
    'reception.manage.add': 'Add a child',
    'reception.manage.edit': 'Edit an existing child',
    'reception.manage.editHelp': "Enter the child's ID to load its profile.",
    'reception.manage.childId.label': 'Child ID',
    'reception.manage.load': 'Load',
    'reception.manage.notFound': "Child not found.",
    // Create success on behalf.
    'reception.created.toast': "Child added on the mother's behalf",
    // Edit on behalf.
    'reception.edit.heading': "Edit profile (on the mother's behalf)",
    'reception.edit.save': 'Save changes',
    'reception.edit.saving': 'Saving…',
    'reception.edit.saved': 'Changes saved',
    'reception.edit.noChange': "You haven't made any changes.",
    'reception.edit.archive': 'Archive profile',
    // Archive on behalf (AC-5).
    'reception.archive.confirm.heading': 'Archive this profile?',
    'reception.archive.confirm.body':
      'The child will be hidden from the active list, but past records are kept. Nothing is deleted.',
    'reception.archive.confirm.action': 'Yes, archive',
    'reception.archive.confirm.cancel': 'Cancel',
    'reception.archive.archiving': 'Archiving…',
    'reception.archive.done': 'Profile archived',
    'reception.archive.alreadyArchived': 'This profile is already archived.',
    'reception.archive.blocked.heading': "This child can't be archived",
    'reception.archive.blocked.body':
      'The child is currently in care. Release them first, then archive the profile.',
    'reception.archive.blocked.dismiss': 'Got it',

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

    // --- us_service_catalog: catalog list ---
    'catalog.list.title': 'Service catalog',
    'catalog.list.subtitle':
      'Manage bookable treatments — category, duration hint, and price.',
    'catalog.list.create': 'Add service',
    'catalog.list.loading': 'Loading services…',
    'catalog.list.error': "Couldn't load services. Please try again.",
    'catalog.list.retry': 'Try again',
    'catalog.list.empty': 'No services yet. Add the first one.',
    'catalog.list.emptyInactive': 'No inactive services.',
    // Filter (active / inactive / all).
    'catalog.filter.label': 'Filter by status',
    'catalog.filter.active': 'Active',
    'catalog.filter.inactive': 'Inactive',
    'catalog.filter.all': 'All',
    // Table columns.
    'catalog.col.name': 'Name',
    'catalog.col.category': 'Category',
    'catalog.col.duration': 'Duration (hint)',
    'catalog.col.price': 'Price (VAT incl.)',
    'catalog.col.status': 'Status',
    'catalog.col.actions': 'Actions',
    'catalog.duration.minutes': 'min',
    'catalog.status.active': 'Active',
    'catalog.status.inactive': 'Inactive',
    // Row actions.
    'catalog.row.edit': 'Edit',
    'catalog.row.deactivate': 'Deactivate',
    'catalog.row.reactivate': 'Reactivate',
    'catalog.row.actionError': "Couldn't complete that. Please try again.",
    'catalog.row.notFound': 'This service could no longer be found.',
    // Category labels (enum).
    'catalog.category.hair': 'Hair',
    'catalog.category.nail': 'Nail',
    'catalog.category.facial': 'Facial',
    'catalog.category.wellness': 'Wellness',
    // Deactivate confirmation (soft, not a hard delete — D-1).
    'catalog.deactivate.confirm.heading': 'Deactivate this service?',
    'catalog.deactivate.confirm.body':
      'The service will be removed from the bookable list, but past bookings are kept. Nothing is deleted.',
    'catalog.deactivate.confirm.action': 'Yes, deactivate',
    'catalog.deactivate.confirm.cancel': 'Cancel',
    'catalog.deactivate.confirm.working': 'Working…',
    // --- us_service_catalog: create / edit form ---
    'catalog.create.title': 'Add a service',
    'catalog.create.subtitle':
      'Enter a name, category, default-duration hint, and a VAT-inclusive price.',
    'catalog.create.submit': 'Create service',
    'catalog.create.submitting': 'Creating…',
    'catalog.edit.title': 'Edit service',
    'catalog.edit.subtitle': "Update the service's fields. Existing bookings are not re-priced.",
    'catalog.edit.submit': 'Save changes',
    'catalog.edit.submitting': 'Saving…',
    'catalog.edit.loading': 'Loading service…',
    'catalog.edit.notFound': 'This service could no longer be found.',
    'catalog.edit.noRepricing':
      'Note: changing the price or duration does not re-price bookings already placed.',
    'catalog.form.back': 'Back to catalog',
    'catalog.form.cancel': 'Cancel',
    'catalog.form.name.label': 'Name',
    'catalog.form.category.label': 'Category',
    'catalog.form.category.placeholder': '—',
    'catalog.form.duration.label': 'Default duration (minutes, hint)',
    'catalog.form.duration.hint':
      'A hint only — the actual duration can vary per booking.',
    'catalog.form.price.label': 'Price (₾, VAT incl.)',
    'catalog.form.price.hint': 'The final amount charged, VAT-inclusive.',
    'catalog.form.error.nameRequired': 'Name is required.',
    'catalog.form.error.categoryRequired': 'Choose a category.',
    'catalog.form.error.durationInvalid': 'Enter a positive whole number of minutes.',
    'catalog.form.error.priceInvalid': 'Enter a price greater than zero (max 2 decimals).',
    'catalog.form.error.server': 'Something went wrong. Please try again.',
    'catalog.create.success.title': 'Service created',
    'catalog.create.success.body': 'The new service was added to the active catalog.',
    'catalog.create.success.backToList': 'Back to catalog',
    'catalog.create.success.another': 'Add another',
    'catalog.edit.success.title': 'Service updated',
    'catalog.edit.success.backToList': 'Back to catalog',

    // --- us_open_visit: Today / Arrivals (open-visit action) ---
    'today.title': 'Today / Arrivals',
    'today.subtitle': 'Find the arriving mother and open her visit.',
    'today.mother.heading': 'Select a mother',
    'today.mother.help':
      "Enter the mother's ID to open her visit. A booking is not required.",
    'today.mother.label': 'Mother ID',
    'today.mother.error.required': 'Mother ID is required.',
    'today.mother.error.invalid': 'Enter a valid mother ID.',
    'today.empty': 'No arrivals yet today. You can still open a visit for any mother by ID.',
    'today.open.action': 'Open visit',
    'today.open.opening': 'Opening…',
    'today.open.error.unknownMother': 'Unknown mother — this person is not a registered mother.',
    'today.open.error.server': "Couldn't open the visit. Please try again.",
    'today.open.announce': 'Visit opened.',

    // --- us_open_visit: Visit Tab (canonical) — opened-state delta ---
    'visit.tab.title': 'Visit tab',
    'visit.tab.loading': 'Loading the tab…',
    'visit.tab.error': "Couldn't load the tab. Please try again.",
    'visit.tab.retry': 'Try again',
    'visit.tab.status.open': 'Open',
    'visit.tab.status.payment_pending': 'Payment pending',
    'visit.tab.status.settled': 'Settled',
    'visit.tab.mother': 'Mother',
    'visit.tab.openedAt': 'Opened',
    'visit.tab.openedBy': 'Opened by',
    'visit.tab.total.label': 'Total (VAT incl.)',
    'visit.tab.reused.banner': 'This mother already has an open visit — showing her existing tab.',
    'visit.tab.reused.dismiss': 'Dismiss',
    'visit.tab.col.item': 'Item',
    'visit.tab.col.type': 'Type',
    'visit.tab.col.amount': 'Amount',
    'visit.tab.col.actions': 'Actions',
    'visit.tab.empty': 'No charges yet. Services, childcare, café and retail will appear here as they accrue.',

    // --- us_open_visit: mother's own tab (/app/tab) ---
    'mytab.title': 'My tab',
    'mytab.loading': 'Loading your tab…',
    'mytab.error': "Couldn't load your tab. Please try again.",
    'mytab.retry': 'Try again',
    'mytab.empty': "You don't have an open visit right now.",

    // --- us_providers_rooms: bookable resources console (providers & rooms) ---
    'resources.page.title': 'Providers & rooms',
    'resources.page.subtitle':
      'Manage the bookable resources the no-double-book rule is checked against.',
    'resources.tab.providers': 'Providers',
    'resources.tab.rooms': 'Rooms',
    'resources.tablist.label': 'Resource type',

    'resources.filter.label': 'Filter by status',
    'resources.filter.active': 'Active',
    'resources.filter.inactive': 'Inactive',
    'resources.filter.all': 'All',
    'resources.filter.clear': 'Clear filter',

    'resources.status.active': 'Active',
    'resources.status.inactive': 'Inactive',
    'resources.col.name': 'Name',
    'resources.col.category': 'Category',
    'resources.col.status': 'Status',
    'resources.col.actions': 'Actions',
    'resources.row.edit': 'Edit',
    'resources.row.deactivate': 'Deactivate',
    'resources.row.reactivate': 'Reactivate',
    'resources.row.actionError': "Couldn't complete that action. Please try again.",
    'resources.row.notFound': 'This record could no longer be found.',
    'resources.row.reactivated': 'Reactivated',

    'resources.category.hair': 'Hair',
    'resources.category.nail': 'Nail',
    'resources.category.facial': 'Facial',
    'resources.category.wellness': 'Wellness',

    // Providers list
    'resources.providers.create': 'Create provider',
    'resources.providers.loading': 'Loading providers…',
    'resources.providers.error': "Couldn't load providers. Please try again.",
    'resources.providers.retry': 'Try again',
    'resources.providers.empty': 'No providers yet.',
    'resources.providers.emptyActive': 'No active providers.',
    'resources.providers.emptyInactive': 'No inactive providers.',

    // Rooms list
    'resources.rooms.create': 'Create room',
    'resources.rooms.loading': 'Loading rooms…',
    'resources.rooms.error': "Couldn't load rooms. Please try again.",
    'resources.rooms.retry': 'Try again',
    'resources.rooms.empty': 'No rooms yet.',
    'resources.rooms.emptyActive': 'No active rooms.',
    'resources.rooms.emptyInactive': 'No inactive rooms.',

    // Provider create / edit
    'resources.provider.create.title': 'New provider',
    'resources.provider.create.submit': 'Create',
    'resources.provider.create.submitting': 'Creating…',
    'resources.provider.create.success.title': 'Provider created',
    'resources.provider.create.success.body': 'The new provider was added.',
    'resources.provider.create.success.backToList': 'Back to list',
    'resources.provider.create.success.another': 'Add another',
    'resources.provider.edit.title': 'Edit provider',
    'resources.provider.edit.submit': 'Save changes',
    'resources.provider.edit.submitting': 'Saving…',
    'resources.provider.edit.loading': 'Loading provider…',
    'resources.provider.edit.notFound': 'This provider could no longer be found.',
    'resources.provider.edit.success.title': 'Provider updated',
    'resources.provider.edit.success.backToList': 'Back to list',

    // Room create / edit
    'resources.room.create.title': 'New room',
    'resources.room.create.submit': 'Create',
    'resources.room.create.submitting': 'Creating…',
    'resources.room.create.success.title': 'Room created',
    'resources.room.create.success.body': 'The new room was added.',
    'resources.room.create.success.backToList': 'Back to list',
    'resources.room.create.success.another': 'Add another',
    'resources.room.edit.title': 'Edit room',
    'resources.room.edit.submit': 'Save changes',
    'resources.room.edit.submitting': 'Saving…',
    'resources.room.edit.loading': 'Loading room…',
    'resources.room.edit.notFound': 'This room could no longer be found.',
    'resources.room.edit.success.title': 'Room updated',
    'resources.room.edit.success.backToList': 'Back to list',

    // Shared form labels / errors
    'resources.form.back': 'Back to list',
    'resources.form.cancel': 'Cancel',
    'resources.form.name.label': 'Name',
    'resources.form.roomName.label': 'Room name',
    'resources.form.category.label': 'Category',
    'resources.form.category.placeholder': '—',
    'resources.form.error.nameRequired': 'Name is required.',
    'resources.form.error.roomNameRequired': 'Room name is required.',
    'resources.form.error.categoryRequired': 'Choose a valid category.',
    'resources.form.error.server': 'Something went wrong. Please try again.',
    'resources.form.dupHint': 'Another resource has this name — that is allowed.',

    // Deactivate confirmation (D-1 soft; EDGE-1 future bookings kept)
    'resources.deactivate.provider.heading': 'Deactivate this provider?',
    'resources.deactivate.room.heading': 'Deactivate this room?',
    'resources.deactivate.body':
      "It won't be offered for new bookings and is excluded from availability, but existing bookings keep it. You can reactivate later. It is not deleted.",
    'resources.deactivate.bookingsWarning':
      'Any upcoming bookings stay booked — reschedule them manually if needed. Deactivation does not cancel them.',
    'resources.deactivate.action': 'Deactivate',
    'resources.deactivate.working': 'Deactivating…',
    'resources.deactivate.cancel': 'Cancel',

    // ── Café & retail catalog (us_cafe_retail_catalog) ──
    'cafeCatalog.list.title': 'Café & Retail items',
    'cafeCatalog.list.subtitle':
      'Manage the price list reception posts café/retail charges from onto a tab.',
    'cafeCatalog.list.create': 'New item',
    'cafeCatalog.list.loading': 'Loading items…',
    'cafeCatalog.list.error': "Couldn't load items. Please try again.",
    'cafeCatalog.list.retry': 'Try again',
    'cafeCatalog.list.empty': 'No café or retail items yet. Add one to start posting charges.',
    'cafeCatalog.list.emptyInactive': 'No inactive items.',

    'cafeCatalog.filter.label': 'Filter by status',
    'cafeCatalog.filter.active': 'Active',
    'cafeCatalog.filter.inactive': 'Inactive',
    'cafeCatalog.filter.all': 'All',

    'cafeCatalog.col.name': 'Name',
    'cafeCatalog.col.kind': 'Kind',
    'cafeCatalog.col.price': 'Price (₾, VAT incl.)',
    'cafeCatalog.col.status': 'Status',
    'cafeCatalog.col.actions': 'Actions',

    'cafeCatalog.kind.cafe': 'Café',
    'cafeCatalog.kind.retail': 'Retail',
    'cafeCatalog.status.active': 'Active',
    'cafeCatalog.status.inactive': 'Inactive',

    'cafeCatalog.row.edit': 'Edit',
    'cafeCatalog.row.deactivate': 'Deactivate',
    'cafeCatalog.row.reactivate': 'Reactivate',
    'cafeCatalog.row.actionError': "Action couldn't be completed. Please try again.",
    'cafeCatalog.row.notFound': 'This item could no longer be found.',

    'cafeCatalog.deactivate.confirm.heading': 'Deactivate this item?',
    'cafeCatalog.deactivate.confirm.body':
      "It will no longer appear when posting charges. Past charges that used it are kept — it is not deleted.",
    'cafeCatalog.deactivate.confirm.action': 'Deactivate',
    'cafeCatalog.deactivate.confirm.cancel': 'Cancel',
    'cafeCatalog.deactivate.confirm.working': 'Deactivating…',

    'cafeCatalog.create.title': 'New café / retail item',
    'cafeCatalog.create.subtitle': 'Enter a kind, a name, and a VAT-inclusive price.',
    'cafeCatalog.create.submit': 'Save item',
    'cafeCatalog.create.submitting': 'Saving…',
    'cafeCatalog.create.success.title': 'Item created',
    'cafeCatalog.create.success.body': 'The new item was added to the active list.',
    'cafeCatalog.create.success.backToList': 'Back to list',
    'cafeCatalog.create.success.another': 'Add another',

    'cafeCatalog.edit.title': 'Edit item',
    'cafeCatalog.edit.subtitle': "Update the item's name or price.",
    'cafeCatalog.edit.submit': 'Save changes',
    'cafeCatalog.edit.submitting': 'Saving…',
    'cafeCatalog.edit.loading': 'Loading item…',
    'cafeCatalog.edit.notFound': 'This item could no longer be found.',
    'cafeCatalog.edit.noRepricing':
      'New price applies to future charges only — already-posted charges keep their original amount.',
    'cafeCatalog.edit.success.title': 'Item updated',
    'cafeCatalog.edit.success.backToList': 'Back to list',

    'cafeCatalog.form.back': 'Back to list',
    'cafeCatalog.form.cancel': 'Cancel',
    'cafeCatalog.form.kind.label': 'Kind',
    'cafeCatalog.form.kind.placeholder': '—',
    'cafeCatalog.form.name.label': 'Name',
    'cafeCatalog.form.price.label': 'Price (₾, VAT incl.)',
    'cafeCatalog.form.price.hint': 'The final amount charged, VAT included.',
    'cafeCatalog.form.error.kindRequired': 'Choose café or retail.',
    'cafeCatalog.form.error.nameRequired': 'Name is required.',
    'cafeCatalog.form.error.priceInvalid': 'Enter a price greater than 0 (max 2 decimals).',
    'cafeCatalog.form.error.server': 'Something went wrong. Please try again.',

    // --- us_child_checkin_assign: child check-in & Nanuna assignment ---
    'checkin.title': 'Check in children',
    'checkin.subtitle': "Enter the present children's IDs to check them into care. A caregiver is assigned automatically.",
    'checkin.select.heading': 'Children to check in',
    'checkin.select.help': "Add one ID per child. Care meters on the mother's open visit.",
    'checkin.child.label': 'Child ID',
    'checkin.child.add': 'Add child',
    'checkin.child.remove': 'Remove',
    'checkin.autoAssign.note': 'A caregiver is assigned automatically.',
    'checkin.submit': 'Check in',
    'checkin.submitting': 'Checking in…',
    'checkin.error.noneSelected': 'Select at least one child.',
    'checkin.error.server': 'Something went wrong. Please try again.',
    'checkin.noOpenVisit.heading': 'Open a visit first',
    'checkin.noOpenVisit.body': 'This mother has no open visit. Open a visit before checking a child in.',
    'checkin.noOpenVisit.back': 'Today / Arrivals',
    'checkin.result.heading': 'Check-in result',
    'checkin.result.mixedHeading': "Some children couldn't be checked in",
    'checkin.result.blocked': 'Not checked in',
    'checkin.result.assigned': 'Checked in',
    'checkin.result.assignedTo': 'Caregiver',
    'checkin.result.at': 'Time',
    'checkin.result.done': 'Done',
    'checkin.result.viewVisit': 'View visit tab',
    'checkin.blocked.ratioCap': 'No caregiver available — every caregiver is at the maximum of 2 children.',
    'checkin.blocked.alreadyInCare': 'This child is already in care.',
    'checkin.blocked.childArchived': 'This child is archived and cannot be checked in.',
    'checkin.blocked.notFound': 'Child not found.',
    'checkin.capBlock.heading': 'No caregiver available',
    'checkin.capBlock.body': 'All caregivers are at the maximum of 2 children. Release a child or try again shortly.',
    'checkin.capBlock.reassurance': 'No child was checked in.',
    'checkin.capBlock.retry': 'Try again',
    'checkin.capBlock.back': 'Back to visit tab',
    'checkin.confirm.heading': 'Checked in',
    'checkin.confirm.since': 'in care since',

    // --- us_child_release: release to the registered mother (mother PIN/QR confirm) ---
    'release.title': 'Release child',
    'release.subtitle': 'Enter the child, then confirm with the mother’s code to release.',
    // Child context (read-only — confirm the right child before any token)
    'release.child.heading': 'Child',
    'release.child.label': 'Child ID',
    'release.child.help': 'Enter the ID of the child being picked up.',
    'release.error.childRequired': 'Enter a child ID.',
    // Mother-confirmation capture (the heart of the screen; D-1, DL-2)
    'release.confirm.heading': 'Confirm with mother',
    'release.confirm.help': 'Ask the mother to open her app and show her pickup code.',
    'release.tab.qr': 'Scan QR',
    'release.tab.pin': 'Enter PIN',
    'release.qr.label': 'QR code',
    'release.qr.help': 'Scan or paste the code from the mother’s app.',
    'release.pin.label': 'PIN',
    'release.pin.help': 'Enter the PIN from the mother’s app.',
    'release.submit': 'Release to mother',
    'release.submitting': 'Releasing…',
    'release.reassurance': 'A child is released only with the registered mother’s confirmation.',
    'release.error.tokenRequired': 'Enter the mother’s code.',
    'release.error.server': 'Something went wrong. Please try again.',
    // Confirmation-mismatch block (AC-3 / EDGE-1 / EDGE-4 — NEUTRAL, non-disclosing)
    'release.refused.heading': "Can't release this child",
    'release.refused.body':
      "This confirmation isn't valid for this child. Ask the registered mother to show her current pickup code.",
    'release.refused.retry': 'Try again',
    // Release confirmation (AC-1/AC-4 terminal success)
    'release.done.heading': 'Released',
    'release.done.at': 'Released at',
    'release.done.metering': 'Childcare charge added to the visit.',
    'release.done.another': 'Release another',
    'release.done.back': 'Today / Arrivals',
    // Already-released / concurrent-loser (EDGE-2 / EDGE-3 — neutral, not an error)
    'release.already.heading': 'Already released',
    'release.already.body': 'This child has already been released. Nothing more to do.',

    // --- us_post_charges: line-items table types + post café/retail picker ---
    'visit.tab.type.service': 'Service',
    'visit.tab.type.childcare': 'Childcare',
    'visit.tab.type.cafe': 'Café',
    'visit.tab.type.retail': 'Retail',
    'visit.tab.lineItems.loading': 'Loading charges…',
    'visit.tab.lineItems.error': "Couldn't load charges. Please try again.",
    'visit.tab.lineItems.retry': 'Try again',
    'postCharge.action': 'Post café / retail charge',
    'postCharge.panel.title': 'Post café / retail charge',
    'postCharge.search.label': 'Find an item',
    'postCharge.search.placeholder': 'Find an item',
    'postCharge.qty.label': 'Qty',
    'postCharge.lineAmount.label': 'Charge amount',
    'postCharge.submit': 'Post charge',
    'postCharge.submitting': 'Posting…',
    'postCharge.cancel': 'Cancel',
    'postCharge.loading': 'Loading items…',
    'postCharge.loadError': "Couldn't load items. Please try again.",
    'postCharge.noMatch': 'No matching active items.',
    'postCharge.empty': 'No active café or retail items. Add items in Catalog.',
    'postCharge.empty.link': 'Go to Catalog',
    'postCharge.error.visitNotOpen':
      'This visit is closed — charges can no longer be posted. Post-close corrections are refunds.',
    'postCharge.error.itemUnavailable': 'That item is no longer available.',
    'postCharge.error.server': "Couldn't post the charge. Please try again.",
    'postCharge.posted.announce': 'Charge added.',

    // --- us_close_visit: close & finalize the tab, desk mark-paid, settlement outcome ---
    'visit.tab.status.closed': 'Closed',
    // Close action + confirmation
    'closeVisit.action': 'Close visit',
    'closeVisit.inCare.chip': 'Children still in care',
    'closeVisit.confirm.title': 'Close visit and settle?',
    'closeVisit.confirm.total': 'Total to settle (VAT incl.)',
    'closeVisit.confirm.body':
      "This finalizes the tab and charges the mother's wallet once. This can't be undone — post-settlement corrections are refunds.",
    'closeVisit.confirm.submit': 'Close & settle',
    'closeVisit.confirm.submitting': 'Closing…',
    'closeVisit.confirm.cancel': 'Cancel',
    'closeVisit.error.server': "Couldn't close the visit. Please try again.",
    // Children-still-in-care blocker (§10 safety gate)
    'closeVisit.blocker.title': "Can't close — children still in care",
    'closeVisit.blocker.body': 'Release all children before closing this visit:',
    'closeVisit.blocker.nanuna': 'Nanuna',
    'closeVisit.blocker.goToRelease': 'Go to release',
    'closeVisit.blocker.back': 'Back to tab',
    // Mark-paid (desk settlement)
    'markPaid.action': 'Mark paid',
    'markPaid.submitting': 'Marking…',
    'markPaid.error.visitNotClosed': 'This visit is not closed yet — close it first.',
    'markPaid.error.server': "Couldn't mark the visit paid. Please try again.",
    // Settlement outcome
    'settlement.finalizing': 'Finalizing…',
    'settlement.settled.banner': 'Visit settled.',
    'settlement.closed.banner': 'Visit closed — to settle',

    // --- us_void_line_item: void a line item pre-settlement (reason dialog, voided row) ---
    // Per-row action + voided-row display on the canonical Visit Tab
    'void.row.action': 'Void',
    'void.row.action.aria': 'Void charge: {item}',
    'void.badge': 'Voided',
    'void.reason.prefix': 'Reason:',
    // Void confirmation dialog
    'void.dialog.title': 'Void this charge?',
    'void.dialog.item.label': 'Charge',
    'void.dialog.reason.label': 'Reason (required)',
    'void.dialog.reason.hint': 'Enter a reason to void this charge',
    'void.dialog.helper':
      'The charge stays on the tab marked voided and is excluded from the total.',
    'void.dialog.reason.required': 'A reason is required to void a charge.',
    'void.dialog.confirm': 'Void charge',
    'void.dialog.submitting': 'Voiding…',
    'void.dialog.cancel': 'Cancel',
    // Errors surfaced in the dialog
    'void.error.visitSettled': 'This visit is settled — corrections are now refunds.',
    'void.error.server': "Couldn't void the charge. Please try again.",
    // Settled-tab hint (no void offered; refund path instead)
    'void.settled.hint': 'This visit is settled — corrections are now refunds.',
    // aria-live announcement on a successful void
    'void.announce': 'Charge voided — total now',

    // ── Landing / home page (design port). Copy verbatim from the claude.ai
    //    design (app-i18n.jsx). Buttons are visual-only pending auth/booking. ──
    // nav
    'landing.nav.home': 'Home',
    'landing.nav.services': 'Services',
    'landing.nav.care': 'Childcare',
    'landing.nav.about': 'About',
    'landing.nav.contact': 'Contact',
    'landing.nav.login': 'Log in',
    'landing.nav.join': 'Get started',
    'landing.nav.menu': 'Menu',
    // hero
    'landing.hero.badge': '✿ a salon made for mamas',
    'landing.hero.t1': 'Self-care for moms.',
    'landing.hero.mark': 'Fun',
    'landing.hero.t2': 'for little ones.',
    'landing.hero.sub':
      'Hair, nails & facials in a warm, beautiful space — while our lovely on-site nanny keeps your little ones busy and giggling. Sip something nice from the bar, too.',
    'landing.hero.book': 'Coming soon',
    'landing.hero.rating': 'moms love it',
    'landing.sticker.nanny': 'nanny on-site',
    'landing.sticker.slots': 'today: 4 slots!',
    'landing.sticker.safe': 'safe & fun!',
    'landing.hero.imgAlt': 'A mother relaxing during a facial',
    // services
    'landing.services.eyebrow': 'What we offer',
    'landing.services.title': 'A little of everything lovely',
    'landing.svc.hair': 'Hair',
    'landing.svc.nails': 'Nails',
    'landing.svc.facials': 'Facials',
    'landing.svc.bar': 'Rooftop Café',
    'landing.svc.hair.b': 'Cuts, colour & blissful blowouts',
    'landing.svc.nails.b': 'Manicures, pedicures & gel',
    'landing.svc.facials.b': 'Glow, hydrate & refresh',
    'landing.svc.bar.b': 'Coffee, tea & healthy bites',
    // childcare
    'landing.care.eyebrow': 'On-site childcare',
    'landing.care.title': 'Your kiddos are in great hands',
    'landing.care.body':
      "Add each child's profile — name, age, allergies & the little things that comfort them — and our qualified nanny will have everything she needs to keep them happy while you unwind.",
    'landing.care.cta': 'Get started',
    'landing.care.imgAlt': 'Happy children in the play corner',
    // about
    'landing.about.eyebrow': 'What is Nanuna',
    'landing.about.title': 'A new kind of space, made for mothers',
    'landing.about.body':
      "NANUNA is a new kind of beauty and wellness space designed especially for mothers. Enjoy hair, nail, facial and wellness treatments while your little one is cared for by our dedicated Nanunas — trained caregivers who give each child their full attention in a safe, engaging and loving environment. Everything is connected through the Nanuna app: create your child's profile, book in seconds, watch over them via live video, and manage every payment in one place.",
    'landing.about.f1': 'Dedicated Nanunas care for your child',
    'landing.about.f2': 'Rooftop café with views over Tbilisi',
    'landing.about.f3': 'Book, track & pay — all in the app',
    'landing.about.imgAlt': 'Inside the Nanuna salon',
    'landing.about.badge': '✿ nanuna',
    // contact
    'landing.contact.eyebrow': 'Visit us',
    'landing.contact.title': 'Come say hello',
    'landing.contact.sub':
      "We'd love to welcome you and your little ones. Drop by, call, or message us.",
    'landing.c.addr.l': 'Address',
    'landing.c.addr': '14 Iakob Gogebashvili St, Tbilisi',
    'landing.c.phone.l': 'Phone',
    'landing.c.phone': '+995 595 05 56 56',
    'landing.c.ig.l': 'Instagram',
    'landing.c.ig': '@nanuna.tbilisi',
    // footer
    'landing.foot.title': 'Come to Nanuna',
    'landing.foot.sub': 'Join Nanuna and book your first visit today.',
    'landing.foot.cta': 'Create account',
    'landing.foot.copy': '© 2026 Nanuna · A salon made for mothers',
    // --- us_book_appointment: mother self-service booking (Journey J2) ---
    // Step 1 — Service browse / select
    'book.browse.title': 'Book a service',
    'book.browse.subtitle': 'Pick a treatment and book an available time.',
    'book.browse.loading': 'Loading services…',
    'book.browse.error': "Couldn't load services.",
    'book.browse.retry': 'Try again',
    'book.browse.empty': 'No services available right now.',
    'book.browse.durationHint': 'Typically {n} min — duration set when you book',
    'book.browse.vatIncl': 'VAT incl.',
    'book.browse.select': 'Select',
    // Step 2 — Slot picker
    'book.slot.title': 'Pick a time',
    'book.slot.horizonHelper': 'Book between 1 hour from now and 30 days ahead',
    'book.slot.start.label': 'Start time',
    'book.slot.provider.label': 'Provider',
    'book.slot.room.label': 'Room',
    'book.slot.provider.placeholder': 'Choose a provider',
    'book.slot.room.placeholder': 'Choose a room',
    'book.slot.loading': 'Checking availability…',
    'book.slot.error': "Couldn't check availability.",
    'book.slot.retry': 'Try again',
    'book.slot.noResources': 'No available resources for this service.',
    'book.slot.continue': 'Continue',
    'book.slot.back': 'Back',
    // Step 3 — Duration adjust
    'book.duration.title': 'How long?',
    'book.duration.hint': 'Suggested {n} min — adjust as needed',
    'book.duration.label': 'Duration (minutes)',
    'book.duration.window': 'Time: {window}',
    'book.duration.review': 'Review booking',
    'book.duration.back': 'Back',
    // Step 4 — Booking review & confirm
    'book.review.title': 'Review & confirm',
    'book.review.service': 'Service',
    'book.review.provider': 'Provider',
    'book.review.room': 'Room',
    'book.review.window': 'Time',
    'book.review.price': 'Price',
    'book.review.vatIncl': 'VAT incl.',
    'book.review.confirm': 'Confirm booking',
    'book.review.confirming': 'Confirming…',
    'book.review.edit': 'Edit',
    'book.review.error.server': "Couldn't confirm booking.",
    'book.review.retry': 'Try again',
    // Window validation (client-side, EDGE-3 / AC-4)
    'book.window.error.durationInvalid': 'Duration must be more than 0.',
    'book.window.error.leadTooSoon': 'Start must be at least 1 hour from now.',
    'book.window.error.horizonTooFar': 'You can book at most 30 days ahead.',
    // Step 5 — Booking confirmed
    'book.confirmed.title': "You're booked!",
    'book.confirmed.announce': 'Your booking is confirmed.',
    'book.confirmed.emailNote': "We'll email your confirmation.",
    'book.confirmed.viewBookings': 'View in My Bookings',
    'book.confirmed.another': 'Book another',
    // Slot-unavailable notice (AC-2 / EDGE-1 — recoverable)
    'book.unavailable.title': 'That slot was just taken',
    'book.unavailable.body':
      'Someone booked this provider or room for an overlapping time. Pick another slot — nothing was charged or booked.',
    'book.unavailable.retry': 'Pick another slot',
    'book.unavailable.inactive':
      'That resource is no longer available. Pick another slot or resource.',
    'book.unavailable.horizon':
      'The chosen time is no longer within the allowed window. Pick another slot.',
    // My Bookings list (AC-6)
    'bookings.title': 'My bookings',
    'bookings.subtitle': 'Your appointments.',
    'bookings.loading': 'Loading bookings…',
    'bookings.error': "Couldn't load your bookings.",
    'bookings.retry': 'Try again',
    'bookings.empty': "You don't have any bookings yet.",
    'bookings.book': 'Book a service',
    'bookings.status.booked': 'Booked',
    'bookings.status.in_progress': 'In progress',
    'bookings.status.done': 'Done',
    'bookings.status.cancelled': 'Cancelled',
    'bookings.status.no_show': 'No show',
    // us_cancel_reschedule: link into booking detail (J4)
    'bookings.open': 'View booking',

    // --- us_cancel_reschedule: Booking detail + cancel/reschedule/no-show (J4) ---
    // Booking detail
    'cr.detail.title': 'Booking',
    'cr.detail.loading': 'Loading booking…',
    'cr.detail.error': "Couldn't load booking.",
    'cr.detail.retry': 'Try again',
    'cr.detail.notFound': 'Booking not found.',
    'cr.detail.back': 'Back to My Bookings',
    'cr.detail.field.service': 'Service',
    'cr.detail.field.provider': 'Provider',
    'cr.detail.field.room': 'Room',
    'cr.detail.field.window': 'When',
    'cr.detail.field.status': 'Status',
    'cr.detail.field.fee': 'Cancellation fee',
    // Actions
    'cr.action.cancel': 'Cancel',
    'cr.action.reschedule': 'Reschedule',
    'cr.action.noShow': 'Mark no-show',
    'cr.action.reverseNoShow': 'Reverse no-show',
    // 24h hint on detail
    'cr.hint.free': 'Free to cancel — more than 24 hours before the appointment.',
    'cr.hint.fee': 'A flat fee applies if you cancel now — within 24 hours of the appointment.',
    // EDGE-4 — started/done booking
    'cr.locked.note': 'This booking has started or finished and is managed at the visit.',
    // Cancel confirmation dialog
    'cr.cancel.title': 'Cancel this booking?',
    'cr.cancel.body.free': "You're cancelling more than 24 hours ahead — no fee.",
    'cr.cancel.body.fee':
      'This is within 24 hours of the appointment, so a flat cancellation fee will be charged at your next settlement.',
    'cr.cancel.keep': 'Keep booking',
    'cr.cancel.confirm': 'Confirm cancellation',
    'cr.cancel.confirming': 'Cancelling…',
    'cr.cancel.error': "Couldn't cancel.",
    'cr.cancel.done': 'Booking cancelled.',
    'cr.cancel.alreadyCancelled': 'This booking is already cancelled.',
    'cr.cancel.invalidState': 'This booking has started or finished and cannot be cancelled here.',
    // Reschedule slot picker
    'cr.res.title': 'Pick a new time',
    'cr.res.horizonHelper': 'Between 1 hour from now and 30 days ahead.',
    'cr.res.start.label': 'Start time',
    'cr.res.provider.label': 'Provider',
    'cr.res.provider.keep': 'Keep the same provider',
    'cr.res.room.label': 'Room',
    'cr.res.room.keep': 'Keep the same room',
    'cr.res.duration.label': 'Duration (minutes)',
    'cr.res.loading': 'Loading availability…',
    'cr.res.error': "Couldn't load availability.",
    'cr.res.back': 'Back',
    'cr.res.confirm': 'Confirm reschedule',
    'cr.res.confirming': 'Rescheduling…',
    'cr.res.done': 'Booking rescheduled.',
    'cr.res.unavailable':
      'That slot is no longer available. Your booking is unchanged — pick another time.',
    'cr.res.horizon':
      'The chosen time is outside the allowed window (1 hour to 30 days). Pick another time.',
    'cr.res.invalidWindow': 'The end time must be after the start time.',
    'cr.res.invalidState': 'This booking can no longer be rescheduled.',
    'cr.res.serverError': "Couldn't reschedule.",
    // No-show confirmation (operator)
    'cr.noShow.title': 'Mark as no-show?',
    'cr.noShow.body':
      'The appointment time has passed without arrival. A flat fee will be recorded and charged at settlement.',
    'cr.noShow.keep': 'Cancel',
    'cr.noShow.confirm': 'Confirm no-show',
    'cr.noShow.confirming': 'Marking…',
    'cr.noShow.done': 'Marked as no-show.',
    'cr.noShow.error': "Couldn't mark no-show.",
    'cr.noShow.notPassed': 'The appointment time has not passed yet.',
    'cr.noShow.invalidState': 'This booking cannot be marked no-show.',
    // Reverse no-show (operator)
    'cr.reverse.title': 'Reverse the no-show?',
    'cr.reverse.body': 'The booking returns to Booked and the fee is cleared.',
    'cr.reverse.keep': 'Cancel',
    'cr.reverse.confirm': 'Confirm',
    'cr.reverse.confirming': 'Reversing…',
    'cr.reverse.done': 'No-show reversed; fee cleared.',
    'cr.reverse.error': "Couldn't reverse the no-show.",
    'cr.reverse.invalidState': 'Only a no-show booking can be reversed.',
    // Fee-applied notice
    'cr.fee.title': 'A fee was recorded',
    'cr.fee.body': 'A flat {fee} fee will be charged at your next settlement.',
    'cr.fee.bodyGeneric': 'A flat fee will be charged at your next settlement.',
    'cr.fee.dismiss': 'Got it',

    // --- us_walk_in_booking: reception creates an on-arrival walk-in (J3) ---
    'walkin.title': 'New walk-in',
    'walkin.subtitle': 'Create an on-arrival visit for a mother at the desk.',
    'walkin.loading': 'Loading…',
    'walkin.error': "Couldn't load.",
    'walkin.retry': 'Try again',
    // Mother
    'walkin.mother.heading': 'Mother',
    'walkin.mother.label': 'Mother ID',
    'walkin.mother.help': 'Confirm the arriving mother’s ID.',
    'walkin.mother.error.required': 'Select the mother.',
    'walkin.mother.error.invalid': 'Enter a valid ID.',
    // Service
    'walkin.service.label': 'Service',
    'walkin.service.placeholder': 'Select a service',
    'walkin.service.empty': 'No active services to book.',
    // Window
    'walkin.window.starts': 'Starts (now)',
    'walkin.duration.label': 'Duration (minutes)',
    'walkin.duration.hint': 'Suggested {n} min — adjust as needed',
    'walkin.window.error.durationInvalid': 'Duration must be positive.',
    // Provider / Room
    'walkin.provider.label': 'Provider',
    'walkin.provider.placeholder': 'Select a provider',
    'walkin.room.label': 'Room',
    'walkin.room.placeholder': 'Select a room',
    'walkin.availability.title': 'Free right now',
    'walkin.availability.free': 'Free',
    'walkin.availability.busy': 'Busy',
    'walkin.availability.noProviders':
      'No free providers right now — pick another window or wait.',
    'walkin.availability.noRooms': 'No free rooms right now — pick another window or wait.',
    // Footer actions
    'walkin.cancel': 'Cancel',
    'walkin.submit': 'Create walk-in',
    'walkin.submitting': 'Creating…',
    'walkin.submit.error': "Couldn't create walk-in.",
    // Resource-busy notice (§M+3.1 / AC-2 / EDGE-1 — recoverable)
    'walkin.busy.title': 'That resource is busy',
    'walkin.busy.body':
      'This provider or room was just booked for an overlapping time. Pick another — nothing was created.',
    'walkin.busy.retry': 'Pick another',
    // Inactive resource (EDGE-3)
    'walkin.inactive': 'That resource is no longer available. Pick another.',
    // Confirmed (D-1 — status in_progress)
    'walkin.confirmed.title': 'Walk-in created',
    'walkin.confirmed.announce': 'Walk-in created.',
    'walkin.confirmed.status': 'Status',
    'walkin.confirmed.statusInProgress': 'In progress',
    'walkin.confirmed.service': 'Service',
    'walkin.confirmed.provider': 'Provider',
    'walkin.confirmed.room': 'Room',
    'walkin.confirmed.another': 'Another walk-in',

    // --- us_nanuna_dashboard: caregiver (nanuna) app (J5) ---
    // Dashboard (AC-1 / EDGE-1)
    'caregiver.dashboard.title': 'My children in care',
    'caregiver.dashboard.subtitle': 'The children currently assigned to you.',
    'caregiver.dashboard.region': 'My children in care',
    'caregiver.dashboard.loading': 'Loading…',
    'caregiver.dashboard.error': "Couldn't load your children.",
    'caregiver.dashboard.retry': 'Try again',
    'caregiver.dashboard.inCareSince': 'In care since {time}',
    'caregiver.dashboard.age': '{n} yrs',
    // Empty state (EDGE-1)
    'caregiver.empty.heading': 'No children in your care right now',
    'caregiver.empty.body':
      "When a child is checked in and assigned to you, they'll appear here.",
    // Safety badges (§4 — icon + text, never colour alone)
    'caregiver.badge.allergy': 'Allergy',
    'caregiver.badge.medical': 'Medical',
    'caregiver.badge.specialNeeds': 'Special needs',
    // Care card (AC-2)
    'caregiver.card.region': 'Child care card',
    'caregiver.card.loading': 'Loading…',
    'caregiver.card.error': "Couldn't load this child.",
    'caregiver.card.retry': 'Try again',
    'caregiver.card.back': 'Back',
    'caregiver.card.allergies': 'Allergies',
    'caregiver.card.medicalNotes': 'Medical notes',
    'caregiver.card.specialNeeds': 'Special needs',
    'caregiver.card.preferences': 'Preferences',
    'caregiver.card.allergies.none': 'No allergies recorded',
    'caregiver.card.medicalNotes.none': 'No medical notes',
    'caregiver.card.specialNeeds.none': 'No special needs recorded',
    'caregiver.card.preferences.none': 'No preferences recorded',
    // Not (or no longer) her child — EDGE-2 / EDGE-3 (calm, no data)
    'caregiver.card.notYours.heading': 'This child is no longer in your care',
    'caregiver.card.notYours.body':
      "You don't have access to this child. Return to your dashboard.",
    'caregiver.card.notYours.back': 'Back to dashboard',
    // Log activity (AC-4)
    'caregiver.activity.title': 'Log activity',
    'caregiver.activity.label': 'Note',
    'caregiver.activity.placeholder': 'Add a note (e.g. fed, napped, played)',
    'caregiver.activity.save': 'Save',
    'caregiver.activity.saving': 'Saving…',
    'caregiver.activity.saved': 'Activity saved',
    'caregiver.activity.error.empty': 'Add a note before saving',
    'caregiver.activity.error.server': "Couldn't save. Please try again.",
    // Recent entries feed
    'caregiver.activity.recent.heading': 'Recent activity',
    'caregiver.activity.recent.empty': 'No activity logged yet',
  },
} as const satisfies Record<Locale, Record<string, string>>;

/** Every message key (derived from the primary locale's catalog). */
export type MessageKey = keyof (typeof messages)['ka'];
