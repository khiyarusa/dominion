import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import { Flag } from "../ui";
import { fcompact, fnum, money, since } from "../format";
import { newsText } from "./Dashboard";

interface NewsItem { id: number; category: string; template: string; payload: Record<string, unknown>; country: string | null; at: string }
interface RankRow { id: number; name_fa: string; iso2: string; gdp: number; treasury: number; stability_bp: number }

const CATS: Record<string, string> = { world: "جهان", construction: "ساخت", research: "پژوهش", market: "بازار", military: "نظامی", diplomacy: "دیپلماسی" };

export function World({ notify }: { notify: (m: string, t?: "ok" | "err") => void }) {
  const [tab, setTab] = useState<"news" | "ranks">("news");
  const [news, setNews] = useState<NewsItem[] | null>(null);
  const [ranks, setRanks] = useState<RankRow[] | null>(null);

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
          <div className="sub">هر خبر از یک رویداد واقعی ثبت‌شده در موتور بازی می‌آید.</div>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === "news" ? "on" : ""}`} onClick={() => setTab("news")}>اخبار</button>
        <button className={`tab ${tab === "ranks" ? "on" : ""}`} onClick={() => setTab("ranks")}>رنکینگ</button>
      </div>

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
              <div className="row" key={r.id}>
                <div style={{ width: 22, color: i < 3 ? "var(--brass)" : "var(--muted)", fontWeight: 700, textAlign: "center" }}>{fnum(i + 1)}</div>
                <Flag iso2={r.iso2} name={r.name_fa} />
                <div className="row-main">
                  <div className="row-title">{r.name_fa}</div>
                  <div className="row-sub">خزانه {money(r.treasury)}</div>
                </div>
                <div className="row-val">{fcompact(r.gdp)}</div>
              </div>
            ))}
          </div>
          {ranks?.length === 0 && <div className="empty">هنوز کشوری به حاکمیت بازیکنان درنیامده است. اولین باشید.</div>}
        </section>
      )}

      <p className="attribution">اخبار فقط از رویدادهای ثبت‌شده تولید می‌شوند؛ هیچ نتیجه‌ای ساختگی نیست. نقشه جهان در مرحله بعد اضافه می‌شود.</p>
    </div>
  );
}
