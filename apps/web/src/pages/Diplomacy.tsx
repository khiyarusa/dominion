import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import { fnum } from "../format";
import { Flag, Sheet } from "../ui";

interface Dip {
  offers: { id: number; from_country_id: number; from_name: string; type: string; direction: string; expires_at: string }[];
  treaties: { id: number; type: string; a_name: string; b_name: string; expires_at: string | null }[];
  wars: { id: number; a_name: string; b_name: string }[];
  alliance: { id: number; name: string; tag: string; role: string } | null;
  targets: { id: number; name_fa: string; iso2: string }[];
  offersFa: Record<string, string>;
}
interface Alliances {
  alliances: { id: number; name: string; tag: string; leader_name: string; members: number }[];
  mine: { alliance_id: number; role: string } | null;
  members: { name_fa: string; iso2: string; role: string }[];
}

const OFFER_FA: Record<string, string> = { nap: "عدم تعرض", ceasefire: "آتش‌بس", peace: "صلح" };

export function Diplomacy({ notify }: { notify: (m: string, t?: "ok" | "err") => void }) {
  const [tab, setTab] = useState<"offers" | "treaties" | "alliance">("offers");
  const [dip, setDip] = useState<Dip | null>(null);
  const [al, setAl] = useState<Alliances | null>(null);
  const [send, setSend] = useState(false);
  const [target, setTarget] = useState<number>(0);
  const [type, setType] = useState("nap");
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ name: "", tag: "" });

  async function load() {
    try {
      const [d, a] = await Promise.all([api<Dip>("/diplomacy"), api<Alliances>("/alliances")]);
      setDip(d); setAl(a);
      if (!target && d.targets[0]) setTarget(d.targets[0].id);
    } catch (e) { notify(errorFa(e), "err"); }
  }
  useEffect(() => { load(); }, []);

  async function respond(id: number, accept: boolean) {
    setBusy(`r-${id}`);
    try {
      await api(`/diplomacy/offers/${id}/respond`, { method: "POST", body: JSON.stringify({ accept }) });
      notify(accept ? "پیشنهاد پذیرفته شد." : "پیشنهاد رد شد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }
  async function offer() {
    setBusy("offer");
    try {
      await api("/diplomacy/offers", { method: "POST", body: JSON.stringify({ toCountryId: target, type }) });
      notify("پیشنهاد ارسال شد."); setSend(false); await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }
  async function allianceAction(body: any) {
    setBusy("al");
    try {
      await api("/alliances", { method: "POST", body: JSON.stringify(body) });
      notify("انجام شد."); setForm({ name: "", tag: "" }); await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy("");
  }

  if (!dip) return <div className="page"><div className="skeleton" style={{ height: 100 }} /><div className="skeleton" style={{ height: 240 }} /></div>;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">DIPLOMACY</div>
          <h1 className="h1">دیپلماسی</h1>
          <div className="sub">پیمان‌ها فقط با پذیرش صریح دو طرف فعال می‌شوند.</div>
        </div>
      </div>

      {dip.wars.length > 0 && (
        <div className="alert critical"><div className="ai" /><div><div className="alert-title">جنگ فعال</div><div className="alert-hint">{dip.wars.map((w) => `${w.a_name} × ${w.b_name}`).join(" · ")}</div></div></div>
      )}

      <div className="tabs">
        {([["offers", "پیشنهادها"], ["treaties", "پیمان‌ها"], ["alliance", "اتحاد"]] as [string, string][]).map(([k, fa]) => (
          <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k as any)}>{fa}</button>
        ))}
      </div>

      {tab === "offers" && (
        <section className="stack">
          <button className="btn primary block" onClick={() => setSend(true)}>ارسال پیشنهاد جدید</button>
          {dip.offers.length === 0 && <div className="empty">پیشنهاد فعالی وجود ندارد.</div>}
          {dip.offers.map((o) => (
            <div className="card" key={`${o.id}-${o.direction}`}>
              <div className="between">
                <div>
                  <div className="card-title" style={{ color: "var(--ink)", fontSize: 14 }}>
                    {o.direction === "in" ? `${o.from_name} پیشنهاد ${OFFER_FA[o.type] ?? o.type} داد` : `پیشنهاد شما به ${o.from_name}`}
                  </div>
                  <div className="row-sub">{o.direction === "in" ? "منتظر پاسخ شما" : "منتظر پاسخ طرف مقابل"}</div>
                </div>
                {o.direction === "in" ? (
                  <div className="btn-row" style={{ flex: "none" }}>
                    <button className="btn sm" disabled={busy === `r-${o.id}`} onClick={() => respond(o.id, true)}>پذیرش</button>
                    <button className="btn sm danger" disabled={busy === `r-${o.id}`} onClick={() => respond(o.id, false)}>رد</button>
                  </div>
                ) : <span className="pill">ارسال‌شده</span>}
              </div>
            </div>
          ))}
        </section>
      )}

      {tab === "treaties" && (
        <section className="card">
          <div className="card-head"><div className="card-title">پیمان‌های فعال</div></div>
          {dip.treaties.length === 0 && <div className="empty">پیمان فعالی ندارید.</div>}
          {dip.treaties.map((t) => (
            <div className="row" key={t.id}>
              <div className="row-main">
                <div className="row-title">{OFFER_FA[t.type] ?? t.type}</div>
                <div className="row-sub">{t.a_name} ↔ {t.b_name}</div>
              </div>
              <span className="pill">{t.expires_at ? "زمان‌دار" : "دائمی"}</span>
            </div>
          ))}
          <p className="hint" style={{ marginTop: 8 }}>آتش‌بس عملیات فعال را متوقف می‌کند؛ صلح مناطق اشغال‌شده را بازمی‌گرداند.</p>
        </section>
      )}

      {tab === "alliance" && (
        <section className="stack">
          {dip.alliance ? (
            <div className="card">
              <div className="between">
                <div>
                  <div className="card-title" style={{ color: "var(--ink)", fontSize: 15 }}>[{dip.alliance.tag}] {dip.alliance.name}</div>
                  <div className="row-sub">نقش شما: {dip.alliance.role === "leader" ? "رهبر" : "عضو"}</div>
                </div>
                <button className="btn sm danger" disabled={busy === "al"} onClick={() => allianceAction({ action: "leave" })}>خروج</button>
              </div>
              <div className="rowlist" style={{ marginTop: 8 }}>
                {al?.members.map((m) => (
                  <div className="row" key={m.name_fa}>
                    <Flag iso2={m.iso2} name={m.name_fa} />
                    <div className="row-main"><div className="row-title">{m.name_fa}</div><div className="row-sub">{m.role === "leader" ? "رهبر اتحاد" : "عضو"}</div></div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="card">
                <div className="card-title" style={{ color: "var(--ink)", marginBottom: 8 }}>ساخت اتحاد</div>
                <div className="two">
                  <input className="input" placeholder="نام اتحاد" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} />
                  <input className="input" placeholder="تگ (۲–۶)" value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase() })} dir="ltr" maxLength={6} />
                </div>
                <button className="btn primary block" style={{ marginTop: 8 }} disabled={busy === "al"} onClick={() => allianceAction({ name: form.name, tag: form.tag })}>تأسیس</button>
              </div>
              <div className="card">
                <div className="card-head"><div className="card-title">اتحادهای موجود</div><span className="pill">{fnum(al?.alliances.length ?? 0)}</span></div>
                {al?.alliances.length === 0 && <div className="hint">هنوز اتحادی ساخته نشده است.</div>}
                {al?.alliances.map((a) => (
                  <div className="row" key={a.id}>
                    <div className="row-main">
                      <div className="row-title">[{a.tag}] {a.name}</div>
                      <div className="row-sub">رهبر: {a.leader_name} · {fnum(a.members)} عضو</div>
                    </div>
                    <button className="btn sm" disabled={busy === "al"} onClick={() => allianceAction({ action: "join", allianceId: a.id })}>پیوستن</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <Sheet open={send} onClose={() => setSend(false)} title="پیشنهاد دیپلماتیک">
        <div className="stack">
          <div className="field">
            <label className="label">کشور مقصد</label>
            <select className="input" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
              {dip.targets.map((t) => <option key={t.id} value={t.id}>{t.name_fa}</option>)}
            </select>
          </div>
          <div className="chips">
            {["nap", "ceasefire", "peace"].map((x) => (
              <button key={x} className={`chip ${type === x ? "on" : ""}`} onClick={() => setType(x)}>{OFFER_FA[x]}</button>
            ))}
          </div>
          <button className="btn primary block" disabled={busy === "offer" || !target} onClick={offer}>ارسال پیشنهاد</button>
          <p className="hint">پیشنهاد ۴۸ ساعت اعتبار دارد و فقط با پذیرش طرف مقابل فعال می‌شود.</p>
        </div>
      </Sheet>
    </div>
  );
}
