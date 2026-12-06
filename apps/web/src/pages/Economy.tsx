import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import type { DashboardData } from "../types";
import { Meter } from "../ui";
import { fa, fcompact, fnum, money, pct, units } from "../format";
import { BUILDINGS, TECHS } from "@dominion/core";
import { IconBolt, IconFactory, IconFlask } from "../icons";

type BuildingsResp = {
  catalogue: (typeof BUILDINGS[number] & { cost: { money: number; steel: number; rare: number; hours: number }; level: number; active: { target_level: number; complete_at: string } | null })[];
  treasury: number;
};
type ResearchResp = {
  active: { tech: string; completeAt: string; startedAt: string } | null;
  unlocked: string[];
  catalogue: (typeof TECHS[number] & { cost: { money: number; hours: number }; unlocked: boolean })[];
  treasury: number;
};

const TABS = [
  { key: "res", fa: "منابع" },
  { key: "build", fa: "ساخت" },
  { key: "tech", fa: "پژوهش" },
  { key: "tax", fa: "مالیات" },
];

export function Economy({ go, notify }: { go: (r: string) => void; notify: (m: string, t?: "ok" | "err") => void }) {
  const [tab, setTab] = useState("res");
  const [d, setD] = useState<DashboardData | null>(null);
  const [b, setB] = useState<BuildingsResp | null>(null);
  const [r, setR] = useState<ResearchResp | null>(null);
  const [busy, setBusy] = useState("");
  const [tax, setTax] = useState(18);

  async function load() {
    try {
      const [dd, bb, rr] = await Promise.all([
        api<DashboardData>("/dashboard"),
        api<BuildingsResp>("/buildings"),
        api<ResearchResp>("/research"),
      ]);
      setD(dd);
      setB(bb);
      setR(rr);
      setTax(Math.round(dd.state.taxBp / 100));
    } catch (e) {
      notify(errorFa(e), "err");
    }
  }
  useEffect(() => { load(); }, []);

  if (!d || !b || !r) {
    return <div className="page"><div className="skeleton" style={{ height: 60 }} /><div className="skeleton" style={{ height: 220 }} /><div className="skeleton" style={{ height: 220 }} /></div>;
  }

  const cid = d.country.id;

  async function build(key: string) {
    setBusy(key);
    try {
      await api("/buildings", { method: "POST", body: JSON.stringify({ countryId: cid, building: key }) });
      notify("پروژه ساخت ثبت شد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }
  async function research(key: string) {
    setBusy(key);
    try {
      await api("/research", { method: "POST", body: JSON.stringify({ countryId: cid, tech: key }) });
      notify("پژوهش آغاز شد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }
  async function currency(action: string) {
    setBusy("fx");
    try {
      await api("/currency", { method: "POST", body: JSON.stringify({ action }) });
      notify(action === "support" ? "پول ملی تقویت شد." : "ارز کاهش یافت و خزانه تقویت شد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }
  async function saveTax() {
    setBusy("tax");
    try {
      await api("/tax", { method: "POST", body: JSON.stringify({ countryId: cid, taxBp: Math.round(tax * 100) }) });
      notify("نرخ مالیات به‌روزرسانی شد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }

  const f = d.flows;
  const energyBalance = f.energyDemand > 0 ? Math.min(100, (f.energyProd / f.energyDemand) * 100) : 100;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">ECONOMY · {d.country.code}</div>
          <h1 className="h1">اقتصاد ملی</h1>
          <div className="sub">خزانه: {money(d.state.treasury)} · مالیات {pct(d.state.taxBp)}</div>
        </div>
      </div>

      <div className="tabs" style={{ overflowX: "auto" }}>
        {TABS.map((t) => (
          <button key={t.key} className={`tab ${tab === t.key ? "on" : ""}`} onClick={() => setTab(t.key)}>{t.fa}</button>
        ))}
      </div>

      {tab === "res" && (
        <>
          {d.currency && (
            <section className="card">
              <div className="card-head"><div className="card-title">پول ملی · {d.currency.code}</div><span className="pill brass">ارزش {pct(d.currency.fxBp)}</span></div>
              <div className="row"><div className="row-main"><div className="row-title">نرخ تبدیل</div><div className="row-sub">هر ۱ اعتبار</div></div><div className="row-val" dir="ltr">{d.currency.localPerCredit.toFixed(2)} {d.currency.code}</div></div>
              <div className="row"><div className="row-main"><div className="row-title">تورم</div><div className="row-sub">ناشی از کسری بودجه و خستگی جنگ</div></div><div className="row-val">{pct(d.currency.inflationBp)}</div></div>
              <div className="btn-row" style={{ marginTop: 10 }}>
                <button className="btn sm" disabled={busy === "fx"} onClick={() => currency("support")}>تقویت پول</button>
                <button className="btn sm ghost" disabled={busy === "fx"} onClick={() => currency("devalue")}>کاهش ارزش</button>
              </div>
              <p className="hint" style={{ marginTop: 6 }}>
                تقویت: {money(d.country.gdp * 0.015)} · کاهش: +{money(d.country.gdp * 0.012)} به خزانه
              </p>
              <p className="hint">ارز ضعیف درآمد را کم و هزینهٔ واردات و جنگ را زیاد می‌کند.</p>
            </section>
          )}
          <section className="card">
            <div className="card-head"><div className="card-title">تراز انرژی</div><span className="pill">{pct(energyBalance * 100, 0)}</span></div>
            <div className="meter-row"><span>تولید {fcompact(f.energyProd)}</span><span>مصرف {fcompact(f.energyDemand)}</span></div>
            <Meter value={energyBalance} tone={energyBalance < 90 ? "bad" : energyBalance < 100 ? "warn" : "good"} />
            {f.energyNet < 0 && <div className="hint crit" style={{ marginTop: 6 }}>کمبود انرژی، بازده صنعت را به {pct(f.industryFactor * 100, 0)} رسانده است.</div>}
          </section>

          <section className="card">
            <div className="card-head"><div className="card-title">منابع و پوشش</div><button className="card-link" onClick={() => go("market")}>خرید و فروش</button></div>
            <div className="rowlist">
              {d.resources.map((res) => (
                <div className="row" key={res.key}>
                  <div className="row-main">
                    <div className="row-title">{res.fa}</div>
                    <div className="row-sub">
                      خالص روزانه {units(Math.abs(res.netPerDay) * 1000)} {res.unit}
                      {res.daysCover !== null ? ` · ${fnum(res.daysCover)} روز` : ""}
                    </div>
                  </div>
                  <div className="row-val">{units(res.amount)} <span className="muted" style={{ fontSize: 10 }}>{res.unit}</span></div>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div className="card-title">بودجه روزانه</div></div>
            <div className="row"><div className="row-main"><div className="row-title">درآمد مالیاتی</div><div className="row-sub">با نرخ {pct(d.state.taxBp)}</div></div><div className="row-val pos">{money(f.revenue)}</div></div>
            <div className="row"><div className="row-main"><div className="row-title">هزینه‌های دولت</div><div className="row-sub">خدمات، زیرساخت، نگهداری</div></div><div className="row-val crit">{money(f.costs)}</div></div>
            <div className="row"><div className="row-main"><div className="row-title">تراز</div></div><div className={`row-val ${f.net >= 0 ? "pos" : "crit"}`}>{money(f.net)}</div></div>
          </section>
        </>
      )}

      {tab === "build" && (
        <section className="stack">
          <div className="alert info"><div className="ai" /><div><div className="alert-hint">ساخت‌ها بلافاصله از خزانه و انبار کسر می‌شوند و در زمان واقعی پیش می‌روند.</div></div></div>
          {b.catalogue.map((item) => (
            <div className="card" key={item.key}>
              <div className="between" style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <div className="between"><div className="card-title" style={{ color: "var(--ink)", fontSize: 14 }}>{item.fa}</div><span className="pill">سطح {fnum(item.level)}</span></div>
                  <div className="row-sub" style={{ marginTop: 3 }}>{item.descFa}</div>
                  <div className="hint" style={{ marginTop: 4, color: "var(--steel)" }}>{item.effectFa}</div>
                </div>
                <IconFactory style={{ width: 22, height: 22, color: "var(--muted)" }} />
              </div>
              <div className="three" style={{ marginTop: 10 }}>
                <div className="kpi"><div className="k">هزینه</div><div className="v" style={{ fontSize: 13 }}>{money(item.cost.money)}</div></div>
                <div className="kpi"><div className="k">فولاد</div><div className="v" style={{ fontSize: 13 }}>{units(item.cost.steel * 1000)}</div></div>
                <div className="kpi"><div className="k">زمان</div><div className="v" style={{ fontSize: 13 }}>{fnum(item.cost.hours)} ساعت</div></div>
              </div>
              <button
                className="btn primary block" style={{ marginTop: 10 }}
                disabled={!!busy || !!item.active || item.level >= 5 || d.state.treasury < item.cost.money}
                onClick={() => build(item.key)}
              >
                {item.active ? `در حال ساخت · سطح ${fnum(item.active.target_level)}` : item.level >= 5 ? "حداکثر سطح" : d.state.treasury < item.cost.money ? "خزانه کافی نیست" : busy === item.key ? "در حال ثبت…" : "آغاز ساخت"}
              </button>
            </div>
          ))}
        </section>
      )}

      {tab === "tech" && (
        <section className="stack">
          {r.active && (
            <div className="alert info"><div className="ai" /><div><div className="alert-title">پژوهش در جریان</div><div className="alert-hint">{TECHS.find((t) => t.key === r.active!.tech)?.fa}</div></div></div>
          )}
          {r.catalogue.map((t) => (
            <div className="card" key={t.key}>
              <div className="between" style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <div className="between"><div className="card-title" style={{ color: "var(--ink)", fontSize: 14 }}>{t.fa}</div><span className="pill">{t.branchFa}</span></div>
                  <div className="row-sub" style={{ marginTop: 3 }}>{t.descFa}</div>
                </div>
                <IconFlask style={{ width: 22, height: 22, color: "var(--muted)" }} />
              </div>
              <div className="two" style={{ marginTop: 10 }}>
                <div className="kpi"><div className="k">هزینه</div><div className="v" style={{ fontSize: 13 }}>{money(t.cost.money)}</div></div>
                <div className="kpi"><div className="k">مدت</div><div className="v" style={{ fontSize: 13 }}>{fnum(t.cost.hours)} ساعت</div></div>
              </div>
              <button
                className={`btn block ${t.unlocked ? "ghost" : "primary"}`} style={{ marginTop: 10 }}
                disabled={t.unlocked || !!r.active || !!busy || d.state.treasury < t.cost.money}
                onClick={() => research(t.key)}
              >
                {t.unlocked ? "آزاد شده" : r.active ? "پژوهش دیگری در جریان است" : busy === t.key ? "…" : "آغاز پژوهش"}
              </button>
            </div>
          ))}
        </section>
      )}

      {tab === "tax" && (
        <section className="card">
          <div className="card-head"><div className="card-title">سیاست مالیاتی</div><span className="pill brass">{pct(tax * 100)}</span></div>
          <p className="row-sub" style={{ marginBottom: 12 }}>
            مالیات بالاتر درآمد دولت را زیاد می‌کند اما رضایت ملی و انطباق مالیاتی را کاهش می‌دهد.
          </p>
          <input type="range" min={5} max={45} step={1} value={tax} onChange={(e) => setTax(Number(e.target.value))} style={{ width: "100%", accentColor: "#c9a25c" }} />
          <div className="between" style={{ fontSize: 11, color: "var(--muted)" }}><span>۵٪</span><span>۴۵٪</span></div>
          <div className="two" style={{ marginTop: 14 }}>
            <div className="kpi"><div className="k">درآمد تخمینی</div><div className="v">{money((d.country.gdp * (tax / 100) / 365) * 0.9)}</div></div>
            <div className="kpi"><div className="k">رضایت</div><div className="v">{pct(d.state.satisfactionBp)}</div></div>
          </div>
          <button className="btn primary block" style={{ marginTop: 12 }} disabled={busy === "tax" || tax === Math.round(d.state.taxBp / 100)} onClick={saveTax}>
            {busy === "tax" ? "در حال ذخیره…" : "اعمال نرخ مالیات"}
          </button>
        </section>
      )}

      <p className="attribution">همه محاسبات روی سرور انجام می‌شود؛ اعداد این صفحه از وضعیت معتبر کشور شما می‌آید.</p>
    </div>
  );
}
