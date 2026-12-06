import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import { Flag, Sheet } from "../ui";
import { ChatPanel } from "../ChatPanel";
import { WorldMap } from "../WorldMap";
import { fa, fcompact, fnum, money, since } from "../format";
import { newsText } from "./Dashboard";

interface NewsItem { id: number; category: string; template: string; payload: Record<string, unknown>; country: string | null; at: string }
interface RankRow { id: number; name_fa: string; iso2: string; gdp: number; treasury: number; stability_bp: number }

const CATS: Record<string, string> = { world: "جهان", construction: "ساخت", research: "پژوهش", market: "بازار", military: "نظامی", diplomacy: "دیپلماسی" };

export function World({ notify, me }: { notify: (m: string, t?: "ok" | "err") => void; me: string }) {
  const [tab, setTab] = useState<"map" | "news" | "ranks" | "chat">("map");
  const [news, setNews] = useState<NewsItem[] | null>(null);
  const [ranks, setRanks] = useState<RankRow[] | null>(null);
  const [profile, setProfile] = useState<any | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);

  async function openProfile(id: number) {
    try { setProfile(await api(`/profile/country/${id}`)); setProfileOpen(true); }
    catch (e) { notify(errorFa(e), "err"); }
  }

  useEffect(() => {
    Promise.all([api<{ news: NewsItem[] }>("/news"), api<{ rankings: RankRow[] }>("/rankings")])
      .then(([n, r]) => { setNews(n.news); setRanks(r.rankings); })
      .catch((e) => notify(errorFa(e), "err"));
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">THE WORLD</div>
          <h1 className="h1">جهان</h1>
          <div className="sub">جنگ‌ها، اشغال‌ها و تغییر قدرت‌ها؛ مستقیم از وضعیت جهان.</div>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === "map" ? "on" : ""}`} onClick={() => setTab("map")}>نقشه</button>
        <button className={`tab ${tab === "news" ? "on" : ""}`} onClick={() => setTab("news")}>اخبار</button>
        <button className={`tab ${tab === "ranks" ? "on" : ""}`} onClick={() => setTab("ranks")}>رنکینگ</button>
        <button className={`tab ${tab === "chat" ? "on" : ""}`} onClick={() => setTab("chat")}>گفتگو</button>
      </div>

      {tab === "map" && <WorldMap notify={notify} />}
      {tab === "chat" && <ChatPanel me={me} notify={notify} />}

      {tab === "news" && (
        <section className="card">
          {!news && <div className="stack">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 52 }} />)}</div>}
          {news && news.length === 0 && <div className="empty">هنوز رویدادی در جهان ثبت نشده است.</div>}
          <div className="timeline">
            {news?.map((n) => (
              <div className="tl-item" key={n.id}>
                <div className="between">
                  <div className="row-title" style={{ fontSize: 13 }}>{newsText(n)}</div>
                  <span className="pill sm">{CATS[n.category] ?? n.category}</span>
                </div>
                <div className="row-sub">{since(n.at)}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "ranks" && (
        <section className="card">
          <div className="card-head"><div className="card-title">قدرت اقتصادی کشورهای فعال</div></div>
          {!ranks && <div className="skeleton" style={{ height: 160 }} />}
          <div className="rowlist">
            {ranks?.map((r, i) => (
              <button className="row" key={r.id} style={{ width: "100%", textAlign: "start" }} onClick={() => openProfile(r.id)}>
                <div style={{ width: 22, color: i < 3 ? "var(--brass)" : "var(--muted)", fontWeight: 700, textAlign: "center" }}>{fnum(i + 1)}</div>
                <Flag iso2={r.iso2} name={r.name_fa} />
                <div className="row-main">
                  <div className="row-title">{r.name_fa}</div>
                  <div className="row-sub">خزانه {money(r.treasury)}</div>
                </div>
                <div className="row-val">{fcompact(r.gdp)}</div>
              </button>
            ))}
          </div>
          {ranks?.length === 0 && <div className="empty">هنوز کشوری به حاکمیت بازیکنان درنیامده است. اولین باشید.</div>}
        </section>
      )}

      <p className="attribution">اخبار فقط از رویدادهای ثبت‌شده تولید می‌شوند؛ هیچ نتیجه‌ای ساختگی نیست. نقشه جهان در مرحله بعد اضافه می‌شود.</p>

      <Sheet open={profileOpen} onClose={() => setProfileOpen(false)} title={profile?.country?.nameFa ?? ""} subtitle={profile ? `${profile.country.nameEn} · ${profile.country.iso2}` : ""}>
        {profile && (
          <>
            <div className="between">
              <Flag iso2={profile.country.iso2} name={profile.country.nameFa} lg />
              <div style={{ textAlign: "end" }}><div className="eyebrow">GDP</div><div style={{ fontWeight: 700 }}>{fcompact(profile.country.gdp)}</div></div>
              <div style={{ textAlign: "end" }}><div className="eyebrow">رتبه</div><div style={{ fontWeight: 700 }}>{profile.rank ? fnum(profile.rank) : "—"}</div></div>
            </div>
            <div className="three">
              <div className="kpi"><div className="k">پایداری</div><div className="v">{profile.state ? fa(Math.round(profile.state.stabilityBp / 100)) + "٪" : "—"}</div></div>
              <div className="kpi"><div className="k">ارتش</div><div className="v">{profile.army.band}</div></div>
              <div className="kpi"><div className="k">پیمان‌ها</div><div className="v">{fnum(profile.treaties)}</div></div>
            </div>
            <div className="row"><div className="row-main"><div className="row-title">فرمانده</div><div className="row-sub">{profile.owner ?? "کشور آزاد"}</div></div>{profile.alliance && <span className="pill brass">[{profile.alliance.tag}] {profile.alliance.name}</span>}</div>
            <div>
              <div className="eyebrow" style={{ marginBottom: 4 }}>مناطق</div>
              <div className="chips">{profile.regions.map((r: any) => <span key={r.name} className={`chip sm ${r.occupied ? "" : "on"}`}>{r.name}{r.occupied ? " · اشغال" : ""}</span>)}</div>
            </div>
            <p className="hint">{profile.intelNote}</p>
          </>
        )}
      </Sheet>
    </div>
  );
}
