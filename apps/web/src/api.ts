let csrfToken = "";

export function setCsrf(v: string | undefined) {
  csrfToken = v ?? "";
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? "GET";
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string> | undefined) };
  if (method !== "GET") {
    headers["content-type"] = "application/json";
    if (csrfToken) headers["x-csrf"] = csrfToken;
    headers["idempotency-key"] = crypto.randomUUID();
  }
  const res = await fetch("/api" + path, { credentials: "include", ...init, method, headers });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    throw new ApiError("network_error", res.status);
  }
  if (!body?.ok) {
    const err = new ApiError(body?.error ?? "unknown_error", res.status);
    if (err.code === "no_country" && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("dominion:no-country"));
    }
    throw err;
  }
  return body.data as T;
}

export const ERROR_FA: Record<string, string> = {
  invalid_credentials: "شناسه یا گذرواژه نادرست است.",
  handle_taken: "این شناسه کاربری قبلاً گرفته شده است.",
  invalid_input: "اطلاعات واردشده معتبر نیست.",
  rate_limited: "تلاش بیش از حد. کمی بعد دوباره امتحان کنید.",
  unauthenticated: "نشست شما منقضی شده است. دوباره وارد شوید.",
  already_claimed: "این کشور همین حالا توسط بازیکن دیگری انتخاب شد.",
  already_owns_country: "شما پیش‌تر یک کشور انتخاب کرده‌اید.",
  no_country: "ابتدا یک کشور انتخاب کنید.",
  insufficient_funds: "موجودی خزانه کافی نیست.",
  insufficient_steel: "فولاد کافی در انبار نیست.",
  insufficient_materials: "مواد صنعتی کافی نیست.",
  insufficient_rare: "مواد کمیاب کافی نیست.",
  insufficient_resource: "موجودی این منبع کافی نیست.",
  insufficient_resources: "منابع کافی نیست.",
  max_level: "این ساختمان به بیشترین سطح رسیده است.",
  already_building: "این ساختمان در حال ساخت است.",
  research_in_progress: "یک پژوهش دیگر در جریان است.",
  already_unlocked: "این فناوری قبلاً آزاد شده است.",
  market_busy_retry: "بازار مشغول است؛ یک لحظه بعد دوباره تلاش کنید.",
  order_not_found: "سفارش پیدا نشد.",
  account_restricted: "حساب شما محدود شده است.",
  csrf_failed: "درخواست نامعتبر بود. صفحه را تازه کنید.",
  network_error: "ارتباط با سرور برقرار نشد.",
  internal_error: "خطای سرور. کمی بعد دوباره تلاش کنید.",
};

export function errorFa(e: unknown): string {
  if (e instanceof ApiError) return ERROR_FA[e.code] ?? e.code;
  return "خطای نامشخص";
}
