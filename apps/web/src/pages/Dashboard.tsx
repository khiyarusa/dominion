import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import type { DashboardData } from "../types";
import { Countdown, Flag, Meter } from "../ui";
import { fcompact, fnum, money, pct, since, units } from "../format";
import { BUILDINGS, TECHS } from "@dominion/core";
import { IconArrowDown, IconArrowUp, IconBolt, IconChevron, IconFactory, IconFlask, IconMarket } from "../icons";

export function Dashboard({ go }: { go: (r: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);

  async function load() {
    try {
      setData(await api<DashboardData>("/dashboard"));
      setErr("");
    } catch (e) {
      setErr(errorFa(e));
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 25_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  if (err && !data) return <div className="page"><div className="error">{err}</div></div>;
  if (!data) {
    return (
      <div className="page">
        <div className="skeleton" style={{ height: 150 }} />
        <div className="skeleton" style={{ height: 90 }} />
        <div className="skeleton" style={{ height: 150 }} />
      </div>
    );
  }

  const { country, state, flows, resources, alerts, orders, research, news, world } = data;
  const netDay = flows.net;
  const stabilityTone = state.stabilityBp < 3000 ? "bad" : state.stabilityBp < 5000 ? "warn" : "good";
  const satTone = state.satisfactionBp < 3000 ? "bad" : state.satisfactionBp < 5000 ? "warn" : "good";
  const treasuryTone = state.treasury < 0 ? "crit" : undefined;

  const activeBuild = orders[0];
  const activeBuildDef = activeBuild ? BUILDINGS.find((b) => b.key === activeBuild.key) : null;
  const activeTech = research ? TECHS.find((t) => t.key === research.tech) : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">COMMAND CENTRE · {country.code}</div>
          <h1 className="h1">{country.nameFa}</h1>
          <div className="sub">رتبه اقتصادی {world.rank ? fnum(world.rank) : "—"} از {fnum(world.owned)} کشور فعال</div>
        </div>
        <button className="icon-btn" onClick={load} aria-label="به‌روزرسانی">⟳</button>
      </div>

      {/* hero */}
      <section className="card hero">
        <div className="hero-top">
          <div>
            <div className="hero-label">خزانه ملی</div>
            <div className={`hero-value ${treasuryTone ?? ""}`}>{money(state.treasury)}</div>
            <div className={`delta ${netDay >= 0 ? "up" : "down"}`}>
              {netDay >= 0 ? <IconArrowUp /> : <IconArrowDown />}
              {money(Math.abs(netDay))} در روز
            </div>
          </div>
          <Flag iso2={country.iso2} name={country.nameFa} lg />
        </div>

        <div className="kpi-grid" style={{ marginTop: 14 }}>
          <div className="kpi"><div className="k">درآمد روزانه</div><div className="v pos">{fcompact(flows.revenue / 100)}</div></div>
          <div className="kpi"><div className="k">هزینه روزانه</div><div className="v crit">{fcompact(flows.costs / 100)}</div></div>
          <div className="kpi"><div className="k">تولید ناخالص</div><div className="v">{fcompact(country.gdp)}</div></div>
        </div>
        <div className="hint" style={{ marginTop: 6 }}>همه ارقام مالی به IRU</div>

        <div className="two" style={{ marginTop: 12 }}>
          <div>
            <div className="meter-row"><span>پایداری</span><span className="tnum">{pct(state.stabilityBp, 1)}</span></div>
            <Meter value={state.stabilityBp / 100} tone={stabilityTone} />
          </div>
          <div>
            <div className="meter-row"><span>رضایت ملی</span><span className="tnum">{pct(state.satisfactionBp, 1)}</span></div>
            <Meter value={state.satisfactionBp / 100} tone={satTone} />
          </div>
        </div>
      </section>

      {/* alerts / digest */}
      <section className="stack">
        {alerts.slice(0, 3).map((a, i) => (
          <div key={i} className={`alert ${a.severity}`}>
            <div className="ai" />
            <div style={{ flex: 1 }}>
              <div className="alert-title">{a.fa}</div>
              <div className="alert-hint">{a.hint}</div>
            </div>
            <IconChevron style={{ width: 16, height: 16, color: "var(--muted)", alignSelf: "center" }} />
          </div>
        ))}
      </section>

      {data.onboarding && !(data.onboarding.built && data.onboarding.army && data.onboarding.traded && data.onboarding.researched) && (
        <section className="card">
          <div className="card-head">
            <div className="card-title">قدم‌های اول فرماندهی</div>
            <span className="pill brass">
              {fnum([data.onboarding.built, data.onboarding.army, data.onboarding.traded, data.onboarding.researched].filter(Boolean).length)} / ۴
            </span>
          </div>
          {[
            { done: data.onboarding.built, fa: "اولین تأسیسات را بساز", hint: "اقتصاد ← ساخت", action: () => go("economy") },
            { done: data.onboarding.army, fa: "اولین یگان را استخدام کن", hint: "ارتش ← نیروها", action: () => go("military") },
            { done: data.onboarding.traded, fa: "اولین سفارش بازار را ثبت کن", hint: "بازار", action: () => go("market") },
            { done: data.onboarding.researched, fa: "اولین پژوهش را آغاز کن", hint: "اقتصاد ← پژوهش", action: () => go("economy") },
          ].map((s) => (
            <button key={s.fa} className="row" style={{ width: "100%", textAlign: "start", opacity: s.done ? 0.55 : 1 }} onClick={() => !s.done && s.action()}>
              <span style={{ width: 22, color: s.done ? "var(--teal)" : "var(--muted)", fontWeight: 700 }}>{s.done ? "✓" : "○"}</span>
              <div className="row-main">
                <div className="row-title" style={{ textDecoration: s.done ? "line-through" : "none" }}>{s.fa}</div>
                <div className="row-sub">{s.hint}</div>
              </div>
            </button>
          ))}
        </section>
      )}

      {/* active work */}
      <section className="card">
        <div className="card-head">
          <div className="card-title">کارهای در جریان</div>
          <button className="card-link" onClick={() => go("economy")}>مدیریت</button>
        </div>
        {!activeBuild && !activeTech && (
          <div className="empty" style={{ padding: 16 }}>
            <IconFactory style={{ width: 22, height: 22 }} />
            <div style={{ fontSize: 12 }}>ظرفیت تولید و پژوهش بیکار است.</div>
            <button className="btn sm" onClick={() => go("economy")}>شروع ساخت</button>
          </div>
        )}
        {activeBuild && (
          <div className="row">
            <div className="row-main">
              <div className="row-title">ساخت {activeBuildDef?.fa ?? activeBuild.key}</div>
              <div className="row-sub">سطح {fnum(activeBuild.target_level)} · {money(activeBuild.cost_money)}</div>
            </div>
            <Countdown to={activeBuild.complete_at} onDone={load} />
          </div>
        )}
        {research && activeTech && (
          <div className="row">
            <div className="row-main">
              <div className="row-title">{activeTech.fa}</div>
              <div className="row-sub">پژوهش · {activeTech.branchFa}</div>
            </div>
            <Countdown to={research.completeAt} onDone={load} />
          </div>
        )}
      </section>

      {/* resources */}
      <section className="card">
        <div className="card-head">
          <div className="card-title">منابع راهبردی</div>
          <button className="card-link" onClick={() => go("market")}>بازار</button>
        </div>
        <div className="rowlist">
          {resources.map((r) => (
            <div className="row" key={r.key}>
              <div className="row-main">
                <div className="row-title">{r.fa}</div>
                <div className="row-sub">
                  {r.netPerDay >= 0 ? "‎+ " : "‎− "}{units(Math.abs(r.netPerDay) * 1000)} {r.unit}/روز
                  {r.daysCover !== null && <span className="crit"> · {fnum(r.daysCover)} روز پوشش</span>}
                </div>
              </div>
              <div className="row-val">{units(r.amount)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* action rail */}
      <section className="three">
        <button className="btn" onClick={() => go("economy")}><IconFactory /> ساخت</button>
        <button className="btn" onClick={() => go("economy")}><IconFlask /> پژوهش</button>
        <button className="btn" onClick={() => go("market")}><IconMarket /> بازار</button>
      </section>

      {/* world pulse */}
      <section className="card">
        <div className="card-head">
          <div className="card-title">نبض جهان</div>
          <button className="card-link" onClick={() => go("world")}>همه اخبار</button>
        </div>
        {news.length === 0 && <div className="sub">هنوز رویدادی ثبت نشده است.</div>}
        <div className="timeline">
          {news.slice(0, 4).map((n) => (
            <div className="tl-item" key={n.id}>
              <div className="row-title" style={{ fontSize: 12.5 }}>{newsText(n)}</div>
              <div className="row-sub">{since(n.at)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function newsText(n: { template: string; payload: Record<string, unknown>; country?: string | null }): string {
  const p = n.payload as any;
  switch (n.template) {
    case "country.claimed":
      return `${p.country ?? n.country ?? "یک کشور"} توسط ${p.user ?? "یک فرمانده"} به حاکمیت درآمد.`;
    case "construction.start":
      return `ساخت ${BUILDINGS.find((b) => b.key === p.building)?.fa ?? p.building ?? "یک تأسیسات"} سطح ${p.level ?? ""} آغاز شد.`;
    case "construction.complete":
      return `ساخت ${BUILDINGS.find((b) => b.key === p.building)?.fa ?? p.building ?? "یک تأسیسات"} سطح ${p.level ?? ""} تکمیل شد.`;
    case "research.complete":
      return `پژوهش ${TECHS.find((t) => t.key === p.tech)?.fa ?? p.tech ?? "یک فناوری"} به نتیجه رسید.`;
    case "market.fill":
      return `معامله ${p.resource ?? ""}: ${fnum((p.quantity ?? 0) / 1000)} واحد.`;
    default:
      return n.template;
  }
}
