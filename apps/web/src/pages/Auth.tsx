import { useState } from "react";
import { deriveAuthKey } from "@dominion/core";
import { api, errorFa, setCsrf } from "../api";

export function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [err, setErr] = useState("");

  const handleOk = /^[a-zA-Z0-9_]{3,20}$/.test(handle);
  const passOk = password.length >= 8;
  const canSubmit = handleOk && passOk && (mode === "login" || (confirm === password && displayName.trim().length >= 2)) && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setErr("");
    setBusy(true);
    try {
      setStage("دریافت پارامترهای امنیتی…");
      const params = await api<{ salt: string; iterations: number }>(`/auth/params?handle=${encodeURIComponent(handle)}`);
      setStage("کلید ورود در مرورگر شما ساخته می‌شود…");
      const authKey = await deriveAuthKey(password, params.salt, params.iterations);
      setStage(mode === "login" ? "ورود…" : "ایجاد کشورگشا…");
      const data = await api<{ csrf: string }>(
        mode === "login" ? "/auth/login" : "/auth/register",
        {
          method: "POST",
          body: JSON.stringify(
            mode === "login"
              ? { handle, authKey }
              : { handle, displayName: displayName.trim(), salt: params.salt, iterations: params.iterations, authKey },
          ),
        },
      );
      setCsrf(data.csrf);
      onDone();
    } catch (e) {
      setErr(errorFa(e));
      setBusy(false);
      setStage("");
    }
  }

  return (
    <div className="auth">
      <div className="auth-art">
        <div className="overlay">
          <div className="eyebrow">PERSISTENT WORLD · ONE SHARED CRISIS</div>
          <h1 className="auth-title">
            WORLD WAR III
            <br />
            <span>DOMINION</span>
          </h1>
          <p className="sub" style={{ marginTop: 6, maxWidth: 320 }}>
            یک جهان، ۱۹۶ کشور، و فقط بازیکنان واقعی. اقتصاد، صنعت، دیپلماسی و جنگ — بدون نوبت، بدون ربات.
          </p>
        </div>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <div className="tabs" role="tablist">
          <button type="button" className={`tab ${mode === "login" ? "on" : ""}`} onClick={() => { setMode("login"); setErr(""); }}>
            ورود
          </button>
          <button type="button" className={`tab ${mode === "register" ? "on" : ""}`} onClick={() => { setMode("register"); setErr(""); }}>
            ساخت حساب
          </button>
        </div>

        <div className="field">
          <label className="label" htmlFor="handle">شناسه فرماندهی</label>
          <input
            id="handle"
            className="input"
            value={handle}
            onChange={(e) => setHandle(e.target.value.trim())}
            placeholder="مثلاً commander_iran"
            autoComplete="username"
            dir="ltr"
            spellCheck={false}
          />
          {handle && !handleOk && <span className="hint">۳ تا ۲۰ کاراکتر؛ فقط حروف انگلیسی، عدد و _</span>}
        </div>

        {mode === "register" && (
          <div className="field">
            <label className="label" htmlFor="dname">نام نمایشی</label>
            <input id="dname" className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="نامی که دیگران می‌بینند" maxLength={32} />
          </div>
        )}

        <div className="field">
          <label className="label" htmlFor="pass">گذرواژه</label>
          <input
            id="pass"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="حداقل ۸ کاراکتر"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
        </div>

        {mode === "register" && (
          <div className="field">
            <label className="label" htmlFor="pass2">تکرار گذرواژه</label>
            <input id="pass2" className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </div>
        )}

        {err && <div className="error" role="alert">{err}</div>}

        <button className="btn primary block" type="submit" disabled={!canSubmit}>
          {busy ? <><span className="spin" /> {stage}</> : mode === "login" ? "ورود به فرماندهی" : "ساخت حساب و انتخاب کشور"}
        </button>

        <p className="auth-note">
          گذرواژه شما هرگز به سرور ارسال نمی‌شود؛ فقط یک کلید مشتق‌شده (PBKDF2) در مرورگر ساخته می‌شود. برای امنیت بیشتر از
          گذرواژه‌ای یکتا استفاده کنید. بازی رایگان است و هیچ پرداخت درون‌برنامه‌ای ندارد.
        </p>
        <p className="auth-note" style={{ marginTop: "auto" }}>
          با ورود، قوانین جهان مشترک را می‌پذیرید: یک حساب = یک کشور، و کشور بدون فرمانده هرگز شبیه‌سازی نمی‌شود.
        </p>
      </form>
    </div>
  );
}
