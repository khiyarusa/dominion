import { useEffect, useMemo, useState } from "react";
import { api, errorFa } from "../api";
import type { CountryCard } from "../types";
import { Flag, Sheet } from "../ui";
import { fcompact, fnum } from "../format";

const CONTINENTS: { key: string; fa: string }[] = [
  { key: "AS", fa: "آسیا" },
  { key: "EU", fa: "اروپا" },
  { key: "AF", fa: "آفریقا" },
  { key: "NA", fa: "آمریکای شمالی" },
  { key: "SA", fa: "آمریکای جنوبی" },
  { key: "OC", fa: "اقیانوسیه" },
];

export function Select({ onDone }: { onDone: () => void }) {
  const [countries, setCountries] = useState<CountryCard[] | null>(null);
  const [q, setQ] = useState("");
  const [cont, setCont] = useState<string>("all");
  const [freeOnly, setFreeOnly] = useState(true);
  const [limit, setLimit] = useState(40);
  const [selected, setSelected] = useState<CountryCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api<{ countries: CountryCard[] }>("/countries")
      .then((d) => setCountries(d.countries))
      .catch((e) => setErr(errorFa(e)));
  }, []);

  const list = useMemo(() => {
    if (!countries) return [];
    const needle = q.trim().toLowerCase();
    return countries.filter((c) => {
      if (freeOnly && c.owner) return false;
      if (cont !== "all" && c.continent !== cont) return false;
      if (!needle) return true;
      return c.nameFa.includes(needle) || c.nameEn.toLowerCase().includes(needle) || c.code.toLowerCase().includes(needle);
    });
  }, [countries, q, cont, freeOnly]);

  async function claim(c: CountryCard) {
    setBusy(true);
    setErr("");
    try {
      await api(`/countries/${c.id}/claim`, { method: "POST", body: "{}" });
      onDone();
    } catch (e) {
      setErr(errorFa(e));
      setBusy(false);
    }
  }

  const radar = selected
    ? [
        { fa: "نفت", v: selected.profile.oilCap },
        { fa: "انرژی", v: selected.profile.energyCap },
        { fa: "غذا", v: selected.profile.foodCap },
        { fa: "فولاد", v: selected.profile.steelCap },
        { fa: "کمیاب", v: selected.profile.rareCap },
      ]
    : [];
  const maxRadar = Math.max(1, ...radar.map((r) => r.v));

  return (
    <div className="app" style={{ display: "block" }}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">W3</div>
          <div>
            <div className="brand-name">DOMINION</div>
            <div className="brand-sub">انتخاب کشور</div>
          </div>
        </div>
        <div className="topbar-spacer" />
        <span className="pill brass">{countries ? fnum(list.filter((c) => !c.owner).length) + " آزاد" : "…"}</span>
      </header>

      <main className="main">
        <div className="page">
          <div className="page-head">
            <div>
              <div className="eyebrow">STEP 01 — CLAIM</div>
              <h1 className="h1">کشور خود را انتخاب کنید</h1>
              <p className="sub">هر کشور فقط یک فرمانده دارد. انتخاب شما دائمی است تا زمانی که سرنگون شوید.</p>
            </div>
          </div>

          <div className="card" style={{ padding: 10 }}>
            <input className="input" placeholder="جست‌وجوی کشور، کد ISO…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="chips" style={{ marginTop: 8, flexWrap: "nowrap", overflowX: "auto", paddingBottom: 2 }}>
              <button className={`chip ${cont === "all" ? "on" : ""}`} onClick={() => setCont("all")}>همه</button>
              {CONTINENTS.map((c) => (
                <button key={c.key} className={`chip ${cont === c.key ? "on" : ""}`} onClick={() => setCont(c.key)}>{c.fa}</button>
              ))}
              <button className={`chip ${freeOnly ? "on" : ""}`} onClick={() => setFreeOnly(!freeOnly)}>فقط آزاد</button>
            </div>
          </div>

          {err && <div className="error">{err}</div>}

          {!countries && (
            <div className="stack">
              {[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton" style={{ height: 62 }} />)}
            </div>
          )}

          <div className="country-grid">
            {list.slice(0, limit).map((c) => (
              <button key={c.id} className={`country-card ${c.owner ? "owned" : ""}`} onClick={() => { setSelected(c); setErr(""); }}>
                <Flag iso2={c.iso2} name={c.nameFa} />
                <div className="cc-main">
                  <div className="cc-name">{c.nameFa}</div>
                  <div className="cc-sub">{fcompact(c.population)} نفر · {fcompact(c.gdp)} اعتبار</div>
                </div>
                {c.owner ? <span className="pill">تحت فرمان {c.owner}</span> : <span className="pill teal">آزاد</span>}
              </button>
            ))}
          </div>

          {list.length === 0 && countries && <div className="empty">کشوری با این فیلترها پیدا نشد.</div>}
          {list.length > limit && (
            <button className="btn ghost" onClick={() => setLimit((n) => n + 40)}>نمایش بیشتر</button>
          )}

          <p className="attribution">
            داده‌های مرجع: mledoze/countries (ODbL)، بانک جهانی (CC BY 4.0)، پرچم‌ها از flagcdn (اثر دامنه عمومی). این اعداد
            برای توازن بازی نرمال‌سازی شده‌اند و ادعای آمار رسمی نیستند.
          </p>
        </div>
      </main>

      <Sheet open={!!selected} onClose={() => setSelected(null)} title={selected?.nameFa ?? ""} subtitle={selected ? `${selected.nameEn} · ${selected.code}` : ""}>
        {selected && (
          <>
            <div className="between">
              <Flag iso2={selected.iso2} name={selected.nameFa} lg />
              <div style={{ textAlign: "end" }}>
                <div className="eyebrow">POPULATION</div>
                <div style={{ fontWeight: 700 }}>{fnum(selected.population)}</div>
              </div>
              <div style={{ textAlign: "end" }}>
                <div className="eyebrow">GDP</div>
                <div style={{ fontWeight: 700 }}>{fcompact(selected.gdp)}</div>
              </div>
            </div>

            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>پروفایل منابع (نرمال‌شده)</div>
              <div className="radar">
                {radar.map((r) => (
                  <div key={r.fa} className="bar" style={{ height: `${Math.max(8, (r.v / maxRadar) * 100)}%` }} title={`${r.fa}: ${fcompact(r.v)}`} />
                ))}
              </div>
              <div className="radar-labels">{radar.map((r) => <span key={r.fa}>{r.fa}</span>)}</div>
            </div>

            <div className="two">
              <div className="kpi"><div className="k">تولید انرژی</div><div className="v">{fcompact(selected.profile.energyCap)}</div></div>
              <div className="kpi"><div className="k">تولید فولاد</div><div className="v">{fcompact(selected.profile.steelCap)}</div></div>
            </div>

            <div className="alert info">
              <div className="ai" />
              <div>
                <div className="alert-title">این انتخاب برگشت‌پذیر نیست</div>
                <div className="alert-hint">تا زمان شکست نظامی یا تصمیم مدیریتی، فرمانده این کشور شما هستید. کشورهای بدون فرمانده شبیه‌سازی نمی‌شوند.</div>
              </div>
            </div>

            {err && <div className="error">{err}</div>}
            <button className="btn primary block" disabled={busy || !!selected.owner} onClick={() => claim(selected)}>
              {busy ? <><span className="spin" /> در حال ثبت حاکمیت…</> : selected.owner ? "این کشور قبلاً انتخاب شده" : "ادعای حاکمیت و آغاز"}
            </button>
          </>
        )}
      </Sheet>
    </div>
  );
}
