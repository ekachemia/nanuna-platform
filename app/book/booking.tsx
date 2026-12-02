"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useSetLocale, useT } from "../../lib/i18n/locale-context";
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

export default function Booking() {
  const t = useT();
  const locale = useLocale();
  const setLocale = useSetLocale();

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

  const progress = (
    <ol className="bk-steps" aria-label={fill(t("book.step"), { n: step })}>
      {([1, 2, 3, 4] as const).map((n) => (
        <li key={n} className={n < step || step === 4 ? "done" : n === step ? "now" : ""} aria-current={n === step ? "step" : undefined}>
          <i>{n < step || step === 4 ? "✓" : n}</i><span>{t(`book.stepName.${n}` as MessageKey)}</span>
        </li>
      ))}
    </ol>
  );
  const aside = step < 4 ? (
    <aside className="bk-aside">
      <h2>{t("book.summary")}</h2>
      {selected.length === 0 ? <p>{t("book.summaryEmpty")}</p> : (
        <>
          <ul>
            {selected.map((s) => {
              const who = specs[s.id]?.find((x) => x.id === chosen[s.id])?.name;
              return (
                <li key={s.id}>
                  <span>{s.name}{who && step > 1 ? <small>{who}</small> : null}</span>
                  {s.price !== null && <b>₾ {s.price}</b>}
                </li>
              );
            })}
          </ul>
          {step > 1 && time && <div className="bk-aside-when">{fmt(new Date(date + "T12:00:00"), { weekday: "long", day: "numeric", month: "long" })} · {time}</div>}
          <div className="bk-aside-total">{fill(t("book.total"), { p: total })}</div>
        </>
      )}
      <div className="bk-aside-call">{t("book.callUs")} <a href={`tel:${PHONE.replace(/\s/g, "")}`}>{PHONE}</a></div>
    </aside>
  ) : null;
  const err = error ? <p className="bk-error" role="alert">{error}</p> : null;

  return (
    <div className="bk">
      <main className="bk-wrap">
        <header className="bk-head">
          <Link href="/" className="bk-logo">Nanuna<span>.</span></Link>
          <Link href="/" className="bk-home">{t("book.home")}</Link>
          <div className="bk-lang">
            <button className={locale === "ka" ? "on" : ""} onClick={() => setLocale("ka")}>ქარ</button>
            <button className={locale === "en" ? "on" : ""} onClick={() => setLocale("en")}>EN</button>
          </div>
        </header>

        {progress}

        <div className="bk-grid"><div className="bk-main">
        {step === 1 && (
          <section>
            <h1>{t("book.s1.title")}</h1>
            <p className="bk-sub">{t("book.s1.sub")}</p>
            {!salon && !loadError && <p>{t("book.loading")}</p>}
            {(loadError || (salon && services.length === 0)) && (
              <p>{t("book.empty")} <a href={`tel:${PHONE.replace(/\s/g, "")}`}><b>{PHONE}</b></a></p>
            )}
            {salon && salon.branches.length > 1 && (
              <label className="bk-field">{t("book.branch")}
                <select value={branchId ?? ""} onChange={(e) => { setBranchId(Number(e.target.value)); setPicked([]); }}>
                  {salon.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
            )}
            <div className="bk-list">
              {services.map((s) => (
                <label key={s.id} className={"bk-card" + (picked.includes(s.id) ? " on" : "")}>
                  <input type="checkbox" checked={picked.includes(s.id)}
                    onChange={() => setPicked((p) => p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id])} />
                  <span className="bk-card-body">
                    <b>{s.name}</b>
                    <small>
                      {s.minutes !== null && fill(t("book.min"), { n: s.minutes })}
                      {s.minutes !== null && s.price !== null && " · "}
                      {s.price !== null && <em>₾ {s.price}</em>}
                    </small>
                  </span>
                </label>
              ))}
            </div>
            {err}
            <div className="bk-bar">
              <div className="bk-sum"><span>{fill(t("book.selected"), { n: selected.length })}</span>
                <b>{fill(t("book.total"), { p: total })}</b></div>
              <button className="bk-primary" disabled={!selected.length || busy} onClick={goToStep2}>{t("book.continue")}</button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section>
            <h1>{t("book.s2.title")}</h1>
            {selected.length > 1 && <p className="bk-sub">{t("book.sameTime")}</p>}
            {selected.map((s) => (
              <label key={s.id} className="bk-field">{s.name}
                <select value={chosen[s.id] ?? ""} onChange={(e) => setChosen((c) => ({ ...c, [s.id]: Number(e.target.value) }))}>
                  <option value="" disabled>{t("book.anyone")}</option>
                  {(specs[s.id] ?? []).map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
                </select>
              </label>
            ))}
            <div className="bk-label">{t("book.date")}</div>
            <div className="bk-days">
              {days.map((d) => (
                <button key={ymd(d)} className={ymd(d) === date ? "on" : ""} onClick={() => setDate(ymd(d))}>
                  <small>{fmt(d, { weekday: "short" })}</small><b>{d.getDate()}</b>
                </button>
              ))}
            </div>
            <div className="bk-label">{t("book.times")}</div>
            {!pairs && <p className="bk-sub">{t("book.pickSpec")}</p>}
            {pairs && slots === null && <p>{t("book.loading")}</p>}
            {pairs && slots && slots.length === 0 && !error && <p>{t("book.noTimes")}</p>}
            <div className="bk-times">
              {(slots ?? []).map((s) => (
                <button key={s} className={s === time ? "on" : ""} onClick={() => setTime(s)}>{s}</button>
              ))}
            </div>
            {err}
            <div className="bk-bar row">
              <button className="bk-ghost" onClick={() => { setError(""); setStep(1); }}>{t("book.back")}</button>
              <button className="bk-primary" disabled={!canStep2} onClick={() => { setError(""); setStep(3); }}>{t("book.continue")}</button>
            </div>
          </section>
        )}

        {step === 3 && (
          <section>
            <h1>{t("book.s3.title")}</h1>
            <label className="bk-field">{t("book.name")}
              <input value={name} maxLength={255} autoComplete="name" placeholder={t("book.namePh")} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="bk-field">
              <label htmlFor="bk-phone">{t("book.phone")}</label>
              <div className="bk-phone">
                <span className="bk-prefix">+995</span>
                <input id="bk-phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="5xx xxx xxx"
                  value={phone} onChange={(e) => setPhone(e.target.value)} />
                <button className="bk-ghost small" disabled={busy || cooldown > 0} onClick={onSendCode}>
                  {codeSent ? (cooldown > 0 ? fill(t("book.resend"), { s: cooldown }) : t("book.resendNow")) : t("book.sendCode")}
                </button>
              </div>
              {codeSent && <small>{t("book.codeSent")}</small>}
            </div>
            <label className="bk-field">{t("book.code")}
              <input className="bk-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            </label>
            <label className="bk-field">{t("book.note")}
              <textarea rows={3} maxLength={500} placeholder={t("book.notePh")} value={note} onChange={(e) => setNote(e.target.value)} />
              <small className="bk-between"><span>{t("book.noteHint")}</span><span>{note.length} / 500</span></small>
            </label>
            {salon && salon.payments.length > 1 && (
              <div className="bk-field">
                <div className="bk-label">{t("book.pay")}</div>
                <div className="bk-pay">
                  {salon.payments.map((m) => (
                    <button key={m} className={m === pay ? "on" : ""} onClick={() => setPay(m)}>
                      {t(`book.pay.${m}` as MessageKey) !== undefined && ["cash", "card", "transfer"].includes(m) ? t(`book.pay.${m}` as MessageKey) : m}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="bk-agree">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>{t("book.consent")}</span>
            </label>
            {err}
            <div className="bk-bar row">
              <button className="bk-ghost" onClick={() => { setError(""); setStep(2); }}>{t("book.back")}</button>
              <button className="bk-primary" disabled={!canConfirm} onClick={onConfirm}>{busy ? t("book.sending") : t("book.confirm")}</button>
            </div>
          </section>
        )}

        {step === 4 && result && (
          <section className="bk-done">
            <div className="bk-check" aria-hidden="true">✓</div>
            <h1>{t("book.done.title")}</h1>
            <p className="bk-sub">{t("book.done.sub")}</p>
            <div className="bk-receipt">
              {result.id !== undefined && <div><span>{t("book.done.number")}</span><b>#{String(result.id)}</b></div>}
              <div><span>{t("book.done.when")}</span>
                <b>{fmt(new Date(date + "T12:00:00"), { weekday: "short", day: "numeric", month: "short" })} · {time}</b></div>
              {selected.map((s) => (
                <div key={s.id}><span>{s.name}</span>
                  <b>{specs[s.id]?.find((x) => x.id === chosen[s.id])?.name}</b></div>
              ))}
              <div><span>{t("book.done.pay")}</span><b>{["cash", "card", "transfer"].includes(pay) ? t(`book.pay.${pay}` as MessageKey) : pay}</b></div>
            </div>
            <div className="bk-change">
              <h2>{t("book.done.change.title")}</h2>
              <p>{t("book.done.change.body")}</p>
              <a className="bk-primary" href={`tel:${PHONE.replace(/\s/g, "")}`}>{fill(t("book.done.call"), { phone: PHONE })}</a>
            </div>
            <Link href="/" className="bk-ghost wide">{t("book.done.home")}</Link>
          </section>
        )}

        </div>{aside}</div>

        {debug && (
          <details open className="bk-debug">
            <summary>debug: raw salon answer</summary>
            {loadDetail && <p><b>Error:</b> {loadDetail}</p>}
            <pre>{JSON.stringify(raw, null, 2)}</pre>
          </details>
        )}
      </main>
    </div>
  );
}
