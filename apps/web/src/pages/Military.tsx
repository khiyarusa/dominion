import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import { fcompact, fnum, money, pct } from "../format";
import { Countdown, Flag, Meter, Sheet } from "../ui";
import { IconShield } from "../icons";

interface UnitLine {
  key: string; fa: string; branchFa: string; descFa: string; quantity: number; readinessBp: number;
  attackPower: number; defensePower: number; upkeep: number;
  cost?: { money: number; steel: number; alu: number; rare: number };
}
interface Region {
  id: number; name_fa: string; kind: string; control_bp: number; occupier_country_id: number | null;
}
interface Op {
  id: number; stance: string; status: string; control_bp: number; control_start_bp: number; ticks: number;
  next_tick_at: string; attacker_country_id: number; defender_country_id: number;
  attacker_name: string; defender_name: string; region_name: string; region_kind: string;
  attacker_power: number; defender_power: number;
}
interface Target { country_id: number; country_name: string; iso2: string; region_id: number; region_name: string; kind: string }
interface MilData {
  country: { id: number; nameFa: string; iso2: string; gdp: number };
  launchCost: { money: number; oil: number };
  summary: { totalUnits: number; personnel: number; upkeep: number; readinessBp: number; attackPower: number; defensePower: number };
  units: UnitLine[];
  catalogue: (UnitLine & { cost: { money: number; steel: number; alu: number; rare: number; troops: number } })[];
  regions: Region[];
  operations: Op[];
  targets: Target[];
  wars: { id: number; a_name: string; b_name: string }[];
}

const STANCE = [
  { key: "attrition", fa: "فرسایش", desc: "تعادل قدرت و تلفات" },
  { key: "blitz", fa: "تهاجم سریع", desc: "کنترل سریع‌تر، تلفات بیشتر" },
  { key: "siege", fa: "محاصره", desc: "کندتر، پایدار و کم‌هزینه" },
];

const KIND_FA: Record<string, string> = { capital: "پایتخت", industrial: "صنعتی", agri: "کشاورزی", coastal: "کرانه", border: "مرز" };

export function Military({ notify, go }: { notify: (m: string, t?: "ok" | "err") => void; go: (r: string) => void }) {
  const [data, setData] = useState<MilData | null>(null);
  const [tab, setTab] = useState<"units" | "ops" | "land">("units");
  const [busy, setBusy] = useState("");
  const [launch, setLaunch] = useState(false);
  const [targetRegion, setTargetRegion] = useState<Target | null>(null);
  const [stance, setStance] = useState("attrition");
  const [picked, setPicked] = useState<Record<string, boolean>>({});

  async function load() {
    try {
      setData(await api<MilData>("/military"));
    } catch (e) {
      notify(errorFa(e), "err");
    }
  }
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);

  if (!data) return <div className="page"><div className="skeleton" style={{ height: 100 }} /><div className="skeleton" style={{ height: 260 }} /></div>;

  const s = data.summary;
  const mineOps = data.operations;
  const costOf = (key: string) => data.catalogue.find((c) => c.key === key)?.cost;

  async function recruit(key: string) {
    setBusy(key);
    try {
      await api("/military/recruit", { method: "POST", body: JSON.stringify({ type: key, batches: 1 }) });
      notify("نیروی جدید به خدمت درآمد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }

  async function decide(id: number, decision: string) {
    setBusy(`op-${id}`);
    try {
      await api(`/operations/${id}/decision`, { method: "POST", body: JSON.stringify({ decision }) });
      notify("فرمان ثبت شد؛ در تیک بعدی اعمال می‌شود.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }

  async function launchOp() {
    if (!targetRegion) return;
    const commitments: Record<string, number> = {};
    for (const [k, on] of Object.entries(picked)) {
      if (!on) continue;
      const u = data!.units.find((x) => x.key === k);
      if (u && u.quantity > 0) commitments[k] = u.quantity;
    }
    if (Object.keys(commitments).length === 0) { notify("حداقل یک یگان انتخاب کنید.", "err"); return; }
    setBusy("launch");
    try {
      await api("/operations", { method: "POST", body: JSON.stringify({ regionId: targetRegion.region_id, stance, commitments }) });
      notify("عملیات آغاز شد.");
      setLaunch(false); setTargetRegion(null); setPicked({});
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }

  const grouped = data.targets.reduce<Record<number, { name: string; iso2: string; regions: Target[] }>>((acc, t) => {
    if (!acc[t.country_id]) acc[t.country_id] = { name: t.country_name, iso2: t.iso2, regions: [] };
    acc[t.country_id]!.regions.push(t);
    return acc;
  }, {});

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">ARMED FORCES · {data.country.nameFa}</div>
          <h1 className="h1">ارتش و قلمرو</h1>
          <div className="sub">{fnum(s.personnel)} نفر · آمادگی {pct(s.readinessBp, 1)} · هزینه روزانه {money(s.upkeep)}</div>
        </div>
        <IconShield style={{ width: 26, height: 26, color: "var(--brass)" }} />
      </div>

      <section className="card hero">
        <div className="three">
          <div className="kpi"><div className="k">قدرت تهاجمی</div><div className="v">{fcompact(s.attackPower)}</div></div>
          <div className="kpi"><div className="k">قدرت دفاعی</div><div className="v">{fcompact(s.defensePower)}</div></div>
          <div className="kpi"><div className="k">یگان فعال</div><div className="v">{fnum(s.totalUnits)}</div></div>
        </div>
      </section>

      <div className="tabs">
        {([["units", "نیروها"], ["ops", "عملیات"], ["land", "قلمرو"]] as [string, string][]).map(([k, fa]) => (
          <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k as any)}>{fa}</button>
        ))}
      </div>

      {tab === "units" && (
        <section className="stack">
          {data.units.map((u) => (
            <div className="card" key={u.key}>
              <div className="between" style={{ alignItems: "flex-start", gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="between">
                    <b style={{ fontSize: 14 }}>{u.fa}</b>
                    <span className="pill">{u.branchFa}</span>
                  </div>
                  <div className="hint" style={{ marginTop: 2 }}>{u.descFa}</div>
                  <div className="hint" style={{ marginTop: 3 }}>نگهداری {money(u.upkeep)} در روز</div>
                </div>
                <div style={{ textAlign: "center", minWidth: 50 }}>
                  <div className="eyebrow">یگان</div>
                  <div style={{ fontSize: 22, fontWeight: 750, lineHeight: 1.2 }}>{fnum(u.quantity)}</div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 10, marginTop: 10 }}>
                <div style={{ flex: 1 }}>
                  <div className="meter-row"><span>آمادگی</span><span>{pct(u.readinessBp, 1)}</span></div>
                  <Meter value={u.readinessBp / 100} tone={u.readinessBp < 4000 ? "bad" : u.readinessBp < 6500 ? "warn" : "good"} />
                </div>
                <button className="btn sm primary" style={{ flex: "none" }} disabled={busy === u.key} onClick={() => recruit(u.key)}>
                  {busy === u.key ? "…" : `+۱۰ · ${money(costOf(u.key)?.money ?? 0)}`}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {tab === "ops" && (
        <section className="stack">
          {data.wars.length > 0 && (
            <div className="alert critical"><div className="ai" /><div>
              <div className="alert-title">در وضعیت جنگ</div>
              <div className="alert-hint">{data.wars.map((w) => `${w.a_name} × ${w.b_name}`).join(" · ")}</div>
            </div></div>
          )}
          <button className="btn primary block" onClick={() => setLaunch(true)}>آغاز عملیات جدید</button>
          {mineOps.length === 0 && <div className="empty">عملیات فعالی ندارید.</div>}
          {mineOps.map((op) => {
            const isAttacker = op.attacker_country_id === data.country.id;
            const progress = 100 - (op.control_bp / Math.max(1, op.control_start_bp)) * 100;
            return (
              <div className="card" key={op.id}>
                <div className="between">
                  <div>
                    <div className="card-title" style={{ color: "var(--ink)", fontSize: 14 }}>
                      {isAttacker ? `${op.defender_name} · ${op.region_name}` : `${op.attacker_name} · ${op.region_name}`}
                    </div>
                    <div className="row-sub">
                      {isAttacker ? "تهاجم شما" : "دفاع"} · {STANCE.find((x) => x.key === op.stance)?.fa} · تیک {fnum(op.ticks)}
                    </div>
                  </div>
                  <span className={`pill ${isAttacker ? "teal" : "crit"}`}>{isAttacker ? "مهاجم" : "مدافع"}</span>
                </div>
                <div className="meter-row" style={{ marginTop: 10 }}><span>پیشروی به سمت تصرف</span><span>{fnum(Math.max(0, Math.min(100, progress)))}٪</span></div>
                <Meter value={Math.max(0, Math.min(100, progress))} tone="warn" />
                <div className="between" style={{ marginTop: 8, fontSize: 11, color: "var(--muted)" }}>
                  <span>قدرت مهاجم {fcompact(op.attacker_power)} · مدافع {fcompact(op.defender_power)}</span>
                  <span>تیک بعدی: <Countdown to={op.next_tick_at} onDone={load} /></span>
                </div>
                <div className="btn-row" style={{ marginTop: 10 }}>
                  {isAttacker ? (
                    <>
                      <button className="btn sm" disabled={busy === `op-${op.id}`} onClick={() => decide(op.id, "press")}>فشار</button>
                      <button className="btn sm ghost" disabled={busy === `op-${op.id}`} onClick={() => decide(op.id, "hold")}>تثبیت</button>
                      <button className="btn sm danger" disabled={busy === `op-${op.id}`} onClick={() => decide(op.id, "withdraw")}>عقب‌نشینی</button>
                    </>
                  ) : (
                    <>
                      <button className="btn sm" disabled={busy === `op-${op.id}`} onClick={() => decide(op.id, "counter")}>ضدحمله</button>
                      <button className="btn sm ghost" disabled={busy === `op-${op.id}`} onClick={() => decide(op.id, "fortify")}>تحکیم</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {tab === "land" && (
        <section className="card">
          <div className="card-head"><div className="card-title">مناطق کشور</div><span className="pill">{fnum(data.regions.length)} منطقه</span></div>
          {data.regions.map((r) => (
            <div className="row" key={r.id}>
              <div className="row-main">
                <div className="row-title">{r.name_fa}</div>
                <div className="row-sub">{KIND_FA[r.kind] ?? r.kind} · {r.occupier_country_id ? <span className="crit">اشغال‌شده</span> : "تحت کنترل"}</div>
              </div>
              <div className="row-val">{pct(r.control_bp)}</div>
            </div>
          ))}
          <p className="hint" style={{ marginTop: 8 }}>اشغال هر منطقه، تولید آن منطقه را از کشور خارج می‌کند. با پیمان صلح، مناطق بازگردانده می‌شوند.</p>
        </section>
      )}

      <Sheet open={launch} onClose={() => { setLaunch(false); setTargetRegion(null); setPicked({}); }} title="آغاز عملیات" subtitle={`هزینه عملیات: ${money(data.launchCost.money)} + نفت`}>
        {!targetRegion ? (
          <div className="stack">
            {Object.keys(grouped).length === 0 && <div className="empty">کشور آزادِ قابل حمله‌ای وجود ندارد.</div>}
            {Object.entries(grouped).map(([id, g]) => (
              <div className="card" key={id} style={{ padding: 10 }}>
                <div className="between"><div className="row-title"><Flag iso2={g.iso2} name={g.name} /> {g.name}</div><span className="pill">{fnum(g.regions.length)} منطقه</span></div>
                <div className="chips" style={{ marginTop: 8 }}>
                  {g.regions.map((r) => (
                    <button key={r.region_id} className="chip" onClick={() => setTargetRegion(r)}>{r.region_name}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="stack">
            <div className="between">
              <div className="row-title">هدف: {targetRegion.country_name} / {targetRegion.region_name}</div>
              <button className="btn sm ghost" onClick={() => setTargetRegion(null)}>تغییر</button>
            </div>
            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>راهبرد</div>
              <div className="chips">
                {STANCE.map((x) => (
                  <button key={x.key} className={`chip ${stance === x.key ? "on" : ""}`} onClick={() => setStance(x.key)} title={x.desc}>{x.fa}</button>
                ))}
              </div>
            </div>
            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>یگان‌های اعزامی (همه موجودی انتخاب‌شده)</div>
              {data.units.filter((u) => u.quantity > 0).map((u) => (
                <label key={u.key} className="row" style={{ cursor: "pointer" }}>
                  <input type="checkbox" checked={!!picked[u.key]} onChange={(e) => setPicked((p) => ({ ...p, [u.key]: e.target.checked }))} />
                  <div className="row-main">
                    <div className="row-title">{u.fa}</div>
                    <div className="row-sub">{fnum(u.quantity)} یگان · آمادگی {pct(u.readinessBp)}</div>
                  </div>
                </label>
              ))}
              {data.units.every((u) => u.quantity === 0) && <div className="hint">هیچ یگانی ندارید؛ ابتدا از تب نیروها استخدام کنید.</div>}
            </div>
            <button className="btn primary block" disabled={busy === "launch"} onClick={launchOp}>{busy === "launch" ? "…" : "تأیید و آغاز عملیات"}</button>
            <p className="hint">عملیات هر ۵ دقیقه یک تیک می‌خورد. با تصرف پایتخت و ۳ منطقه، کشور دشمن سقوط می‌کند.</p>
          </div>
        )}
      </Sheet>
    </div>
  );
}
