const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function faNum(s: string): string {
  return s.replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]!);
}

/** money is stored in centi-IRU (1 IRU = 100) */
export function money(centi: number): string {
  const v = centi / 100;
  return compact(v) + " IRU";
}

export function compact(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e12) return (v / 1e12).toFixed(2) + "T";
  if (abs >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return (v / 1e3).toFixed(1) + "K";
  if (abs >= 10) return Math.round(v).toString();
  return v.toFixed(1);
}

/** resources are stored in milli-units */
export function resource(v: number): string {
  return compact(v / 1000);
}

export function pct(bp: number, digits = 0): string {
  return (bp / 100).toFixed(digits) + "%";
}

export function days(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v > 999) return ">۹۹۹";
  if (v < 1 && v > 0) return "<۱";
  return String(Math.round(v));
}

export function relativeTime(iso: string, now = Date.now()): string {
  const ms = now - new Date(iso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 1) return "همین حالا";
  if (min < 60) return `${faNum(String(min))} دقیقه پیش`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${faNum(String(h))} ساعت پیش`;
  const d = Math.floor(h / 24);
  return `${faNum(String(d))} روز پیش`;
}

export function remaining(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "آماده";
  const min = Math.ceil(ms / 60000);
  if (min < 60) return `${faNum(String(min))} دقیقه`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${faNum(String(h))}:${faNum(String(m).padStart(2, "0"))} ساعت`;
}
