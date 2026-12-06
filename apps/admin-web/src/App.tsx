import { useCallback, useEffect, useState } from "react";
import { deriveAuthKey, newTotpSecret } from "@dominion/core";

const ERROR_FA: Record<string, string> = {
  invalid_credentials: "ایمیل یا گذرواژه نادرست است.",
  totp_invalid: "کد تأیید دومرحله‌ای نادرست است.",
  invalid_token: "توکن راه‌اندازی نادرست است.",
  already_initialized: "مدیر قبلاً ساخته شده است.",
  bootstrap_disabled: "راه‌اندازی امن غیرفعال است.",
  csrf_failed: "درخواست نامعتبر؛ صفحه را تازه کنید.",
  rate_limited: "تلاش بیش از حد.",
  invalid_input: "اطلاعات نامعتبر.",
  out_of_range: "مقدار خارج از محدوده مجاز.",
  unauthenticated: "نشست منقضی شده است.",
};

let csrf = "";
function setCsrf(v: string) { csrf = v ?? ""; }

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? "GET";
  const headers: Record<string, string> = {};
  if (method !== "GET") { headers["content-type"] = "application/json"; if (csrf) headers["x-csrf"] = csrf; }
  const res = await fetch("/api" + path, { ...init, method, headers, credentials: "include" });
  const body = await res.json().catch(() => null);
  if (!body?.ok) throw new Error(ERROR_FA[body?.error] ?? body?.error ?? "خطای نامشخص");
  return body.data;
}

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    fn().then((d) => { setData(d); setErr(""); }).catch((e) => setErr(String(e.message ?? e)));
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { data, err, reload: load };
}

/* ------------------------------------------------------------- setup */

function Setup({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [secret] = useState(() => newTotpSecret());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 10 || password !== confirm) { setErr("گذرواژه حداقل ۱۰ کاراکتر و تکرار آن یکسان باشد."); return; }
    setBusy(true); setErr("");
    try {
      const params = await api<{ salt: string; iterations: number }>(`/auth/params?email=${encodeURIComponent(email)}`);
      const authKey = await deriveAuthKey(password, params.salt, params.iterations);
      await api("/setup", {
        method: "POST",
        body: JSON.stringify({ token, email, displayName: name, salt: params.salt, iterations: params.iterations, authKey, totpSecret: secret }),
      });
      onDone();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  const uri = `otpauth://totp/DOMINION:${encodeURIComponent(email || "admin")}?secret=${secret}&issuer=DOMINION&algorithm=SHA1&digits=6&period=30`;

  return (
    <div className="wrap">
      <div className="center">
        <div className="card">
          <h1 style={{ fontSize: 20, marginBottom: 4 }}>راه‌اندازی DOMINION CONTROL</h1>
          <p className="sub" style={{ marginBottom: 14 }}>
            این صفحه فقط یک‌بار و تا پیش از ساخت نخستین مدیر فعال است. توکن یک‌بارمصرف را از فایل امن محلی بگیرید.
          </p>
          <form onSubmit={submit}>
            <div className="field"><label>توکن راه‌اندازی</label><input className="input" value={token} onChange={(e) => setToken(e.target.value)} dir="ltr" autoComplete="off" /></div>
            <div className="field"><label>ایمیل مدیر</label><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} type="email" dir="ltr" /></div>
            <div className="field"><label>نام نمایشی</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label>گذرواژه (حداقل ۱۰ کاراکتر)</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <div className="field"><label>تکرار گذرواژه</label><input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
            <div className="field">
              <label>کلید تأیید دومرحله‌ای (TOTP)</label>
              <div className="code">{secret}</div>
              <p className="hint" style={{ marginTop: 6 }}>این کلید را همین حالا در برنامه Authenticator ثبت کنید. بعد از ساخت، دیگر نمایش داده نمی‌شود.</p>
              <div className="code" style={{ fontSize: 10, letterSpacing: 0 }}>{uri}</div>
            </div>
            {err && <div className="err">{err}</div>}
            <button className="btn primary" style={{ width: "100%", marginTop: 10 }} disabled={busy}>{busy ? "در حال ساخت…" : "ساخت مدیر ارشد"}</button>
          </form>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- login */

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const params = await api<{ salt: string; iterations: number }>(`/auth/params?email=${encodeURIComponent(email)}`);
      const authKey = await deriveAuthKey(password, params.salt, params.iterations);
      const data = await api<{ csrf: string }>("/auth/login", { method: "POST", body: JSON.stringify({ email, authKey, totp }) });
      setCsrf(data.csrf);
      onDone();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  return (
    <div className="wrap">
      <div className="center">
        <div className="card">
          <h1 style={{ fontSize: 20, marginBottom: 4 }}>DOMINION CONTROL</h1>
          <p className="sub" style={{ marginBottom: 14 }}>ورود مدیران — گذرواژه + کد دومرحله‌ای</p>
          <form onSubmit={submit}>
            <div className="field"><label>ایمیل</label><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} type="email" dir="ltr" autoComplete="username" /></div>
            <div className="field"><label>گذرواژه</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
            <div className="field"><label>کد ۶ رقمی</label><input className="input" value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" dir="ltr" autoComplete="one-time-code" /></div>
            {err && <div className="err">{err}</div>}
            <button className="btn primary" style={{ width: "100%", marginTop: 10 }} disabled={busy}>{busy ? "…" : "ورود"}</button>
          </form>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- dashboard */

interface Overview {
  users: number; owned: number; unowned: number; treasury: number;
  market24h: { volume: number; trades: number }; construction: number; research: number;
  audits: { id: number; action: string; target: string; reason: string; created_at: string }[];
}

export function App() {
  const [mode, setMode] = useState<"loading" | "setup" | "login" | "app">("loading");
  const [tab, setTab] = useState("overview");
  const [nonce, setNonce] = useState(0);

  const boot = useCallback(async () => {
    try {
      const [me, status] = await Promise.all([
        api<{ admin: any; csrf?: string }>("/me"),
        api<{ needsSetup: boolean }>("/setup/status"),
      ]);
      if (status.needsSetup) { setMode("setup"); return; }
      if (!me.admin) { setMode("login"); return; }
      setCsrf(me.csrf ?? "");
      setMode("app");
    } catch {
      setMode("login");
    }
  }, []);

  useEffect(() => { boot(); }, [boot, nonce]);

  if (mode === "loading") return <div className="wrap"><p className="sub">در حال بارگذاری…</p></div>;
  if (mode === "setup") return <Setup onDone={() => setNonce((n) => n + 1)} />;
  if (mode === "login") return <Login onDone={() => setNonce((n) => n + 1)} />;

  return (
    <div>
      <header className="top">
        <div className="mark">DC</div>
        <div><div className="name">DOMINION CONTROL</div><div className="subname">مرکز عملیات بازی</div></div>
        <div className="spacer" />
        <button className="btn sm ghost" onClick={async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setNonce((n) => n + 1); }}>خروج</button>
      </header>
      <div className="wrap">
        <div className="tabs">
          {([["overview", "نمای کلی"], ["users", "کاربران"], ["countries", "کشورها"], ["world", "جهان"], ["analytics", "آنالیتیکس"], ["reports", "گزارش‌ها"], ["config", "پیکربندی"], ["audit", "حسابرسی"]] as [string, string][]).map(([k, fa]) => (
            <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{fa}</button>
          ))}
        </div>
        {tab === "overview" && <OverviewTab />}
        {tab === "users" && <UsersTab />}
        {tab === "countries" && <CountriesTab />}
        {tab === "world" && <WorldTab />}
        {tab === "analytics" && <AnalyticsTab />}
        {tab === "reports" && <ReportsTab />}
        {tab === "config" && <ConfigTab />}
        {tab === "audit" && <AuditTab />}
      </div>
    </div>
  );
}

function OverviewTab() {
  const { data, err, reload } = useAsync<Overview>(() => api("/overview"), []);
  if (err) return <div className="err">{err}</div>;
  if (!data) return <p className="sub">…</p>;
  return (
    <div className="grid g4">
      <div className="card"><div className="k">کاربران</div><div className="big num">{data.users}</div></div>
      <div className="card"><div className="k">کشورهای فعال</div><div className="big num">{data.owned} / {data.owned + data.unowned}</div></div>
      <div className="card"><div className="k">خزانه کل</div><div className="big num">{(data.treasury / 100 / 1e9).toFixed(1)}B</div></div>
      <div className="card"><div className="k">معاملات ۲۴س</div><div className="big num">{data.market24h.trades}</div></div>
      <div className="card"><div className="k">ساخت فعال</div><div className="big num">{data.construction}</div></div>
      <div className="card"><div className="k">پژوهش فعال</div><div className="big num">{data.research}</div></div>
      <div className="card" style={{ gridColumn: "span 2" }}>
        <h3>آخرین اقدامات مدیریتی</h3>
        {data.audits.length === 0 && <p className="sub">هنوز اقدامی ثبت نشده است.</p>}
        {data.audits.map((a) => (
          <div key={a.id} style={{ borderTop: "1px solid var(--line)", padding: "6px 0", fontSize: 12 }}>
            <b>{a.action}</b> · {a.target} <span className="hint">— {a.reason}</span>
          </div>
        ))}
        <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={reload}>به‌روزرسانی</button>
      </div>
    </div>
  );
}

function UsersTab() {
  const [q, setQ] = useState("");
  const { data, err, reload } = useAsync<{ users: any[] }>(() => api(`/users?q=${encodeURIComponent(q)}`), [q]);
  async function setStatus(id: number, status: string) {
    const reason = prompt("دلیل این تغییر وضعیت (حداقل ۵ کاراکتر):");
    if (!reason || reason.length < 5) return;
    try { await api(`/users/${id}/status`, { method: "POST", body: JSON.stringify({ status, reason }) }); reload(); }
    catch (e: any) { alert(e.message); }
  }
  return (
    <div className="card">
      <div className="field"><input className="input" placeholder="جست‌وجوی شناسه یا نام…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {err && <div className="err">{err}</div>}
      <table className="table">
        <thead><tr><th>#</th><th>شناسه</th><th>کشور</th><th>خزانه</th><th>وضعیت</th><th>اقدام</th></tr></thead>
        <tbody>
          {data?.users.map((u) => (
            <tr key={u.id}>
              <td className="num">{u.id}</td>
              <td><b dir="ltr">{u.handle}</b><div className="hint">{u.display_name}</div></td>
              <td>{u.country ?? "—"}</td>
              <td className="num">{u.treasury == null ? "—" : (u.treasury / 100 / 1e9).toFixed(1) + "B"}</td>
              <td><span className={`pill ${u.status === "active" ? "ok" : "bad"}`}>{u.status}</span></td>
              <td>
                {u.status === "active"
                  ? <button className="btn sm danger" onClick={() => setStatus(u.id, "suspended")}>تعلیق</button>
                  : <button className="btn sm ghost" onClick={() => setStatus(u.id, "active")}>فعال‌سازی</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CountriesTab() {
  const { data, err } = useAsync<{ countries: any[] }>(() => api("/countries"), []);
  if (err) return <div className="err">{err}</div>;
  return (
    <div className="card">
      <table className="table">
        <thead><tr><th>کشور</th><th>فرمانده</th><th>GDP</th><th>خزانه</th><th>پایداری</th></tr></thead>
        <tbody>
          {data?.countries.map((c) => (
            <tr key={c.id}>
              <td>{c.name_fa}</td>
              <td dir="ltr">{c.owner}</td>
              <td className="num">{(c.gdp / 1e9).toFixed(0)}B</td>
              <td className="num">{c.treasury == null ? "—" : (c.treasury / 100 / 1e9).toFixed(1) + "B"}</td>
              <td className="num">{c.stability_bp == null ? "—" : (c.stability_bp / 100).toFixed(0) + "%"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data?.countries.length === 0 && <p className="sub">هنوز کشوری تحت حاکمیت بازیکن نیست.</p>}
    </div>
  );
}

function WorldTab() {
  const { data, err, reload } = useAsync<{ flags: any[]; operations: any[]; lastSettlement: any }>(() => api("/world"), []);
  const [rec, setRec] = useState<any>(null);
  async function reconcile() {
    try { setRec(await api("/reconcile")); } catch (e: any) { alert(e.message); }
  }
  async function toggle(scope: string, paused: boolean) {
    const reason = prompt(`${paused ? "توقف" : "ادامه"} ${scope} — دلیل (حداقل ۵ کاراکتر):`);
    if (!reason || reason.length < 5) return;
    try { await api("/world/pause", { method: "POST", body: JSON.stringify({ scope, paused, reason }) }); reload(); }
    catch (e: any) { alert(e.message); }
  }
  if (err) return <div className="err">{err}</div>;
  if (!data) return <p className="sub">…</p>;
  return (
    <div className="stack" style={{ display: "grid", gap: 12 }}>
      <div className="card">
        <h3>توقف زیرسیستم‌ها</h3>
        <div className="grid g4" style={{ display: "grid", gap: 8 }}>
          {["all", "military", "market", "diplomacy"].map((scope) => {
            const key = scope === "all" ? "world.paused" : `world.pause.${scope}`;
            const flag = data.flags.find((f) => f.key === key);
            const paused = flag?.value_json === "true";
            return (
              <div key={scope} className="card" style={{ padding: 10 }}>
                <div className="k">{scope === "all" ? "کل جهان" : scope}</div>
                <div className={`pill ${paused ? "bad" : "ok"}`} style={{ marginTop: 6 }}>{paused ? "متوقف" : "فعال"}</div>
                <button className="btn sm" style={{ marginTop: 8, width: "100%" }} onClick={() => toggle(scope, !paused)}>{paused ? "ادامه" : "توقف"}</button>
              </div>
            );
          })}
        </div>
        <p className="hint" style={{ marginTop: 8 }}>توقف یک زیرسیستم، برنامه را متوقف نمی‌کند؛ فقط دستورهای نوشتنی آن حوزه رد می‌شوند.</p>
        <p className="hint">آخرین تسویه روزانه: {data.lastSettlement?.day ?? "—"} ({data.lastSettlement?.n ?? 0} کشور)</p>
      </div>
      <div className="card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <h3 style={{ margin: 0 }}>بازبینی یکپارچگی داده</h3>
          <button className="btn sm" onClick={reconcile}>اجرای بازبینی</button>
        </div>
        {rec && (
          <div style={{ marginTop: 8 }}>
            <span className={`pill ${rec.ok ? "ok" : "bad"}`}>{rec.ok ? "سالم" : `${rec.failed} مورد ناسازگار`}</span>
            <table className="table" style={{ marginTop: 6 }}>
              <tbody>
                {rec.checks.map((ch: any) => (
                  <tr key={ch.key}>
                    <td>{ch.fa}</td>
                    <td><span className={`pill ${ch.ok ? "ok" : "bad"}`}>{ch.ok ? "OK" : ch.count}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">شامل تطابق دفتر مالی با خزانه، مالکیت، خاموشی کشورهای بدون فرمانده، بازار و مناطق.</p>
      </div>
      <AnnouncementForm />
      <div className="card">
        <h3>عملیات فعال</h3>
        <table className="table">
          <thead><tr><th>#</th><th>مهاجم</th><th>مدافع</th><th>منطقه</th><th>راهبرد</th><th>کنترل</th><th>تیک</th></tr></thead>
          <tbody>
            {data.operations.map((o) => (
              <tr key={o.id}>
                <td className="num">{o.id}</td><td>{o.attacker}</td><td>{o.defender}</td><td>{o.region}</td>
                <td>{o.stance}</td><td className="num">{o.control_bp}</td><td className="num">{o.ticks}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.operations.length === 0 && <p className="sub">عملیات فعالی نیست.</p>}
      </div>
    </div>
  );
}

function AnnouncementForm() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function send() {
    setBusy(true); setMsg("");
    try {
      const r = await api<{ recipients: number }>("/announce", { method: "POST", body: JSON.stringify({ title, body, audience }) });
      setMsg(`برای ${r.recipients} کاربر ارسال شد.`); setTitle(""); setBody("");
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  return (
    <div className="card">
      <h3>اعلان عمومی</h3>
      <div className="field"><label>عنوان</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} /></div>
      <div className="field"><label>متن</label><textarea className="input" style={{ minHeight: 80 }} value={body} onChange={(e) => setBody(e.target.value)} maxLength={600} /></div>
      <div className="field"><label>مخاطب</label><select className="input" value={audience} onChange={(e) => setAudience(e.target.value)}><option value="all">همه کاربران</option><option value="owned">فقط فرماندهان</option></select></div>
      <button className="btn primary" disabled={busy || title.length < 3 || body.length < 3} onClick={send}>{busy ? "…" : "ارسال اعلان"}</button>
      {msg && <p className="hint" style={{ marginTop: 6 }}>{msg}</p>}
    </div>
  );
}

function AnalyticsTab() {
  const { data, err } = useAsync<any>(() => api("/analytics"), []);
  if (err) return <div className="err">{err}</div>;
  if (!data) return <p className="sub">…</p>;
  const max = Math.max(1, ...data.signups.map((s: any) => s.n));
  return (
    <div className="grid" style={{ display: "grid", gap: 12 }}>
      <div className="grid g4" style={{ display: "grid", gap: 10 }}>
        <div className="card"><div className="k">فعال ۲۴س</div><div className="big num">{data.active24h}</div></div>
        <div className="card"><div className="k">کشورهای فعال</div><div className="big num">{data.owned}</div></div>
        <div className="card"><div className="k">معاملات ۲۴س</div><div className="big num">{data.trade24h.n}</div></div>
        <div className="card"><div className="k">نبردهای ۲۴س</div><div className="big num">{data.battles24h}</div></div>
        <div className="card"><div className="k">پیمان‌های فعال</div><div className="big num">{data.treaties}</div></div>
        <div className="card"><div className="k">پیام ۲۴س</div><div className="big num">{data.messages24h}</div></div>
        <div className="card"><div className="k">خزانه کل</div><div className="big num">{(data.treasury / 100 / 1e9).toFixed(1)}B</div></div>
      </div>
      <div className="card">
        <h3>ثبت‌نام ۷ روز</h3>
        <div style={{ display: "flex", alignItems: "end", gap: 6, height: 90 }}>
          {data.signups.map((s: any) => (
            <div key={s.day} title={`${s.day}: ${s.n}`} style={{ flex: 1, maxWidth: 56, textAlign: "center" }}>
              <div style={{ height: `${(s.n / max) * 70}px`, background: "linear-gradient(180deg,#7fa8cc,#33465c)", borderRadius: 4 }} />
              <div className="hint" style={{ fontSize: 9 }}>{s.day.slice(5)}</div>
            </div>
          ))}
          {data.signups.length === 0 && <p className="sub">داده‌ای نیست.</p>}
        </div>
      </div>
      <div className="card">
        <h3>۱۰ کشور برتر</h3>
        <table className="table"><thead><tr><th>#</th><th>کشور</th><th>فرمانده</th><th>GDP</th><th>خزانه</th></tr></thead>
          <tbody>{data.top.map((c: any, i: number) => (
            <tr key={c.id}><td className="num">{i + 1}</td><td>{c.name_fa}</td><td dir="ltr">{c.owner}</td><td className="num">{(c.gdp / 1e9).toFixed(0)}B</td><td className="num">{c.treasury == null ? "—" : (c.treasury / 100 / 1e9).toFixed(1) + "B"}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function ReportsTab() {
  const { data, err, reload } = useAsync<{ reports: any[] }>(() => api("/reports"), []);
  async function resolve(id: number, action: string) {
    const note = prompt("یادداشت رسیدگی (اختیاری):") ?? "";
    try { await api(`/reports/${id}/resolve`, { method: "POST", body: JSON.stringify({ action, note }) }); reload(); }
    catch (e: any) { alert(e.message); }
  }
  if (err) return <div className="err">{err}</div>;
  return (
    <div className="card">
      <h3>گزارش‌های بازیکنان</h3>
      <table className="table">
        <thead><tr><th>#</th><th>گزارش‌دهنده</th><th>هدف</th><th>پیام</th><th>وضعیت</th><th>اقدام</th></tr></thead>
        <tbody>
          {data?.reports.map((r) => (
            <tr key={r.id}>
              <td className="num">{r.id}</td><td dir="ltr">{r.reporter}</td><td dir="ltr">{r.target}</td>
              <td style={{ maxWidth: 260 }}>{r.message ?? "—"}<div className="hint">{r.reason}</div></td>
              <td><span className={`pill ${r.status === "open" ? "bad" : "ok"}`}>{r.status}</span></td>
              <td>
                <button className="btn sm" onClick={() => resolve(r.id, "resolved")}>رسیدگی</button>{" "}
                <button className="btn sm ghost" onClick={() => resolve(r.id, "dismissed")}>رد</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data?.reports.length === 0 && <p className="sub">گزارشی نیست.</p>}
    </div>
  );
}

function ConfigTab() {
  const { data, err, reload } = useAsync<{ config: any[] }>(() => api("/config"), []);
  async function edit(key: string, current: string) {
    const value = prompt(`مقدار جدید برای ${key}:`, current);
    if (!value) return;
    const reason = prompt("دلیل تغییر:");
    if (!reason || reason.length < 5) return;
    try { await api("/config", { method: "POST", body: JSON.stringify({ key, value: Number(value), reason }) }); reload(); }
    catch (e: any) { alert(e.message); }
  }
  return (
    <div className="card">
      <h3>پارامترهای قابل تنظیم</h3>
      {err && <div className="err">{err}</div>}
      <table className="table">
        <thead><tr><th>کلید</th><th>مقدار</th><th>آخرین تغییر</th><th></th></tr></thead>
        <tbody>
          {data?.config.map((c) => (
            <tr key={c.key}>
              <td dir="ltr">{c.key}</td>
              <td className="num">{c.value}</td>
              <td className="hint">{new Date(c.updatedAt).toLocaleString("fa-IR")}</td>
              <td><button className="btn sm ghost" onClick={() => edit(c.key, c.value)}>ویرایش</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint" style={{ marginTop: 8 }}>تغییرات با دلیل ثبت و در گزارش حسابرسی نگه‌داری می‌شوند. محدوده‌ها روی سرور اعتبارسنجی می‌شوند.</p>
    </div>
  );
}

function AuditTab() {
  const { data, err } = useAsync<{ audit: any[] }>(() => api("/audit"), []);
  if (err) return <div className="err">{err}</div>;
  return (
    <div className="card">
      <table className="table">
        <thead><tr><th>#</th><th>مدیر</th><th>اقدام</th><th>هدف</th><th>دلیل</th><th>زمان</th></tr></thead>
        <tbody>
          {data?.audit.map((a) => (
            <tr key={a.id}>
              <td className="num">{a.id}</td>
              <td dir="ltr">{a.email}</td>
              <td>{a.action}</td>
              <td dir="ltr">{a.target}</td>
              <td className="hint">{a.reason}</td>
              <td className="hint">{new Date(a.created_at).toLocaleString("fa-IR")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
