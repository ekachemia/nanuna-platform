"use client";

import { Button } from "../components/button";
import { Arrow } from "../components/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useT } from "../../lib/i18n/locale-context";
import type { MessageKey } from "../../lib/i18n";
import {
  ApiError, createBooking, getEmployees, getSalon, getSlots, sendOtp, type Pair,
} from "../../lib/mysalon/client";
import {
  normalizeEmployees, normalizeSalon, normalizeSlots, ymd,
  type Salon, type Specialist,
} from "../../lib/mysalon/model";

type Step = 1 | 2 | 3 | 4;
const PHONE = "+995 595 05 56 56";

function fill(s: string, vars: Record<string, string | number>) {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}

const PHOTO: Record<Step, { src: string; pos: string }> = {
  1: { src: "/photos/pedicure-lounge.jpg", pos: "50% 45%" },
  2: { src: "/photos/terrace-view.jpg", pos: "50% 50%" },
  3: { src: "/photos/kids-play.jpg", pos: "50% 38%" },
  4: { src: "/photos/terrace-view.jpg", pos: "50% 50%" },
};

function Flower({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="bf-flower">
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <ellipse key={a} cx="12" cy="6.2" rx="3.1" ry="5" transform={`rotate(${a} 12 12)`} fill="#C87964" />
      ))}
      <circle cx="12" cy="12" r="2.6" fill="#FAF7F2" />
    </svg>
  );
}

function pad(n: number) { return String(n).padStart(2, "0"); }

export default function Booking() {
  const t = useT();
  const locale = useLocale();

  const [salon, setSalon] = useState<Salon | null>(null);
  const [raw, setRaw] = useState<unknown>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadDetail, setLoadDetail] = useState("");
  const [debug, setDebug] = useState(false);

  const [step, setStep] = useState<Step>(1);
  const [branchId, setBranchId] = useState<number | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [specs, setSpecs] = useState<Record<number, Specialist[]>>({});
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [date, setDate] = useState(() => ymd(new Date()));
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [pay, setPay] = useState("cash");
  const [agree, setAgree] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const idemKey = useRef("");

  useEffect(() => { setDebug(new URLSearchParams(window.location.search).has("debug")); }, []);

  // Load the salon once; normalise again when the language changes.
  useEffect(() => {
    getSalon().then(setRaw).catch((e) => {
      setLoadError(true);
      setLoadDetail(e instanceof ApiError ? `status ${e.status} · code ${e.code} · ${e.message}` : String(e));
    });
  }, []);
  useEffect(() => {
    if (raw === null) return;
    const s = normalizeSalon(raw, locale);
    setSalon(s);
    setBranchId((cur) => cur ?? s.branches[0]?.id ?? null);
    setPay((cur) => (s.payments.includes(cur) ? cur : s.payments[0] ?? "cash"));
  }, [raw, locale]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const branch = salon?.branches.find((b) => b.id === branchId) ?? null;
  const services = useMemo(() => branch?.services ?? [], [branch]);
  const selected = useMemo(() => services.filter((s) => picked.includes(s.id)), [services, picked]);
  const total = selected.reduce((a, s) => a + (s.price ?? 0), 0);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; }), []);
  const fmt = useCallback((d: Date, o: Intl.DateTimeFormatOptions) => {
    if (locale !== "ka") return d.toLocaleDateString("en-GB", o);
    // Georgian names written out here so they never depend on the browser's language data.
    const wdLong = ["კვირა", "ორშაბათი", "სამშაბათი", "ოთხშაბათი", "ხუთშაბათი", "პარასკევი", "შაბათი"];
    const wdShort = ["კვი", "ორშ", "სამ", "ოთხ", "ხუთ", "პარ", "შაბ"];
    const moLong = ["იანვარი", "თებერვალი", "მარტი", "აპრილი", "მაისი", "ივნისი", "ივლისი", "აგვისტო", "სექტემბერი", "ოქტომბერი", "ნოემბერი", "დეკემბერი"];
    const moShort = ["იან", "თებ", "მარ", "აპრ", "მაი", "ივნ", "ივლ", "აგვ", "სექ", "ოქტ", "ნოე", "დეკ"];
    const parts: string[] = [];
    if (o.weekday) parts.push((o.weekday === "long" ? wdLong : wdShort)[d.getDay()] as string);
    const dm: string[] = [];
    if (o.day) dm.push(String(d.getDate()));
    if (o.month) dm.push((o.month === "long" ? moLong : moShort)[d.getMonth()] as string);
    if (dm.length) parts.push(dm.join(" "));
    return parts.join(o.weekday && o.weekday === "long" ? ", " : " ");
  }, [locale]);

  const errText = useCallback((e: unknown): string => {
    if (!(e instanceof ApiError)) return t("book.err.generic");
    if (e.code === "network") return t("book.err.network");
    if (e.code === "rate_limited" || e.code === "too_many_attempts") return t("book.err.rate");
    if (e.code === "otp_daily_limit") return t("book.err.otpLimit");
    if (e.status === 422) {
      if (e.fields.otp_code) return t("book.err.code");
      if (e.fields.time || e.fields.items) return t("book.err.taken");
      return t("book.err.fix");
    }
    return t("book.err.generic");
  }, [t]);

  // Step 1 -> 2: load specialists for each chosen service.
  async function goToStep2() {
    if (!branch || !selected.length) return;
    setBusy(true); setError("");
    try {
      const entries = await Promise.all(selected.map(async (s) => {
        const list = normalizeEmployees(await getEmployees(branch.id, [s.id]), locale);
        return [s.id, list] as const;
      }));
      const map: Record<number, Specialist[]> = {};
      const sel: Record<number, number> = {};
      for (const [id, list] of entries) {
        map[id] = list;
        const keep = chosen[id];
        if (list.length === 1 && list[0]) sel[id] = list[0].id;
        else if (keep && list.some((x) => x.id === keep)) sel[id] = keep;
      }
      setSpecs(map); setChosen(sel); setTime(""); setSlots(null); setStep(2);
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }

  const pairs: Pair[] | null = useMemo(() => {
    if (!selected.length || !selected.every((s) => chosen[s.id])) return null;
    return selected.map((s) => ({ service_id: s.id, employee_id: chosen[s.id] as number }));
  }, [selected, chosen]);
  // A plain-text fingerprint of the choice, so the effect below only re-runs when it really changes.
  const pairsKey = pairs ? JSON.stringify(pairs) : "";

  // Load free times when specialists or date change.
  useEffect(() => {
    if (step !== 2 || !pairsKey) { setSlots(null); return; }
    let live = true;
    setSlots(null); setTime(""); setError("");
    getSlots(date, JSON.parse(pairsKey) as Pair[]).then((r) => { if (live) setSlots(normalizeSlots(r)); })
      .catch((e) => { if (live) { setSlots([]); setError(errText(e)); } });
    return () => { live = false; };
  }, [step, date, pairsKey, errText]);

  async function onSendCode() {
    if (phone.replace(/\D/g, "").length < 9) { setError(t("book.err.phone")); return; }
    setBusy(true); setError("");
    try {
      await sendOtp("+995" + phone.replace(/\D/g, "").replace(/^995/, ""));
      setCodeSent(true); setCooldown(60);
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }

  async function onConfirm() {
    if (!branch || !pairs) return;
    setBusy(true); setError("");
    if (!idemKey.current) idemKey.current = `nanuna-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      const r = await createBooking({
        branch_id: branch.id, items: pairs, date, time,
        full_name: name.trim(), phone: "+995" + phone.replace(/\D/g, "").replace(/^995/, ""),
        otp_code: code.trim(), notes: note.trim() || undefined, payment_method: pay, sms_locale: locale,
      }, idemKey.current);
      setResult((r.booking ?? {}) as Record<string, unknown>);
      setStep(4);
    } catch (e) {
      // Wrong code etc.: allow a fresh attempt with a new key (the server did not book).
      if (e instanceof ApiError && e.status !== 0) idemKey.current = "";
      setError(errText(e));
    }
    setBusy(false);
  }

  const canStep2 = pairs !== null && time !== "";
  const canConfirm = name.trim().length > 1 && code.trim().length >= 4 && agree && !busy;

  const [weekPage, setWeekPage] = useState(0);
  const [noteOpen, setNoteOpen] = useState(false);
  const week = days.slice(weekPage * 7, weekPage * 7 + 7);
  const minutes = selected.reduce((a, s) => a + (s.minutes ?? 0), 0);
  const dur = (m: number) => {
    const h = Math.floor(m / 60), r = m % 60;
    if (locale === "ka") return [h ? `${h} სთ` : "", r ? `${r} წთ` : ""].filter(Boolean).join(" ");
    return [h ? `${h} h` : "", r ? `${r} min` : ""].filter(Boolean).join(" ");
  };
  const whoOf = (id: number) => specs[id]?.find((x) => x.id === chosen[id])?.name;
  const whenText = time ? `${fmt(new Date(date + "T12:00:00"), { weekday: "long", day: "numeric", month: "long" })} · ${time}` : "";
  const payText = salon && salon.payments.length === 1 && salon.payments[0] === "cash" ? t("book.payNote.cash") : t("book.payNote");
  const payName = ["cash", "card", "transfer"].includes(pay) ? t(`book.pay.${pay}` as MessageKey) : pay;
  const phoneFull = "+995 " + phone.replace(/\D/g, "").replace(/^995/, "");
  const names = [1, 2, 3, 4].map((n) => t(`book.stepName.${n}` as MessageKey));

  function addToCalendar() {
    const [h, m] = time.split(":").map(Number);
    const start = new Date(`${date}T${pad(h ?? 0)}:${pad(m ?? 0)}:00`);
    const end = new Date(start.getTime() + (minutes || 60) * 60000);
    const f = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nanuna//Booking//EN", "BEGIN:VEVENT",
      `UID:${String(result?.id ?? Date.now())}@nanuna.ge`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
      `SUMMARY:Nanuna · ${selected.map((x) => x.name).join(", ")}`, `LOCATION:${t("book.done.address")}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    a.download = "nanuna-booking.ics";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const err = error ? <p className="bf-error" role="alert">{error}</p> : null;
  const photo = PHOTO[step];

  const ticket = (
    <div className="bf-ticket">
      <span className="bf-stamp"><Flower size={30} /></span>
      <div className="bf-ticket-top">
        <div className="bf-eyebrow">{t("book.summary")}</div>
        {step === 4 && result ? (
          <>
            {result.id !== undefined && <div className="bf-row"><span>{t("book.done.number")}</span><b>#{String(result.id)}</b></div>}
            <div className="bf-row"><span>{t("book.done.when")}</span><b>{whenText}</b></div>
            {selected.map((s) => <div className="bf-row" key={s.id}><span>{s.name}</span><b>{whoOf(s.id)}</b></div>)}
            <div className="bf-row"><span>{t("book.pay")}</span><b>{payName}</b></div>
          </>
        ) : selected.length === 0 ? <p className="bf-empty">{t("book.summaryEmpty")}</p> : (
          <>
            {selected.map((s) => (
              <div className="bf-line" key={s.id}>
                <span>{s.name}<small>{[step > 1 ? whoOf(s.id) : "", s.minutes !== null ? fill(t("book.min"), { n: s.minutes }) : ""].filter(Boolean).join(" · ")}</small></span>
                {s.price !== null && <i>₾{s.price}</i>}
              </div>
            ))}
            {whenText && <div className="bf-when"><span />{whenText}</div>}
          </>
        )}
      </div>
      {step < 4 && selected.length > 0 && (
        <>
          <div className="bf-perf" aria-hidden="true"><i /><i /></div>
          <div className="bf-ticket-bot">
            <div className="bf-total"><span>{t("book.totalLabel")}{minutes ? ` · ${dur(minutes)}` : ""}</span><b>₾{total}</b></div>
            <div className="bf-paynote">{payText}</div>
          </div>
        </>
      )}
    </div>
  );

  const barSum = step < 4 && selected.length > 0 ? (
    <div className="bf-barsum">
      <span>{whenText || [fill(t("book.selected"), { n: selected.length }), minutes ? dur(minutes) : ""].filter(Boolean).join(" · ")}</span>
      <b>₾{total}</b>
    </div>
  ) : null;

  return (
    <main id="top" className="bf">
      <div className="bf-grid">
        <div className="bf-left">
          <span className="bf-sun" aria-hidden="true" />
          <div className="bf-left-in">
            <div className="bf-arch">
              <span className="bf-ring" aria-hidden="true" />
              <div className="bf-arch-in"><img key={photo.src} src={photo.src} alt="" style={{ objectPosition: photo.pos }} /></div>
            </div>
            {ticket}
          </div>
        </div>

        <div className="bf-right">
          <div className="bf-body">
            <div className="bf-head">
              <div className="bf-prog" role="img" aria-label={fill(t("book.step"), { n: step })}>
                {[1, 2, 3, 4].map((n) => <i key={n} className={n <= step ? "on" : ""} />)}
              </div>
              <span className="bf-prog-l"><b>{pad(step)}</b> / 04 · {names[step - 1]}</span>
            </div>

            {step === 1 && (
              <section>
                <h1>{t("book.s1.title")}</h1>
                {!salon && !loadError && <p>{t("book.loading")}</p>}
                {(loadError || (salon && services.length === 0)) && (
                  <p>{t("book.empty")} <a href={`tel:${PHONE.replace(/\s/g, "")}`}><b>{PHONE}</b></a></p>
                )}
                {salon && salon.branches.length > 1 && (
                  <label className="bf-field">{t("book.branch")}
                    <select value={branchId ?? ""} onChange={(e) => { setBranchId(Number(e.target.value)); setPicked([]); }}>
                      {salon.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </label>
                )}
                <div className="bf-list">
                  {services.map((s) => (
                    <label key={s.id} className={"bf-svc" + (picked.includes(s.id) ? " on" : "")}>
                      <input type="checkbox" checked={picked.includes(s.id)}
                        onChange={() => setPicked((p) => p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id])} />
                      <span className="bf-mark" aria-hidden="true">{picked.includes(s.id) ? <Flower /> : <i />}</span>
                      <span className="bf-svc-name">{s.name}</span>
                      {s.minutes !== null && <small>{fill(t("book.min"), { n: s.minutes })}</small>}
                      {s.price !== null && <em>₾{s.price}</em>}
                    </label>
                  ))}
                </div>
                {err}
              </section>
            )}

            {step === 2 && (
              <section>
                <h1>{t("book.s2.title")}</h1>
                <div className="bf-who">
                  {selected.map((s) => (
                    <div key={s.id} className="bf-who-row">
                      <span>{s.name}</span>
                      <div>
                        {(specs[s.id] ?? []).map((sp) => (
                          <button key={sp.id} type="button" className={chosen[s.id] === sp.id ? "on" : ""} aria-pressed={chosen[s.id] === sp.id}
                            onClick={() => setChosen((c) => ({ ...c, [s.id]: sp.id }))}>{sp.name}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {selected.length > 1 && <p className="bf-hint">{t("book.sameTime")}</p>}
                </div>
                <div className="bf-month">
                  <span>{fmt(new Date(date + "T12:00:00"), { month: "long" })} <small>{new Date(date + "T12:00:00").getFullYear()}</small></span>
                  <span className="bf-arrows">
                    <button type="button" aria-label={t("book.back")} disabled={weekPage === 0} onClick={() => setWeekPage(0)}><Arrow className="back" /></button>
                    <button type="button" aria-label={t("book.continue")} disabled={weekPage === 1} onClick={() => setWeekPage(1)}><Arrow /></button>
                  </span>
                </div>
                <div className="bf-days">
                  {week.map((d) => (
                    <button key={ymd(d)} type="button" className={ymd(d) === date ? "on" : ""} aria-pressed={ymd(d) === date} onClick={() => setDate(ymd(d))}>
                      <small>{fmt(d, { weekday: "short" })}</small><b>{d.getDate()}</b>
                    </button>
                  ))}
                </div>
                {!pairs && <p className="bf-hint">{t("book.pickSpec")}</p>}
                {pairs && slots === null && <p className="bf-hint">{t("book.loading")}</p>}
                {pairs && slots && slots.length === 0 && !error && <p className="bf-hint">{t("book.noTimes")}</p>}
                <div className="bf-times">
                  {(slots ?? []).map((s) => (
                    <button key={s} type="button" className={s === time ? "on" : ""} aria-pressed={s === time} onClick={() => setTime(s)}>{s}</button>
                  ))}
                </div>
                {err}
              </section>
            )}

            {step === 3 && (
              <section>
                <h1>{t("book.s3.title")}</h1>
                <label className="bf-f">{t("book.name")}
                  <input value={name} maxLength={255} autoComplete="name" onChange={(e) => setName(e.target.value)} />
                </label>
                <div className="bf-f">
                  <label htmlFor="bf-phone">{t("book.phone")}</label>
                  <div className="bf-phone">
                    <div className="bf-underline"><span>+995</span>
                      <input id="bf-phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="5xx xxx xxx"
                        value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
                    <button type="button" className="bf-linkbtn" disabled={busy || cooldown > 0} onClick={onSendCode}>
                      {codeSent ? (cooldown > 0 ? fill(t("book.resend"), { s: cooldown }) : t("book.resendNow")) : t("book.sendCode")}
                    </button>
                  </div>
                  {codeSent && <small>{t("book.codeSent")}</small>}
                </div>
                <label className="bf-f">{t("book.code")}
                  <input className="bf-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                    value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                </label>
                {noteOpen ? (
                  <label className="bf-f">{t("book.note")}
                    <textarea rows={2} maxLength={500} placeholder={t("book.notePh")} value={note} onChange={(e) => setNote(e.target.value)} />
                    <small className="bf-between"><span>{t("book.noteHint")}</span><span>{note.length} / 500</span></small>
                  </label>
                ) : <button type="button" className="bf-linkbtn start" onClick={() => setNoteOpen(true)}>{t("book.noteAdd")}</button>}
                {salon && salon.payments.length > 1 && (
                  <div className="bf-f">
                    <span>{t("book.pay")}</span>
                    <div className="bf-pay">
                      {salon.payments.map((m) => (
                        <button key={m} type="button" className={m === pay ? "on" : ""} aria-pressed={m === pay} onClick={() => setPay(m)}>
                          {["cash", "card", "transfer"].includes(m) ? t(`book.pay.${m}` as MessageKey) : m}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <label className="bf-agree">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  <span>{t("book.consent")}</span>
                </label>
                {err}
              </section>
            )}

            {step === 4 && result && (
              <section className="bf-done">
                <Flower size={48} />
                <h1>{fill(t("book.done.title"), { name: name.trim().split(/\s+/)[0] ?? "" })}</h1>
                <p>{fill(t("book.done.sub"), { phone: phoneFull })}</p>
                <div className="bf-info"><b>{t("book.done.address")}</b><span>{t("book.done.arrive")}</span></div>
                <div className="bf-info"><h2>{t("book.done.change.title")}</h2>
                  <span>{t("book.done.change.body")} <a href={`tel:${PHONE.replace(/\s/g, "")}`}><b>{PHONE}</b></a></span></div>
              </section>
            )}
          </div>

          <div className="bf-bar">
            {barSum}
            {step === 1 && <div className="bf-actions"><span /><button className="b b-main" disabled={!selected.length || busy} onClick={goToStep2}><span>{t("book.continue")}</span><Arrow className="b-arr" /></button></div>}
            {step === 2 && (
              <div className="bf-actions">
                <button type="button" className="bf-back" onClick={() => { setError(""); setStep(1); }}><Arrow className="back" />{t("book.back")}</button>
                <button className="b b-main" disabled={!canStep2} onClick={() => { setError(""); setStep(3); }}><span>{t("book.continue")}</span><Arrow className="b-arr" /></button>
              </div>
            )}
            {step === 3 && (
              <div className="bf-actions">
                <button type="button" className="bf-back" onClick={() => { setError(""); setStep(2); }}><Arrow className="back" />{t("book.back")}</button>
                <button className="b b-main" disabled={!canConfirm} onClick={onConfirm}><span>{busy ? t("book.sending") : t("book.confirm")}</span>{!busy && <Arrow className="b-arr" />}</button>
              </div>
            )}
            {step === 4 && (
              <div className="bf-actions">
                <Button variant="link" arrow="back" href="/">{t("book.done.home")}</Button>
                <button className="b b-main" onClick={addToCalendar}><span>{t("book.done.calendar")}</span></button>
              </div>
            )}
          </div>
        </div>
      </div>

      {debug && (
        <details open className="bf-debug">
          <summary>debug: raw salon answer</summary>
          {loadDetail && <p><b>Error:</b> {loadDetail}</p>}
          <pre>{JSON.stringify(raw, null, 2)}</pre>
        </details>
      )}
    </main>
  );
}
