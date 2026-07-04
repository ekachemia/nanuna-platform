import type { ReminderPayload } from '../dto/booking-notification.dto.js';

/**
 * Bilingual (Georgian primary + English) booking email templates for
 * us_booking_confirmation_email — the confirmation and the 2h-before reminder.
 *
 * Rendered as plain HTML + a plain-text alternative (multipart) by pure functions
 * — no React in the backend service (tech.md lists React Email as the templating
 * option; the mechanical requirement is a rendered bilingual template + plain-text
 * multipart, satisfied here without pulling React into services/api). The receipt
 * story reuses this render seam.
 *
 * room_name may be absent — the room row/line is omitted, not blanked (AC-1, UX).
 * No money is rendered (that is the receipt story). No tokens/PII beyond the
 * mother's own booking details.
 */

export interface BookingEmailInput {
  serviceName: string;
  providerName: string;
  roomName: string | null;
  startAt: string; // ISO
  endAt: string; // ISO
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Format a UTC ISO window as a human date + time range (locale-neutral, tz-safe). */
function formatWindow(startAtIso: string, endAtIso: string): { date: string; time: string } {
  const start = new Date(startAtIso);
  const end = new Date(endAtIso);
  const date = start.toISOString().slice(0, 10); // YYYY-MM-DD
  const hhmm = (d: Date) => d.toISOString().slice(11, 16); // HH:MM (UTC)
  return { date, time: `${hhmm(start)}–${hhmm(end)} UTC` };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function detailRows(input: BookingEmailInput): {
  ka: Array<[string, string]>;
  en: Array<[string, string]>;
} {
  const { date, time } = formatWindow(input.startAt, input.endAt);
  const ka: Array<[string, string]> = [
    ['სერვისი', input.serviceName],
    ['სპეციალისტი', input.providerName],
  ];
  const en: Array<[string, string]> = [
    ['Service', input.serviceName],
    ['Specialist', input.providerName],
  ];
  if (input.roomName) {
    ka.push(['ოთახი', input.roomName]);
    en.push(['Room', input.roomName]);
  }
  ka.push(['თარიღი', date], ['დრო', time]);
  en.push(['Date', date], ['Time', time]);
  return { ka, en };
}

function renderHtml(headingKa: string, headingEn: string, input: BookingEmailInput): string {
  const { ka, en } = detailRows(input);
  const row = ([label, value]: [string, string]) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#555">${escapeHtml(label)}</td><td style="padding:4px 0"><strong>${escapeHtml(value)}</strong></td></tr>`;
  return [
    '<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#222">',
    `<h2>${escapeHtml(headingKa)}</h2>`,
    `<table>${ka.map(row).join('')}</table>`,
    '<hr/>',
    `<h2>${escapeHtml(headingEn)}</h2>`,
    `<table>${en.map(row).join('')}</table>`,
    '</body></html>',
  ].join('');
}

function renderText(headingKa: string, headingEn: string, input: BookingEmailInput): string {
  const { ka, en } = detailRows(input);
  const block = (heading: string, rows: Array<[string, string]>) =>
    [heading, ...rows.map(([l, v]) => `${l}: ${v}`)].join('\n');
  return `${block(headingKa, ka)}\n\n${block(headingEn, en)}\n`;
}

/** AC-1 — the booking confirmation email (sent on scheduling.booking.created). */
export function renderBookingConfirmation(input: BookingEmailInput): RenderedEmail {
  const headingKa = 'თქვენი ჯავშანი დადასტურებულია';
  const headingEn = 'Your booking is confirmed';
  return {
    subject: `${headingKa} · ${headingEn}`,
    html: renderHtml(headingKa, headingEn, input),
    text: renderText(headingKa, headingEn, input),
  };
}

/** AC-2 — the 2-hour-before reminder email (sent by the cron worker). */
export function renderBookingReminder(input: BookingEmailInput): RenderedEmail {
  const headingKa = 'შეხსენება: თქვენი ვიზიტი 2 საათში';
  const headingEn = 'Reminder: your appointment is in 2 hours';
  return {
    subject: `${headingKa} · ${headingEn}`,
    html: renderHtml(headingKa, headingEn, input),
    text: renderText(headingKa, headingEn, input),
  };
}

/** Build a template input from a persisted reminder payload. */
export function reminderInputFromPayload(payload: ReminderPayload): BookingEmailInput {
  return {
    serviceName: payload.serviceName,
    providerName: payload.providerName,
    roomName: payload.roomName,
    startAt: payload.startAt,
    endAt: payload.endAt,
  };
}
