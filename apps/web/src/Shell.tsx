import { useEffect, useState, type ReactNode } from "react";
import type { Me } from "./types";
import { api } from "./api";
import { IconBell, IconCommand, IconEconomy, IconGear, IconHandshake, IconShield, IconWorld } from "./icons";
import { Flag, Sheet } from "./ui";
import { fa, since } from "./format";

const NAV = [
  { key: "dashboard", fa: "فرماندهی", Icon: IconCommand },
  { key: "economy", fa: "اقتصاد", Icon: IconEconomy },
  { key: "military", fa: "ارتش", Icon: IconShield },
  { key: "diplomacy", fa: "دیپلماسی", Icon: IconHandshake },
  { key: "world", fa: "جهان", Icon: IconWorld },
];

interface Notif {
  id: number; kind: string; severity: number; title_fa: string; body_fa: string; link: string | null; read_at: string | null; created_at: string;
}

export function Shell({ me, route, go, children, onUnread }: { me: Me; route: string; go: (r: string) => void; children: ReactNode; onUnread: (n: number) => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[] | null>(null);
  const [unread, setUnread] = useState(me.unread ?? 0);

  useEffect(() => setUnread(me.unread ?? 0), [me.unread]);

  async function openBell() {
    setOpen(true);
    try {
      const d = await api<{ notifications: Notif[]; unread: number }>("/notifications");
      setItems(d.notifications);
      setUnread(d.unread);
    } catch {
      setItems([]);
    }
  }
  async function markAll() {
    try {
      const d = await api<{ unread: number }>("/notifications/read", { method: "POST", body: "{}" });
      setUnread(d.unread);
      onUnread(d.unread);
      setItems((xs) => xs?.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })) ?? xs);
    } catch { /* ignore */ }
  }

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => go("dashboard")} aria-label="فرماندهی">
          <div className="brand-mark">W3</div>
          <div style={{ textAlign: "start" }}>
            <div className="brand-name">DOMINION</div>
            <div className="brand-sub">فرماندهی جهانی</div>
          </div>
        </button>
        <div className="topbar-spacer" />
        {me.country && (
          <button className="country-chip" onClick={() => go("dashboard")} aria-label="کشور من">
            <Flag iso2={me.country.iso2} name={me.country.nameFa} />
            <span>{me.country.nameFa}</span>
          </button>
        )}
        <button className="icon-btn bell-wrap" onClick={openBell} aria-label="اعلان‌ها">
          <IconBell />
          {unread > 0 && <span className="badge">{unread > 9 ? "۹+" : fa(unread)}</span>}
        </button>
        <button className="icon-btn" onClick={() => go("settings")} aria-label="تنظیمات">
          <IconGear />
        </button>
      </header>

      <nav className="bottomnav" aria-label="ناوبری اصلی">
        {NAV.map(({ key, fa, Icon }) => (
          <button key={key} className={`navitem ${route === key ? "active" : ""}`} onClick={() => go(key)} aria-current={route === key ? "page" : undefined}>
            <Icon />
            <span>{fa}</span>
          </button>
        ))}
      </nav>

      <main className="main">{children}</main>

      <Sheet open={open} onClose={() => setOpen(false)} title="اعلان‌ها" subtitle={unread > 0 ? `${unread} خوانده‌نشده` : "همه خوانده شده"}>
        <div className="between" style={{ marginBottom: 4 }}>
          <span className="hint">رویدادهای مهم کشور شما</span>
          <button className="btn sm ghost" onClick={markAll}>علامت‌گذاری همه</button>
        </div>
        {items === null && <div className="skeleton" style={{ height: 120 }} />}
        {items?.length === 0 && <div className="empty">اعلانی ندارید.</div>}
        <div className="timeline">
          {items?.map((n) => (
            <button key={n.id} className="tl-item" style={{ display: "block", width: "100%", textAlign: "start", opacity: n.read_at ? 0.6 : 1 }}
              onClick={() => { if (n.link) { go(n.link); setOpen(false); } }}>
              <div className="between">
                <div className="row-title" style={{ fontSize: 12.5 }}>{n.title_fa}</div>
                {!n.read_at && <span className="pill brass">جدید</span>}
              </div>
              <div className="row-sub">{n.body_fa}</div>
              <div className="hint">{since(n.created_at)}</div>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
