import { useState } from "react";
import { THEMES, applyTheme, initialTheme } from "../theme";
import { api, errorFa } from "../api";
import type { Me } from "../types";
import { fnum, since } from "../format";
import { IconGear, IconLogout, IconShield } from "../icons";

export function Settings({ me, onLogout, notify }: { me: Me; onLogout: () => void; notify: (m: string, t?: "ok" | "err") => void }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [theme, setTheme] = useState(initialTheme());

  async function logout() {
    setBusy(true);
    try {
      await api("/auth/logout", { method: "POST" });
      onLogout();
    } catch (e) {
      notify(errorFa(e), "err");
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">ACCOUNT & SYSTEM</div>
          <h1 className="h1">تنظیمات</h1>
          <div className="sub">حساب، امنیت و اطلاعات سامانه</div>
        </div>
      </div>

      <section className="card">
        <div className="card-head"><div className="card-title">ظاهر</div></div>
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button key={t.key} className={`theme-card ${theme === t.key ? "on" : ""}`} onClick={() => { applyTheme(t.key); setTheme(t.key); }}>
              <span className="sw">{t.swatch.map((c) => <i key={c} style={{ background: c }} />)}</span>
              {t.fa}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><div className="card-title">حساب فرماندهی</div><IconGear style={{ width: 18, height: 18, color: "var(--muted)" }} /></div>
        <div className="row"><div className="row-main"><div className="row-title" dir="ltr">{me.user?.handle}</div><div className="row-sub">{me.user?.displayName}</div></div><span className="pill">ID {me.user?.id}</span></div>
        {me.country && (
          <div className="row"><div className="row-main"><div className="row-title">{me.country.nameFa}</div><div className="row-sub">کشور تحت فرمان</div></div><span className="pill brass">{me.country.code}</span></div>
        )}
        <div className="row"><div className="row-main"><div className="row-title">عضویت</div><div className="row-sub">{me.user ? since(me.user.createdAt) : ""}</div></div></div>
      </section>

      <section className="card">
        <div className="card-head"><div className="card-title">امنیت</div><IconShield style={{ width: 18, height: 18, color: "var(--muted)" }} /></div>
        <p className="row-sub">
          نشست شما با کوکی امن و HttpOnly نگه‌داری می‌شود. با خروج، نشست فعلی بسته می‌شود.
        </p>
        {!confirm ? (
          <button className="btn danger block" style={{ marginTop: 10 }} onClick={() => setConfirm(true)}><IconLogout /> خروج از حساب</button>
        ) : (
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button className="btn ghost" onClick={() => setConfirm(false)}>انصراف</button>
            <button className="btn danger" disabled={busy} onClick={logout}>{busy ? "…" : "تأیید خروج"}</button>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head"><div className="card-title">درباره جهان</div></div>
        <div className="row"><div className="row-main"><div className="row-title">واحد پول</div><div className="row-sub">«اعتبار» واحد مشترک مالی جهان است؛ همهٔ خزانه‌ها و معامله‌ها با آن حساب می‌شوند.</div></div></div>
        <div className="row"><div className="row-main"><div className="row-title">یک جهان مشترک</div><div className="row-sub">بدون ریست؛ تاریخ جهان انباشته می‌شود.</div></div></div>
        
        <div className="row"><div className="row-main"><div className="row-title">نسخه</div><div className="row-sub">DOMINION 0.1.0 · Cloudflare Free Tier</div></div><span className="pill">{fnum(196)} کشور</span></div>
      </section>

      <p className="attribution">
        داده‌های مرجع: mledoze/countries (ODbL 1.0) · World Bank WDI (CC BY 4.0) · flagcdn. این بازی یک اثر تخیلی است و
        مرزها، حکومت‌ها و آمار آن ادعای سیاسی یا رسمی نیستند.
      </p>
    </div>
  );
}
