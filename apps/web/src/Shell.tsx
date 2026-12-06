import type { ReactNode } from "react";
import type { Me } from "./types";
import { IconBell, IconCommand, IconEconomy, IconGear, IconMarket, IconWorld } from "./icons";
import { Flag } from "./ui";

const NAV = [
  { key: "dashboard", fa: "فرماندهی", Icon: IconCommand },
  { key: "economy", fa: "اقتصاد", Icon: IconEconomy },
  { key: "market", fa: "بازار", Icon: IconMarket },
  { key: "world", fa: "جهان", Icon: IconWorld },
];

export function Shell({
  me,
  route,
  go,
  children,
}: {
  me: Me;
  route: string;
  go: (r: string) => void;
  children: ReactNode;
}) {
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
        <button className="icon-btn bell-wrap" onClick={() => go("dashboard")} aria-label="هشدارها">
          <IconBell />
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
    </div>
  );
}
