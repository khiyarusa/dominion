import { useCallback, useEffect, useMemo, useState } from "react";
import { deriveAuthKey } from "@dominion/core";

const ERROR_FA: Record<string, string> = {
  invalid_credentials: "نام کاربری یا گذرواژه نادرست است.",
  totp_required: "کد تأیید دومرحله‌ای لازم است.",
  totp_invalid: "کد دومرحله‌ای نادرست است.",
  invalid_token: "توکن راه‌اندازی نادرست است.",
  already_initialized: "مدیر قبلاً ساخته شده است.",
  bootstrap_disabled: "راه‌اندازی امن غیرفعال است.",
  csrf_failed: "درخواست نامعتبر؛ صفحه را تازه کنید.",
  rate_limited: "تلاش بیش از حد؛ کمی بعد دوباره امتحان کنید.",
  invalid_input: "اطلاعات نامعتبر است.",
  out_of_range: "مقدار خارج از محدوده مجاز است.",
  unauthenticated: "نشست منقضی شده است.",
  mfa_not_started: "ابتدا فرایند فعال‌سازی را شروع کنید.",
  duplicate_message: "پیام تکراری است.",
};

let csrf = "";
const setCsrf = (v?: string) => { csrf = v ?? ""; };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? "GET";
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers["content-type"] = "application/json";
    if (csrf) headers["x-csrf"] = csrf;
  }
  const res = await fetch("/api" + path, { ...init, method, headers, credentials: "include" });
  const body = await res.json().catch(() => null);
  if (!body?.ok) throw new Error(ERROR_FA[body?.error] ?? body?.error ?? "خطای نامشخص");
  return body.data;
}

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const run = useCallback(() => {
    setLoading(true);
    fn().then((d) => { setData(d); setError(""); }).catch((e) => setError(String(e.message ?? e))).finally(() => setLoading(false));
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { data, error, loading, reload: run };
}

/* ------------------------------------------------------------------ ui */

function Card({ title, extra, children }: { title?: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card">
      {(title || extra) && <div className="card-head"><h3>{title}</h3>{extra}</div>}
      {children}
    </section>
  );
}

function Badge({ tone, children }: { tone?: "ok" | "bad" | "warn" | "brass"; children: React.ReactNode }) {
  return <span className={`badge ${tone ?? ""}`}>{children}</span>;
}

function Drawer({ title, sub, onClose, children, foot }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-head">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{title}</div>
            {sub && <div className="hint">{sub}</div>}
          </div>
          <button className="btn sm ghost" onClick={onClose}>بستن</button>
        </div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </aside>
    </>
  );
}

function Switch({ on, onClick, disabled }: { on: boolean; onClick: () => void; disabled?: boolean }) {
  return <button className={`switch ${on ? "on" : ""}`} onClick={onClick} disabled={disabled} aria-pressed={on}><i /></button>;
}

function Toast({ msg, tone, onClose }: { msg: string; tone: "ok" | "err"; onClose: () => void }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, [msg]);
  return <div className={`toast ${tone}`}>{msg}</div>;
}

/* --------------------------------------------------------------- auth */

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="center">
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
        <div className="mark">DC</div>
        <div><div className="brand">DOMINION CONTROL</div><div className="brand-sub">مرکز عملیات</div></div>
      </div>
      <div className="card">{children}</div>
      <p className="auth-note" style={{ marginTop: 14 }}>دسترسی فقط برای مدیران مجاز. همهٔ اقدامات ثبت می‌شود.</p>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needMfa, setNeedMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const p = await api<{ salt: string; iterations: number; mfaRequired: boolean; mfaEnrolled: boolean }>(`/auth/params?login=${encodeURIComponent(login)}`);
      if (p.mfaRequired && p.mfaEnrolled && totp.length !== 6) {
        setNeedMfa(true);
        setErr("کد ۶ رقمی برنامهٔ Authenticator را وارد کنید.");
        setBusy(false);
        return;
      }
      const authKey = await deriveAuthKey(password, p.salt, p.iterations);
      const d = await api<{ csrf: string }>("/auth/login", { method: "POST", body: JSON.stringify({ login, authKey, totp: p.mfaRequired ? totp : undefined }) });
      setCsrf(d.csrf);
      onDone();
    } catch (e: any) {
      if (e.message === ERROR_FA.totp_required) setNeedMfa(true);
      setErr(e.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h1 style={{ fontSize: 18, marginBottom: 4 }}>ورود مدیر</h1>
      <p className="hint" style={{ marginBottom: 14 }}>با نام کاربری و گذرواژه وارد شوید.</p>
      <form onSubmit={submit}>
        <div className="field"><label>نام کاربری یا ایمیل</label><input className="input" value={login} onChange={(e) => setLogin(e.target.value.trim())} dir="ltr" autoComplete="username" /></div>
        <div className="field"><label>گذرواژه</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
        {needMfa && (
          <div className="field"><label>کد دومرحله‌ای</label><input className="input" value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))} dir="ltr" inputMode="numeric" autoComplete="one-time-code" /></div>
        )}
        {err && <div className="hint" style={{ color: "var(--crimson)" }}>{err}</div>}
        <button className="btn primary" style={{ width: "100%", marginTop: 10 }} disabled={busy || !login || password.length < 8}>{busy ? "در حال ورود…" : "ورود"}</button>
      </form>
    </AuthShell>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 12) { setErr("گذرواژه حداقل ۱۲ کاراکتر باشد."); return; }
    if (password !== confirm) { setErr("تکرار گذرواژه یکسان نیست."); return; }
    setBusy(true); setErr("");
    try {
      const p = await api<{ salt: string; iterations: number }>(`/auth/params?login=${encodeURIComponent(email)}`);
      const authKey = await deriveAuthKey(password, p.salt, p.iterations);
      await api("/setup", {
        method: "POST",
        body: JSON.stringify({ token, email, username: username || undefined, displayName: name, salt: p.salt, iterations: p.iterations, authKey }),
      });
      onDone();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  return (
    <AuthShell>
      <h1 style={{ fontSize: 18, marginBottom: 4 }}>راه‌اندازی مدیر ارشد</h1>
      <p className="hint" style={{ marginBottom: 14 }}>فقط یک‌بار تا پیش از ساخت نخستین مدیر. توکن را از فایل امن محلی بردارید.</p>
      <form onSubmit={submit}>
        <div className="field"><label>توکن راه‌اندازی</label><input className="input" value={token} onChange={(e) => setToken(e.target.value)} dir="ltr" autoComplete="off" /></div>
        <div className="grid2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div className="field"><label>نام کاربری</label><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} dir="ltr" placeholder="amin" /></div>
          <div className="field"><label>ایمیل</label><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} type="email" dir="ltr" /></div>
        </div>
        <div className="field"><label>نام نمایشی</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label>گذرواژه (حداقل ۱۲ کاراکتر)</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></div>
        <div className="field"><label>تکرار گذرواژه</label><input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></div>
        <p className="hint" style={{ marginTop: 4 }}>پس از ساخت، در اولین ورود کلید دومرحله‌ای را ثبت می‌کنید.</p>
        {err && <div className="hint" style={{ color: "var(--crimson)", marginTop: 6 }}>{err}</div>}
        <button className="btn primary" style={{ width: "100%", marginTop: 12 }} disabled={busy}>{busy ? "در حال ساخت…" : "ساخت مدیر"}</button>
      </form>
    </AuthShell>
  );
}

function MfaSetup({ onDone, onLogout }: { onDone: () => void; onLogout: () => void }) {
  const [data, setData] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ secret: string; uri: string }>("/auth/mfa/init", { method: "POST", body: "{}" })
      .then(setData)
      .catch((e) => setErr(String(e.message)));
  }, []);
  async function confirm() {
    setBusy(true); setErr("");
    try {
      await api("/auth/mfa/confirm", { method: "POST", body: JSON.stringify({ code }) });
      onDone();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <AuthShell>
      <h1 style={{ fontSize: 18, marginBottom: 4 }}>فعال‌سازی ورود دومرحله‌ای</h1>
      <p className="hint" style={{ marginBottom: 12 }}>برای ورود به کنسول، این کلید را در Authenticator ثبت کنید. این مرحله اجباری است.</p>
      {err && !data && <div className="hint bad">{err}</div>}
      {data && (
        <>
          <div className="hint">کلید:</div>
          <div className="input" style={{ direction: "ltr", fontSize: 12, wordBreak: "break-all" }}>{data.secret}</div>
          <div className="hint" style={{ direction: "ltr", wordBreak: "break-all", marginTop: 6 }}>{data.uri}</div>
          <div className="field" style={{ marginTop: 10 }}><label>کد ۶ رقمی</label><input className="input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} dir="ltr" inputMode="numeric" /></div>
          <button className="btn primary" style={{ width: "100%" }} disabled={busy || code.length !== 6} onClick={confirm}>{busy ? "…" : "تأیید و ادامه"}</button>
        </>
      )}
      <button className="btn sm ghost" style={{ width: "100%", marginTop: 8 }} onClick={onLogout}>خروج</button>
    </AuthShell>
  );
}

/* ------------------------------------------------------------- layout */

const PAGES: { key: string; fa: string; group: string }[] = [
  { key: "overview", fa: "نمای کلی", group: "عملیات" },
  { key: "world", fa: "جهان", group: "عملیات" },
  { key: "operations", fa: "عملیات نظامی", group: "عملیات" },
  { key: "users", fa: "کاربران", group: "بازیکنان" },
  { key: "reports", fa: "گزارش‌ها", group: "بازیکنان" },
  { key: "countries", fa: "کشورها", group: "اقتصاد" },
  { key: "config", fa: "پیکربندی", group: "اقتصاد" },
  { key: "analytics", fa: "تحلیل", group: "داده" },
  { key: "audit", fa: "حسابرسی", group: "سیستم" },
  { key: "security", fa: "امنیت", group: "سیستم" },
];

function Layout({ page, setPage, admin, onLogout, children }: { page: string; setPage: (p: string) => void; admin: any; onLogout: () => void; children: React.ReactNode }) {
  const groups = useMemo(() => {
    const g: Record<string, typeof PAGES> = {};
    for (const p of PAGES) (g[p.group] ??= []).push(p);
    return g;
  }, []);
  const title = PAGES.find((p) => p.key === page)?.fa ?? "";
  return (
    <div className="shell">
      <aside className="side">
        <div className="side-brand"><div className="mark">DC</div><div><div className="brand">DOMINION</div><div className="brand-sub">CONTROL</div></div></div>
        {Object.entries(groups).map(([group, items]) => (
          <div className="side-group" key={group}>
            <div className="side-label">{group}</div>
            {items.map((p) => (
              <button key={p.key} className={`side-link ${page === p.key ? "active" : ""}`} onClick={() => setPage(p.key)}>
                <span className="dot" />{p.fa}
              </button>
            ))}
          </div>
        ))}
        <div className="side-foot">
          <div style={{ marginBottom: 6 }}>{admin.displayName} · {admin.role === "super_admin" ? "مدیر ارشد" : admin.role}</div>
          <button className="btn sm ghost" style={{ width: "100%" }} onClick={onLogout}>خروج</button>
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <div><h1>{title}</h1><div className="sub">DOMINION CONTROL · محیط تولید</div></div>
          <div className="spacer" />
          <span className="env">{admin.mfaRequired ? "MFA فعال" : "ورود ساده"}</span>
          <span className="badge brass" dir="ltr">@{admin.username}</span>
        </header>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- pages */

function Overview({ setPage, toast }: { setPage: (p: string) => void; toast: (m: string, t?: "ok" | "err") => void }) {
  const { data, error } = useAsync<any>(() => api("/overview"), []);
  if (error) return <div className="hint bad">{error}</div>;
  if (!data) return <div className="hint">در حال بارگذاری…</div>;
  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi"><div className="k">کاربران</div><div className="v">{data.users}</div><div className="d">ثبت‌شده</div></div>
        <div className="kpi"><div className="k">کشورهای فعال</div><div className="v">{data.owned} <span style={{ fontSize: 13, color: "var(--muted)" }}>/ ۱۹۶</span></div><div className="d">{data.unowned} بدون فرمانده</div></div>
        <div className="kpi"><div className="k">خزانهٔ جهان (اعتبار)</div><div className="v">{(data.treasury / 1e9).toFixed(1)} میلیارد</div><div className="d">اعتبار</div></div>
        <div className="kpi"><div className="k">معاملات ۲۴س</div><div className="v">{data.market24h.trades}</div><div className="d">حجم {(data.market24h.volume / 1000).toFixed(0)} واحد</div></div>
      </div>
      <div className="grid2">
        <Card title="کارهای جاری">
          <div className="row"><div className="row-main"><div className="row-title">ساخت‌های فعال</div><div className="row-sub">در سراسر جهان</div></div><b>{data.construction}</b></div>
          <div className="row"><div className="row-main"><div className="row-title">پژوهش‌های فعال</div><div className="row-sub">در سراسر جهان</div></div><b>{data.research}</b></div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button className="btn sm" onClick={() => setPage("world")}>کنترل جهان</button>
            <button className="btn sm ghost" onClick={() => setPage("analytics")}>تحلیل</button>
          </div>
        </Card>
        <Card title="آخرین اقدامات مدیریتی" extra={<button className="btn sm ghost" onClick={() => setPage("audit")}>همه</button>}>
          {data.audits.length === 0 && <div className="hint">اقدامی ثبت نشده است.</div>}
          {data.audits.map((a: any) => (
            <div className="row" key={a.id}>
              <div className="row-main"><div className="row-title" dir="ltr">{a.action}</div><div className="row-sub">{a.reason}</div></div>
              <span className="hint">{new Date(a.created_at).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

function Users({ toast }: { toast: (m: string, t?: "ok" | "err") => void }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const { data, error, reload } = useAsync<{ users: any[] }>(() => api(`/users?q=${encodeURIComponent(q)}`), [q]);
  const [sel, setSel] = useState<number | null>(null);
  const list = (data?.users ?? []).filter((u) => status === "all" || u.status === status);
  return (
    <div className="stack">
      <Card>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input className="input" style={{ maxWidth: 320 }} placeholder="جست‌وجوی شناسه، نام یا کشور…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" style={{ maxWidth: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">همه وضعیت‌ها</option><option value="active">فعال</option><option value="suspended">تعلیق</option><option value="banned">مسدود</option><option value="restricted">محدود</option>
          </select>
          <button className="btn sm ghost" onClick={reload}>به‌روزرسانی</button>
        </div>
        {error && <div className="hint bad" style={{ marginTop: 8 }}>{error}</div>}
      </Card>
      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>#</th><th>کاربر</th><th>کشور</th><th>خزانه</th><th>وضعیت</th><th>آخرین فعالیت</th></tr></thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id} onClick={() => setSel(u.id)}>
                <td className="num">{u.id}</td>
                <td><b dir="ltr">@{u.handle}</b><div className="hint">{u.display_name}</div></td>
                <td>{u.country ?? "—"}</td>
                <td className="num">{u.treasury == null ? "—" : (u.treasury / 1e9).toFixed(2) + " میلیارد"}</td>
                <td><Badge tone={u.status === "active" ? "ok" : "bad"}>{u.status}</Badge></td>
                <td className="hint">{u.last_seen_at ? new Date(u.last_seen_at).toLocaleString("fa-IR") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty">کاربری پیدا نشد.</div>}
      </div>
      {sel != null && <UserDrawer id={sel} onClose={() => setSel(null)} onChanged={reload} toast={toast} />}
    </div>
  );
}

function UserDrawer({ id, onClose, onChanged, toast }: { id: number; onClose: () => void; onChanged: () => void; toast: (m: string, t?: "ok" | "err") => void }) {
  const { data, error, reload } = useAsync<any>(() => api(`/users/${id}`), [id]);
  const [status, setStatus] = useState("active");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data?.user?.status) setStatus(data.user.status); }, [data]);
  async function apply(s: string) {
    if (reason.trim().length < 5) { toast("دلیل را وارد کنید (حداقل ۵ کاراکتر).", "err"); return; }
    setBusy(true);
    try {
      await api(`/users/${id}/status`, { method: "POST", body: JSON.stringify({ status: s, reason }) });
      toast("وضعیت کاربر به‌روزرسانی شد.");
      setReason(""); await reload(); onChanged();
    } catch (e: any) { toast(e.message, "err"); }
    setBusy(false);
  }
  async function revoke() {
    setBusy(true);
    try { await api(`/users/${id}/sessions/revoke`, { method: "POST" }); toast("نشست‌ها بسته شد."); await reload(); }
    catch (e: any) { toast(e.message, "err"); }
    setBusy(false);
  }
  return (
    <Drawer title={data ? `@${data.user.handle}` : "کاربر"} sub={data?.user.display_name} onClose={onClose} foot={<><button className="btn sm ghost" onClick={revoke} disabled={busy}>بستن نشست‌ها</button><button className="btn sm danger" onClick={() => apply(status)} disabled={busy}>اعمال وضعیت</button></>}>
      {error && <div className="hint bad">{error}</div>}
      {!data && <div className="hint">…</div>}
      {data && (
        <>
          <div className="kpis" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="kpi"><div className="k">وضعیت</div><div className="v" style={{ fontSize: 16 }}>{data.user.status}</div></div>
            <div className="kpi"><div className="k">اعتبار</div><div className="v" style={{ fontSize: 16 }}>{data.user.reputation}</div></div>
            <div className="kpi"><div className="k">نشست‌های فعال</div><div className="v" style={{ fontSize: 16 }}>{data.sessions}</div></div>
            <div className="kpi"><div className="k">گزارش‌های دریافتی</div><div className="v" style={{ fontSize: 16 }}>{data.reports}</div></div>
          </div>
          {data.country && (
            <div className="row"><div className="row-main"><div className="row-title">{data.country.name_fa}</div><div className="row-sub">GDP {(data.country.gdp / 1e9).toFixed(0)}B · خزانه {data.state ? (data.state.treasury / 1e9).toFixed(2) + " میلیارد" : "—"}</div></div><Badge tone="brass">{data.country.iso2}</Badge></div>
          )}
          <div className="row"><div className="row-main"><div className="row-title">عضویت</div><div className="row-sub">{new Date(data.user.created_at).toLocaleString("fa-IR")}</div></div></div>
          <div className="row"><div className="row-main"><div className="row-title">گردش مالی ثبت‌شده</div><div className="row-sub">بستانکار {(data.ledger.credit / 1e9).toFixed(2)} میلیارد · بدهکار {(data.ledger.debit / 1e9).toFixed(2)} میلیارد</div></div></div>
          <div className="field" style={{ marginTop: 12 }}><label>وضعیت جدید</label>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">فعال</option><option value="restricted">محدود</option><option value="suspended">تعلیق</option><option value="banned">مسدود</option>
            </select>
          </div>
          <div className="field"><label>دلیل</label><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="دلیل تغییر وضعیت…" /></div>
        </>
      )}
    </Drawer>
  );
}

function Countries({ toast }: { toast: (m: string, t?: "ok" | "err") => void }) {
  const [q, setQ] = useState("");
  const [onlyOwned, setOnlyOwned] = useState(true);
  const { data, error } = useAsync<{ countries: any[] }>(() => api("/countries"), []);
  const [sel, setSel] = useState<number | null>(null);
  const list = (data?.countries ?? []).filter((c) => (!onlyOwned || c.status === "owned") && c.name_fa.includes(q));
  return (
    <div className="stack">
      <Card>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="input" style={{ maxWidth: 320 }} placeholder="جست‌وجوی کشور…" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="row" style={{ border: 0, padding: 0, cursor: "pointer" }}><Switch on={onlyOwned} onClick={() => setOnlyOwned(!onlyOwned)} /><span className="hint">فقط کشورهای فعال</span></label>
        </div>
        {error && <div className="hint bad">{error}</div>}
        <p className="hint" style={{ marginTop: 8 }}>فهرست کشورهای فعال؛ برای جزئیات روی هر ردیف بزنید.</p>
      </Card>
      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>کشور</th><th>فرمانده</th><th>تولید</th><th>خزانه</th><th>پایداری</th></tr></thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id} onClick={() => setSel(c.id)}>
                <td>{c.name_fa} <span className="hint">{c.iso2}</span></td>
                <td dir="ltr">{c.owner ?? "—"}</td>
                <td className="num">{((c.economic_output ?? c.gdp) / 1e9).toFixed(0)}B</td>
                <td className="num">{c.treasury == null ? "—" : (c.treasury / 1e9).toFixed(2) + " میلیارد"}</td>
                <td className="num">{c.stability_bp == null ? "—" : (c.stability_bp / 100).toFixed(0) + "%"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="empty">کشوری پیدا نشد.</div>}
      </div>
      {sel != null && <CountryDrawer id={sel} onClose={() => setSel(null)} />}
    </div>
  );
}

function CountryDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, error, reload } = useAsync<any>(() => api(`/countries/${id}`), [id]);
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState("credit");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function adjust() {
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0 || reason.trim().length < 5) return;
    setBusy(true);
    try { await api(`/countries/${id}/adjust`, { method: "POST", body: JSON.stringify({ direction, amount: n, reason }) }); setAmount(""); setReason(""); await reload(); }
    catch (e: any) { alert(e.message); }
    setBusy(false);
  }
  return (
    <Drawer title={data?.country?.name_fa ?? "کشور"} sub={data?.country?.owner ? `فرمانده: ${data.country.owner}` : "بدون فرمانده"} onClose={onClose}>
      {error && <div className="hint bad">{error}</div>}
      {!data && <div className="hint">…</div>}
      {data && (
        <>
          <div className="kpis" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="kpi"><div className="k">GDP</div><div className="v" style={{ fontSize: 18 }}>{(data.country.gdp / 1e9).toFixed(0)}B</div></div>
            <div className="kpi"><div className="k">خزانه</div><div className="v" style={{ fontSize: 18 }}>{data.state ? (data.state.treasury / 1e9).toFixed(2) + " میلیارد" : "—"}</div></div>
            <div className="kpi"><div className="k">ارتش</div><div className="v" style={{ fontSize: 18 }}>{data.army.qty}</div><div className="d">آمادگی {Math.round(data.army.readiness / 100)}%</div></div>
            <div className="kpi"><div className="k">تولید اقتصادی</div><div className="v" style={{ fontSize: 18 }}>{data.state?.economic_output ? (data.state.economic_output / 1e9).toFixed(0) + "B" : "—"}</div></div>
          </div>
          <h3 style={{ marginTop: 14 }}>مناطق</h3>
          {data.regions.map((r: any) => (
            <div className="row" key={r.name_fa}><div className="row-main"><div className="row-title">{r.name_fa}</div><div className="row-sub">{r.kind}</div></div><Badge tone={r.occupier_country_id ? "bad" : "ok"}>{r.occupier_country_id ? "اشغال" : "کنترل"}</Badge></div>
          ))}
          <div className="card" style={{ marginTop: 12, padding: 12 }}>
            <h3 style={{ marginBottom: 6 }}>اصلاح اقتصادی (ثبت در دفتر مالی)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <select className="input" value={direction} onChange={(e) => setDirection(e.target.value)}><option value="credit">افزایش</option><option value="debit">کاهش</option></select>
              <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="مبلغ (اعتبار)" dir="ltr" inputMode="numeric" />
            </div>
            <div className="field" style={{ marginTop: 8 }}><label>دلیل</label><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="دلیل اصلاح…" /></div>
            <button className="btn sm" disabled={busy || Number(amount) <= 0 || reason.trim().length < 5} onClick={adjust}>ثبت اصلاح</button>
          </div>
        </>
      )}
    </Drawer>
  );
}

function Operations() {
  const { data, error } = useAsync<{ operations: any[] }>(() => api("/operations"), []);
  if (error) return <div className="hint bad">{error}</div>;
  const rows = data?.operations ?? [];
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead><tr><th>#</th><th>مهاجم</th><th>مدافع</th><th>منطقه</th><th>راهبرد</th><th>کنترل</th><th>تیک</th><th>وضعیت</th></tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td className="num">{o.id}</td><td>{o.attacker}</td><td>{o.defender}</td><td>{o.region}</td><td>{o.stance}</td>
              <td className="num">{Math.round((o.control_bp / o.control_start_bp) * 100)}%</td><td className="num">{o.ticks}</td>
              <td><Badge tone={o.status === "active" ? "warn" : "ok"}>{o.status}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <div className="empty">عملیاتی ثبت نشده است.</div>}
    </div>
  );
}

function World({ toast }: { toast: (m: string, t?: "ok" | "err") => void }) {
  const { data, error, reload } = useAsync<any>(() => api("/world"), []);
  const [rec, setRec] = useState<any>(null);
  const [pause, setPause] = useState<{ scope: string; paused: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [ann, setAnn] = useState({ title: "", body: "", audience: "all" });

  async function applyPause() {
    if (!pause || reason.trim().length < 5) { toast("دلیل را وارد کنید.", "err"); return; }
    setBusy(true);
    try {
      await api("/world/pause", { method: "POST", body: JSON.stringify({ ...pause, reason }) });
      toast("وضعیت جهان به‌روزرسانی شد.");
      setPause(null); setReason(""); await reload();
    } catch (e: any) { toast(e.message, "err"); }
    setBusy(false);
  }
  async function reconcile() {
    setBusy(true);
    try { setRec(await api("/reconcile")); toast("بازبینی انجام شد."); }
    catch (e: any) { toast(e.message, "err"); }
    setBusy(false);
  }
  async function announce() {
    setBusy(true);
    try {
      const r = await api<{ recipients: number }>("/announce", { method: "POST", body: JSON.stringify(ann) });
      toast(`برای ${r.recipients} کاربر ارسال شد.`); setAnn({ title: "", body: "", audience: "all" });
    } catch (e: any) { toast(e.message, "err"); }
    setBusy(false);
  }

  const scopes = [
    { key: "all", label: "کل جهان", config: "world.paused" },
    { key: "military", label: "نظامی", config: "world.pause.military" },
    { key: "market", label: "بازار", config: "world.pause.market" },
    { key: "diplomacy", label: "دیپلماسی", config: "world.pause.diplomacy" },
  ];

  return (
    <div className="stack">
      {error && <div className="hint bad">{error}</div>}
      <div className="grid2">
        <Card title="توقف زیرسیستم‌ها" extra={<button className="btn sm ghost" onClick={reload}>به‌روزرسانی</button>}>
          {scopes.map((s) => {
            const flag = data?.flags?.find((f: any) => f.key === s.config);
            const on = flag?.value_json === "true";
            return (
              <div className="row" key={s.key}>
                <div className="row-main"><div className="row-title">{s.label}</div><div className="row-sub">{on ? "دستورهای نوشتنی رد می‌شوند" : "فعال"}</div></div>
                <Badge tone={on ? "bad" : "ok"}>{on ? "متوقف" : "فعال"}</Badge>
                <Switch on={on} onClick={() => setPause({ scope: s.key, paused: !on })} />
              </div>
            );
          })}
          <p className="hint" style={{ marginTop: 8 }}>توقف یک زیرسیستم، کل برنامه را متوقف نمی‌کند.</p>
        </Card>
        <Card title="بازبینی یکپارچگی" extra={<button className="btn sm" onClick={reconcile} disabled={busy}>اجرا</button>}>
          {!rec && <p className="hint">تطابق دفتر مالی و خزانه، مالکیت، خاموشی کشورها، بازار و مناطق را بررسی می‌کند.</p>}
          {rec && (
            <>
              <Badge tone={rec.ok ? "ok" : "bad"}>{rec.ok ? "سالم" : `${rec.failed} ناسازگاری`}</Badge>
              <div style={{ marginTop: 8 }}>
                {rec.checks.map((ch: any) => <div className="row" key={ch.key}><div className="row-main"><div className="row-title">{ch.fa}</div></div><Badge tone={ch.ok ? "ok" : "bad"}>{ch.ok ? "OK" : ch.count}</Badge></div>)}
              </div>
            </>
          )}
        </Card>
      </div>
      <Card title="اعلان عمومی">
        <div className="grid2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div className="field"><label>عنوان</label><input className="input" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} maxLength={80} /></div>
          <div className="field"><label>مخاطب</label><select className="input" value={ann.audience} onChange={(e) => setAnn({ ...ann, audience: e.target.value })}><option value="all">همهٔ کاربران</option><option value="owned">فقط فرماندهان</option></select></div>
        </div>
        <div className="field"><label>متن</label><textarea className="input" value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} maxLength={600} /></div>
        <button className="btn primary" disabled={busy || ann.title.length < 3 || ann.body.length < 3} onClick={announce}>ارسال</button>
      </Card>
      {pause && (
        <Drawer title={pause.paused ? "توقف زیرسیستم" : "ادامهٔ فعالیت"} sub={pause.scope} onClose={() => setPause(null)} foot={<button className="btn primary" onClick={applyPause} disabled={busy}>تأیید</button>}>
          <div className="field"><label>دلیل (اجباری)</label><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="چرا این تغییر انجام می‌شود؟" /></div>
          <p className="hint">این اقدام با هویت شما، زمان و دلیل ثبت می‌شود.</p>
        </Drawer>
      )}
    </div>
  );
}

function Analytics() {
  const { data, error } = useAsync<any>(() => api("/analytics"), []);
  if (error) return <div className="hint bad">{error}</div>;
  if (!data) return <div className="hint">…</div>;
  const max = Math.max(1, ...data.signups.map((s: any) => s.n));
  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi"><div className="k">فعال ۲۴س</div><div className="v">{data.active24h}</div></div>
        <div className="kpi"><div className="k">کشور فعال</div><div className="v">{data.owned}</div></div>
        <div className="kpi"><div className="k">معاملات ۲۴س</div><div className="v">{data.trade24h.n}</div></div>
        <div className="kpi"><div className="k">نبرد ۲۴س</div><div className="v">{data.battles24h}</div></div>
        <div className="kpi"><div className="k">پیمان فعال</div><div className="v">{data.treaties}</div></div>
        <div className="kpi"><div className="k">پیام ۲۴س</div><div className="v">{data.messages24h}</div></div>
        <div className="kpi"><div className="k">خزانهٔ کل (اعتبار)</div><div className="v">{(data.treasury / 1e9).toFixed(1)} میلیارد</div></div>
        <div className="kpi"><div className="k">میانگین GDP</div><div className="v">{(data.top.reduce((n: number, c: any) => n + c.gdp, 0) / Math.max(1, data.top.length) / 1e9).toFixed(0)}B</div></div>
      </div>
      <Card title="ثبت‌نام ۷ روز">
        <div className="chart">
          {data.signups.map((s: any) => (
            <div className="bar" key={s.day}><i style={{ height: `${Math.max(2, (s.n / max) * 86)}px` }} /><span>{s.day.slice(5)}</span></div>
          ))}
          {data.signups.length === 0 && <div className="hint">داده‌ای نیست.</div>}
        </div>
      </Card>
      <Card title="کشورهای برتر">
        <div className="table-wrap" style={{ border: 0 }}>
          <table className="tbl">
            <thead><tr><th>#</th><th>کشور</th><th>فرمانده</th><th>GDP</th><th>خزانه</th></tr></thead>
            <tbody>{data.top.map((c: any, i: number) => <tr key={c.id}><td className="num">{i + 1}</td><td>{c.name_fa}</td><td dir="ltr">{c.owner}</td><td className="num">{(c.gdp / 1e9).toFixed(0)}B</td><td className="num">{c.treasury == null ? "—" : (c.treasury / 1e9).toFixed(1) + " میلیارد"}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Reports({ toast }: { toast: (m: string, t?: "ok" | "err") => void }) {
  const { data, error, reload } = useAsync<{ reports: any[] }>(() => api("/reports"), []);
  const [sel, setSel] = useState<any | null>(null);
  const [note, setNote] = useState("");
  async function resolve(action: string) {
    if (!sel) return;
    try { await api(`/reports/${sel.id}/resolve`, { method: "POST", body: JSON.stringify({ action, note }) }); toast("گزارش رسیدگی شد."); setSel(null); setNote(""); await reload(); }
    catch (e: any) { toast(e.message, "err"); }
  }
  if (error) return <div className="hint bad">{error}</div>;
  return (
    <div className="stack">
      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>#</th><th>گزارش‌دهنده</th><th>هدف</th><th>دلیل</th><th>وضعیت</th></tr></thead>
          <tbody>
            {(data?.reports ?? []).map((r) => (
              <tr key={r.id} onClick={() => setSel(r)}>
                <td className="num">{r.id}</td><td dir="ltr">{r.reporter}</td><td dir="ltr">{r.target}</td><td className="hint">{r.reason}</td>
                <td><Badge tone={r.status === "open" ? "bad" : "ok"}>{r.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {(data?.reports ?? []).length === 0 && <div className="empty">گزارشی نیست.</div>}
      </div>
      {sel && (
        <Drawer title={`گزارش #${sel.id}`} sub={`${sel.reporter} → ${sel.target}`} onClose={() => setSel(null)} foot={<><button className="btn sm danger" onClick={() => resolve("dismissed")}>رد</button><button className="btn sm primary" onClick={() => resolve("resolved")}>رسیدگی</button></>}>
          <div className="row"><div className="row-main"><div className="row-title">دلیل گزارش</div><div className="row-sub">{sel.reason}</div></div></div>
          <div className="row"><div className="row-main"><div className="row-title">پیام</div><div className="row-sub">{sel.message ?? "—"}</div></div></div>
          <div className="field" style={{ marginTop: 12 }}><label>یادداشت رسیدگی</label><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </Drawer>
      )}
    </div>
  );
}

function Config({ toast }: { toast: (m: string, t?: "ok" | "err") => void }) {
  const { data, error, reload } = useAsync<{ config: any[] }>(() => api("/config"), []);
  const [reason, setReason] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  if (error) return <div className="hint bad">{error}</div>;
  const rows = data?.config ?? [];
  async function save(key: string) {
    const value = draft[key];
    if (value === undefined) return;
    if (reason.trim().length < 5) { toast("دلیل تغییر را وارد کنید.", "err"); return; }
    setBusy(key);
    try {
      await api("/config", { method: "POST", body: JSON.stringify({ key, value: value === "true" ? 1 : value === "false" ? 0 : Number(value), reason }) });
      toast("تنظیم ذخیره شد."); setDraft((d) => { const n = { ...d }; delete n[key]; return n; }); setReason(""); await reload();
    } catch (e: any) { toast(e.message, "err"); }
    setBusy("");
  }
  return (
    <div className="stack">
      <Card title="پارامترهای بازی">
        <p className="hint" style={{ marginBottom: 10 }}>هر تغییر با دلیل ثبت می‌شود. مقادیر روی سرور اعتبارسنجی می‌شوند.</p>
        <div className="field"><label>دلیل تغییر (برای ذخیره لازم است)</label><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً تنظیم کارمزد بازار" /></div>
        {rows.map((c) => {
          const bool = c.value === "true" || c.value === "false";
          const val = draft[c.key] ?? c.value;
          return (
            <div className="row" key={c.key}>
              <div className="row-main"><div className="row-title" dir="ltr">{c.key}</div><div className="row-sub">آخرین تغییر: {new Date(c.updatedAt).toLocaleString("fa-IR")} · {c.updatedBy}</div></div>
              {bool ? (
                <Switch on={val === "true"} onClick={() => { setDraft((d) => ({ ...d, [c.key]: val === "true" ? "false" : "true" })); }} />
              ) : (
                <input className="input" style={{ maxWidth: 140 }} value={val} onChange={(e) => setDraft((d) => ({ ...d, [c.key]: e.target.value }))} dir="ltr" />
              )}
              <button className="btn sm" disabled={busy === c.key || draft[c.key] === undefined} onClick={() => save(c.key)}>ذخیره</button>
            </div>
          );
        })}
        {rows.length === 0 && <div className="hint">در حال بارگذاری…</div>}
      </Card>
    </div>
  );
}

function Audit() {
  const [q, setQ] = useState("");
  const [verify, setVerify] = useState<any>(null);
  const { data, error } = useAsync<{ audit: any[] }>(() => api("/audit"), []);
  async function checkChain() {
    try { setVerify(await api("/audit/verify")); } catch (e: any) { alert(e.message); }
  }
  const rows = (data?.audit ?? []).filter((a) => !q || a.action.includes(q) || a.email.includes(q) || a.target.includes(q));
  if (error) return <div className="hint bad">{error}</div>;
  return (
    <div className="stack">
      <Card>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input className="input" style={{ maxWidth: 340 }} placeholder="فیلتر بر اساس اقدام، مدیر یا هدف…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn sm" onClick={checkChain}>بازبینی زنجیره</button>
          {verify && <Badge tone={verify.ok ? "ok" : "bad"}>{verify.ok ? `سالم (${verify.checked})` : `${verify.broken} ناسازگاری`}</Badge>}
        </div>
      </Card>
      <div className="table-wrap">
        <table className="tbl">
          <thead><tr><th>#</th><th>مدیر</th><th>اقدام</th><th>هدف</th><th>دلیل</th><th>زمان</th></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id}><td className="num">{a.id}</td><td dir="ltr">{a.email}</td><td dir="ltr">{a.action}</td><td dir="ltr">{a.target}</td><td className="hint">{a.reason}</td><td className="hint">{new Date(a.created_at).toLocaleString("fa-IR")}</td></tr>)}</tbody>
        </table>
        {rows.length === 0 && <div className="empty">موردی نیست.</div>}
      </div>
    </div>
  );
}

function Security({ toast }: { toast: (m: string, t?: "ok" | "err") => void }) {
  const { data, error, reload } = useAsync<any>(() => api("/security"), []);
  const [cur, setCur] = useState(""); const [next, setNext] = useState(""); const [confirm, setConfirm] = useState("");
  const [mfa, setMfa] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const me = data?.admins?.find((a: any) => a.id === data.me);

  async function changePassword() {
    if (next.length < 12 || next !== confirm) { toast("گذرواژه جدید حداقل ۱۲ کاراکتر و تکرار آن یکسان باشد.", "err"); return; }
    setBusy(true);
    try {
      const p = await api<{ salt: string; iterations: number }>(`/auth/params?login=${encodeURIComponent(me?.username ?? me?.email ?? "")}`);
      const currentKey = await deriveAuthKey(cur, p.salt, p.iterations);
      const np = await api<{ salt: string; iterations: number }>(`/auth/params?login=${encodeURIComponent("__new__" + (me?.username ?? ""))}`);
      const authKey = await deriveAuthKey(next, np.salt, np.iterations);
      await api("/auth/password", { method: "POST", body: JSON.stringify({ currentKey, salt: np.salt, iterations: np.iterations, authKey }) });
      toast("گذرواژه تغییر کرد."); setCur(""); setNext(""); setConfirm("");
    } catch (e: any) { toast(e.message, "err"); }
    setBusy(false);
  }
  async function initMfa() {
    try { setMfa(await api("/auth/mfa/init", { method: "POST", body: "{}" })); }
    catch (e: any) { toast(e.message, "err"); }
  }
  async function confirmMfa() {
    try { await api("/auth/mfa/confirm", { method: "POST", body: JSON.stringify({ code }) }); toast("MFA فعال شد."); setMfa(null); setCode(""); await reload(); }
    catch (e: any) { toast(e.message, "err"); }
  }
  async function disableMfa() {
    try { await api("/auth/mfa/disable", { method: "POST", body: JSON.stringify({ code }) }); toast("MFA غیرفعال شد."); setCode(""); await reload(); }
    catch (e: any) { toast(e.message, "err"); }
  }
  if (error) return <div className="hint bad">{error}</div>;
  return (
    <div className="stack">
      <div className="grid2">
        <Card title="ورود دومرحله‌ای">
          {me && <Badge tone={me.mfa_required ? "ok" : "bad"}>{me.mfa_required ? "فعال" : "غیرفعال"}</Badge>}
          <p className="hint" style={{ margin: "8px 0" }}>برای امنیت بیشتر، TOTP را فعال کنید. در حالت فعلی ورود تک‌عاملی است.</p>
          {!mfa ? (
            me?.mfa_required ? (
              <div><div className="field"><label>کد فعلی برای غیرفعال‌سازی</label><input className="input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} dir="ltr" /></div><button className="btn sm danger" onClick={disableMfa}>غیرفعال‌سازی</button></div>
            ) : <button className="btn sm primary" onClick={initMfa}>فعال‌سازی MFA</button>
          ) : (
            <div>
              <div className="hint">کلید را در Authenticator ثبت کنید:</div>
              <div className="input" style={{ direction: "ltr", fontSize: 12, wordBreak: "break-all" }}>{mfa.secret}</div>
              <div className="field" style={{ marginTop: 8 }}><label>کد ۶ رقمی</label><input className="input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} dir="ltr" /></div>
              <button className="btn sm primary" disabled={code.length !== 6} onClick={confirmMfa}>تأیید و فعال‌سازی</button>
            </div>
          )}
        </Card>
        <Card title="تغییر گذرواژه">
          <div className="field"><label>گذرواژه فعلی</label><input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
          <div className="field"><label>گذرواژه جدید</label><input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} /></div>
          <div className="field"><label>تکرار</label><input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
          <button className="btn sm primary" disabled={busy} onClick={changePassword}>ذخیره</button>
        </Card>
      </div>
      <Card title="مدیران">
        <div className="table-wrap" style={{ border: 0 }}>
          <table className="tbl">
            <thead><tr><th>#</th><th>کاربر</th><th>نقش</th><th>MFA</th><th>آخرین ورود</th></tr></thead>
            <tbody>{(data?.admins ?? []).map((a: any) => <tr key={a.id}><td className="num">{a.id}</td><td><b dir="ltr">@{a.username ?? a.email}</b><div className="hint">{a.email}</div></td><td>{a.role}</td><td><Badge tone={a.mfa_required ? "ok" : "bad"}>{a.mfa_required ? "فعال" : "غیرفعال"}</Badge></td><td className="hint">{a.last_login_at ? new Date(a.last_login_at).toLocaleString("fa-IR") : "—"}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 8 }}>نشست‌های فعال: {data?.sessions ?? 0}</p>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- app */

export function App() {
  const [mode, setMode] = useState<"loading" | "setup" | "login" | "app">("loading");
  const [page, setPage] = useState("overview");
  const [admin, setAdmin] = useState<any>(null);
  const [mfaPending, setMfaPending] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const notify = useCallback((msg: string, tone: "ok" | "err" = "ok") => setToast({ msg, tone }), []);

  const boot = useCallback(async () => {
    try {
      const [me, status] = await Promise.all([
        api<{ admin: any; csrf?: string; mfaPending?: boolean }>("/me"),
        api<{ needsSetup: boolean }>("/setup/status"),
      ]);
      if (status.needsSetup) { setMode("setup"); return; }
      if (!me.admin) { setMode("login"); return; }
      setCsrf(me.csrf);
      setAdmin(me.admin);
      setMfaPending(Boolean(me.mfaPending));
      setMode("app");
    } catch {
      setMode("login");
    }
  }, []);

  useEffect(() => { boot(); }, [boot, nonce]);

  if (mode === "loading") return <div className="center"><p className="hint">در حال بارگذاری…</p></div>;
  if (mode === "setup") return <Setup onDone={() => setNonce((n) => n + 1)} />;
  if (mode === "login") return <Login onDone={() => setNonce((n) => n + 1)} />;

  if (mfaPending) return <MfaSetup onDone={() => { setMfaPending(false); setNonce((n) => n + 1); }} onLogout={async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setNonce((n) => n + 1); }} />;

  return (
    <>
      <Layout page={page} setPage={setPage} admin={admin} onLogout={async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setNonce((n) => n + 1); }}>
        {page === "overview" && <Overview setPage={setPage} toast={notify} />}
        {page === "users" && <Users toast={notify} />}
        {page === "countries" && <Countries toast={notify} />}
        {page === "operations" && <Operations />}
        {page === "world" && <World toast={notify} />}
        {page === "analytics" && <Analytics />}
        {page === "reports" && <Reports toast={notify} />}
        {page === "config" && <Config toast={notify} />}
        {page === "audit" && <Audit />}
        {page === "security" && <Security toast={notify} />}
      </Layout>
      {toast && <Toast msg={toast.msg} tone={toast.tone} onClose={() => setToast(null)} />}
    </>
  );
}
