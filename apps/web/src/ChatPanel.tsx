import { useEffect, useRef, useState } from "react";
import { api, errorFa } from "./api";
import { Flag } from "./ui";
import { relativeTime } from "@dominion/core";

interface Msg {
  id: number; body: string; created_at: string; user_id: number; handle: string; display_name: string;
  country_name: string | null; iso2: string | null;
}
interface Channels { global: boolean; alliance: boolean; allianceName: string | null; dmTargets: { id: number; name_fa: string; iso2: string }[] }
interface ChatData { channel: string; title: string; messages: Msg[]; channels: Channels }

export function ChatPanel({ me, notify }: { me: string; notify: (m: string, t?: "ok" | "err") => void }) {
  const [channel, setChannel] = useState("global");
  const [data, setData] = useState<ChatData | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  async function load(ch = channel, quiet = false) {
    try {
      const d = await api<ChatData>(`/chat?channel=${encodeURIComponent(ch)}`);
      setData(d);
      if (!quiet) setTimeout(() => endRef.current?.scrollIntoView({ block: "end" }), 50);
    } catch (e) {
      if (!quiet) notify(errorFa(e), "err");
    }
  }

  useEffect(() => { load(channel); }, [channel]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") load(channel, true); }, 8000);
    return () => clearInterval(t);
  }, [channel]);

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await api("/chat", { method: "POST", body: JSON.stringify({ channel, body }) });
      setText("");
      await load();
    } catch (e) { notify(errorFa(e), "err"); }
    setBusy(false);
  }

  async function report(id: number) {
    const reason = prompt("دلیل گزارش این پیام:");
    if (!reason) return;
    try { await api(`/chat/${id}/report`, { method: "POST", body: JSON.stringify({ reason }) }); notify("گزارش ثبت شد."); }
    catch (e) { notify(errorFa(e), "err"); }
  }
  async function remove(id: number) {
    try { await api(`/chat/${id}/delete`, { method: "POST", body: "{}" }); await load(); }
    catch (e) { notify(errorFa(e), "err"); }
  }

  const channels = data?.channels;
  return (
    <section className="card" style={{ padding: 0 }}>
      <div style={{ padding: "10px 12px", borderBottom: "1px solid var(--line)" }}>
        <div className="chips" style={{ flexWrap: "nowrap", overflowX: "auto" }}>
          <button className={`chip ${channel === "global" ? "on" : ""}`} onClick={() => setChannel("global")}>جهانی</button>
          {channels?.alliance && (
            <button className={`chip ${channel === "alliance" ? "on" : ""}`} onClick={() => setChannel("alliance")}>{channels.allianceName ?? "اتحاد"}</button>
          )}
          {channels?.dmTargets.slice(0, 6).map((t) => (
            <button key={t.id} className={`chip ${channel === `dm:${t.id}` ? "on" : ""}`} onClick={() => setChannel(`dm:${t.id}`)}>✉ {t.name_fa}</button>
          ))}
        </div>
        <div className="sub" style={{ marginTop: 6 }}>{data?.title ?? "…"} · هر ۸ ثانیه به‌روز می‌شود</div>
      </div>

      <div className="chat-list">
        {!data && <div className="skeleton" style={{ height: 160, margin: 12 }} />}
        {data?.messages.length === 0 && <div className="empty">هنوز پیامی نیست؛ اولین نفر باشید.</div>}
        {data?.messages.map((m) => {
          const mine = m.handle === me;
          return (
            <div key={m.id} className={`msg ${mine ? "mine" : ""}`}>
              <div className="msg-head">
                {m.iso2 && <Flag iso2={m.iso2} name={m.country_name ?? m.handle} />}
                <b>{m.handle}</b>
                <span>{m.country_name ?? "بدون کشور"}</span>
                <span className="muted">{relativeTime(m.created_at)}</span>
              </div>
              <div className="msg-body">{m.body}</div>
              <div className="msg-actions">
                {mine ? <button onClick={() => remove(m.id)} title="حذف">✕</button> : <button onClick={() => report(m.id)} title="گزارش">⚑</button>}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="chat-input">
        <input
          className="input"
          value={text}
          maxLength={280}
          placeholder="پیام… (حداکثر ۲۸۰ کاراکتر)"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <button className="btn primary" disabled={busy || !text.trim()} onClick={send}>ارسال</button>
      </div>
    </section>
  );
}
