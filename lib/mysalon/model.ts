/**
 * Turns MySalon's answers into simple shapes the page uses.
 * We have not seen a real /salon answer yet, so this reads several likely field
 * names defensively. Open /book?debug=1 to see the raw answer if something is empty.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

export type Loc = "ka" | "en";

/** Name in the chosen language, falling back to the main name. */
export function pickName(o: Obj, locale: Loc, keys = ["name", "title", "full_name"]): string {
  const tr = isObj(o.translations) ? o.translations : {};
  const loc = isObj(tr[locale]) ? (tr[locale] as Obj) : {};
  for (const k of keys) {
    const v = loc[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return "";
}

export interface Service {
  id: number;
  name: string;
  minutes: number | null;
  price: number | null;
  group: string;
}
export interface Branch {
  id: number;
  name: string;
  services: Service[];
}
export interface Salon {
  name: string;
  payments: string[];
  branches: Branch[];
}
export interface Specialist {
  id: number;
  name: string;
}

function toService(o: Obj, locale: Loc, group: string): Service | null {
  const id = num(o.id ?? o.service_id);
  if (id === null) return null;
  const minutes = num(o.duration ?? o.duration_minutes ?? o.minutes ?? o.length);
  const price = num(o.price ?? o.cost ?? o.price_from ?? o.amount);
  return { id, name: pickName(o, locale) || `#${id}`, minutes, price, group };
}

function collectServices(src: unknown, locale: Loc, group: string, out: Service[]) {
  for (const raw of arr(src)) {
    if (!isObj(raw)) continue;
    const nested = raw.services ?? raw.items;
    if (Array.isArray(nested) && raw.id !== undefined && num(raw.price ?? raw.duration) === null) {
      collectServices(nested, locale, pickName(raw, locale) || group, out);
    } else {
      const s = toService(raw, locale, group);
      if (s) out.push(s);
    }
  }
}

export function normalizeSalon(raw: unknown, locale: Loc): Salon {
  const root = isObj(raw) ? raw : {};
  const business = isObj(root.business) ? root.business : {};
  const branches: Branch[] = [];
  for (const b of arr(root.branches)) {
    if (!isObj(b)) continue;
    const id = num(b.id);
    if (id === null) continue;
    const services: Service[] = [];
    collectServices(b.services, locale, "", services);
    collectServices(b.service_categories ?? b.categories ?? b.groups, locale, "", services);
    branches.push({ id, name: pickName(b, locale) || `#${id}`, services });
  }
  // The real answer lists services at the top level. If a service names its branch(es), keep it
  // only there; otherwise offer it in every branch.
  const top: { s: Service; ids: number[] | null }[] = [];
  for (const raw of arr(root.services)) {
    if (!isObj(raw)) continue;
    const base: Service[] = [];
    collectServices([raw], locale, "", base);
    const ids = arr(raw.branch_ids ?? raw.branches)
      .map((x) => (isObj(x) ? num(x.id) : num(x)))
      .filter((x): x is number => x !== null);
    const single = num(raw.branch_id);
    for (const sv of base) top.push({ s: sv, ids: ids.length ? ids : single !== null ? [single] : null });
  }
  for (const b of branches) {
    for (const { s: sv, ids } of top) {
      if ((ids === null || ids.includes(b.id)) && !b.services.some((x) => x.id === sv.id)) b.services.push(sv);
    }
  }
  const payments = arr(business.payment_methods).filter((p): p is string => typeof p === "string");
  return {
    name: pickName(business, locale),
    payments: payments.length ? payments : ["cash"],
    branches,
  };
}

export function normalizeEmployees(raw: unknown, locale: Loc): Specialist[] {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.data) ? raw.data : [];
  const out: Specialist[] = [];
  for (const e of list) {
    if (!isObj(e)) continue;
    const id = num(e.id);
    if (id !== null) out.push({ id, name: pickName(e, locale, ["full_name", "name"]) || `#${id}` });
  }
  return out;
}

export function normalizeSlots(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.data) ? raw.data : [];
  return list.filter((x): x is string => typeof x === "string");
}

/** Local calendar date as YYYY-MM-DD (not UTC, so late evenings don't jump a day). */
export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
