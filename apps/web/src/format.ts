const FA = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
export const fa = (s: string | number) => String(s).replace(/[0-9]/g, (d) => FA[Number(d)]!);

export function fnum(v: number, digits = 0): string {
  return fa(v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 }));
}

export function fcompact(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (abs >= 1e12) return sign + fa((abs / 1e12).toFixed(abs >= 1e13 ? 0 : 1)) + " هزار میلیارد";
  if (abs >= 1e9) return sign + fa((abs / 1e9).toFixed(abs >= 1e10 ? 0 : 1)) + " میلیارد";
  if (abs >= 1e6) return sign + fa((abs / 1e6).toFixed(abs >= 1e7 ? 0 : 1)) + " میلیون";
  if (abs >= 1e3) return sign + fa((abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1)) + " هزار";
  if (abs >= 10) return sign + fa(Math.round(abs));
  return sign + fa(abs.toFixed(1));
}

/** stored centi-IRU, isolated so Persian digits and the Latin unit keep their order */
export const money = (centi: number) => "\u2066" + fcompact(centi / 100) + " IRU\u2069";
/** stored milli-units */
export const units = (milli: number) => fcompact(milli / 1000);
export const pct = (bp: number, digits = 0) => fa((bp / 100).toFixed(digits)) + "٪";

export function daysLeft(hours: number): string {
  if (hours <= 0) return "آماده";
  if (hours < 1) return fa(Math.ceil(hours * 60)) + " دقیقه";
  if (hours < 24) return fa(Math.floor(hours)) + ":" + fa(String(Math.round((hours % 1) * 60)).padStart(2, "0")) + " ساعت";
  return fa(Math.floor(hours / 24)) + " روز";
}

export function since(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "همین حالا";
  if (m < 60) return fa(m) + " دقیقه پیش";
  const h = Math.floor(m / 60);
  if (h < 24) return fa(h) + " ساعت پیش";
  return fa(Math.floor(h / 24)) + " روز پیش";
}

export function remaining(iso: string, now = Date.now()): { text: string; hours: number } {
  const ms = new Date(iso).getTime() - now;
  const hours = ms / 3600000;
  if (ms <= 0) return { text: "آماده", hours: 0 };
  const m = Math.ceil(ms / 60000);
  if (m < 60) return { text: fa(m) + " دقیقه", hours };
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return { text: fa(h) + ":" + fa(String(mm).padStart(2, "0")) + " ساعت", hours };
}
