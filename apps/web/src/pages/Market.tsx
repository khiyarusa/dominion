import { useEffect, useState } from "react";
import { api, errorFa } from "../api";
import type { BookData } from "../types";
import { RESOURCES, type ResourceKey } from "@dominion/core";
import { fcompact, fnum, money, units } from "../format";
import { IconArrowDown, IconArrowUp } from "../icons";

export function Market({ notify }: { notify: (m: string, t?: "ok" | "err") => void }) {
  const [resource, setResource] = useState<ResourceKey>("steel");
  const [data, setData] = useState<BookData | null>(null);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [countryId, setCountryId] = useState<number>(0);

  async function load(res = resource) {
    try {
      const [book, dash] = await Promise.all([
        api<BookData>(`/market?resource=${res}`),
        api<{ country: { id: number }; state: { treasury: number } }>("/country"),
      ]);
      setData(book);
      setCountryId(dash.country.id);
    } catch (e) {
      notify(errorFa(e), "err");
    }
  }
  useEffect(() => { load(resource); }, [resource]);

  const meta = RESOURCES.find((r) => r.key === resource)!;
  const balance = data?.balances.find((b) => b.resource === resource)?.amount ?? 0;

  async function submit() {
    if (!data || !countryId) return;
    const p = Number(price.replace(/,/g, ""));
    const q = Number(qty.replace(/,/g, ""));
    if (!(p > 0) || !(q > 0)) { notify("قیمت و مقدار را وارد کنید.", "err"); return; }
    setBusy(true);
    try {
      await api("/market/orders", {
        method: "POST",
        body: JSON.stringify({
          countryId,
          resource,
          side,
          price: Math.round(p),
          quantity: Math.round(q * 1000),
        }),
      });
      notify("سفارش ثبت شد.");
      setPrice(""); setQty("");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy(false);
  }

  async function cancel(id: number) {
    try {
      await api(`/market/orders/${id}/cancel`, { method: "POST" });
      notify("سفارش لغو شد.");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">MARKET</div>
          <h1 className="h1">بازار بین‌المللی</h1>
          <div className="sub">قیمت را عرضه و تقاضای کشورها تعیین می‌کند.</div>
        </div>
      </div>

      {data?.currency && (
        <div className="hint">۱ اعتبار = {fnum(data.currency.localPerCredit, 2)} {data.currency.code} · قیمت‌ها به اعتبار</div>
      )}
      <div className="chips" style={{ flexWrap: "nowrap", overflowX: "auto" }}>
        {RESOURCES.map((r) => (
          <button key={r.key} className={`chip ${resource === r.key ? "on" : ""}`} onClick={() => setResource(r.key)}>{r.fa}</button>
        ))}
      </div>

      {!data ? (
        <div className="stack"><div className="skeleton" style={{ height: 180 }} /><div className="skeleton" style={{ height: 240 }} /></div>
      ) : (
        <>
          <section className="card">
            <div className="between">
              <div>
                <div className="eyebrow">آخرین قیمت / واحد</div>
                <div style={{ fontSize: 22, fontWeight: 750 }}>{data.book.lastPrice ? money(data.book.lastPrice) : "—"}</div>
              </div>
              <div style={{ textAlign: "end" }}>
                <div className="eyebrow">حجم ۲۴ ساعت</div>
                <div style={{ fontWeight: 700 }}>{units(data.book.volume24h)} <span className="muted" style={{ fontSize: 10 }}>{meta.unit}</span></div>
              </div>
            </div>

            <div className="book" style={{ marginTop: 12 }}>
              <div className="book-col">
                <div className="book-head">خریداران · {meta.unit}</div>
                {data.book.buys.length === 0 && <div className="book-row">—</div>}
                {data.book.buys.map((o) => (
                  <div className="book-row buy" key={o.id}>
                    <span className="q">{units((o.quantity - o.filled) * 1000)}</span>
                    <span className="p">{money(o.price)}</span>
                  </div>
                ))}
              </div>
              <div className="book-col">
                <div className="book-head">فروشندگان · {meta.unit}</div>
                {data.book.sells.length === 0 && <div className="book-row">—</div>}
                {data.book.sells.map((o) => (
                  <div className="book-row sell" key={o.id}>
                    <span className="q">{units((o.quantity - o.filled) * 1000)}</span>
                    <span className="p">{money(o.price)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>کارمزد بازار {fnum(data.feeBp / 100, 1)}٪ از فروشنده گرفته می‌شود.</div>
          </section>

          <section className="card">
            <div className="card-head">
              <div className="card-title">ثبت سفارش</div>
              <span className="pill">موجودی: {units(balance)} {meta.unit}</span>
            </div>
            <div className="tabs" style={{ marginBottom: 10 }}>
              <button className={`tab ${side === "buy" ? "on" : ""}`} onClick={() => setSide("buy")}><IconArrowDown style={{ width: 14, height: 14 }} /> خرید</button>
              <button className={`tab ${side === "sell" ? "on" : ""}`} onClick={() => setSide("sell")}><IconArrowUp style={{ width: 14, height: 14 }} /> فروش</button>
            </div>
            <div className="two">
              <div className="field">
                <label className="label">قیمت هر واحد (اعتبار)</label>
                <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="مثلاً 120.50" dir="ltr" />
              </div>
              <div className="field">
                <label className="label">مقدار ({meta.unit})</label>
                <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="مثلاً 500" dir="ltr" />
              </div>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              {side === "buy"
                ? `مجموع تقریبی: ${money(Math.round((Number(price) || 0) * (Number(qty) || 0)))} از خزانه بلوکه می‌شود.`
                : `این مقدار از انبار شما بلوکه می‌شود.`}
            </div>
            <button className="btn primary block" style={{ marginTop: 10 }} disabled={busy} onClick={submit}>
              {busy ? "در حال ثبت…" : side === "buy" ? "ثبت سفارش خرید" : "ثبت سفارش فروش"}
            </button>
          </section>

          <section className="card">
            <div className="card-head"><div className="card-title">سفارش‌های من</div></div>
            {data.mine.length === 0 && <div className="hint">سفارش فعالی ندارید.</div>}
            <div className="rowlist">
              {data.mine.map((o) => (
                <div className="row" key={o.id}>
                  <div className="row-main">
                    <div className="row-title">{o.side === "buy" ? "خرید" : "فروش"} · {money(o.price)}</div>
                    <div className="row-sub">{units((o.quantity - o.filled) * 1000)} از {units(o.quantity * 1000)} باقی‌مانده</div>
                  </div>
                  <button className="btn sm ghost" onClick={() => cancel(o.id)}>لغو</button>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
