import { useEffect, useMemo, useState } from "react";
import { api, errorFa } from "./api";
import { Flag, Sheet } from "./ui";
import { fcompact, fnum } from "./format";

interface MapCountry {
  id: number; code: string; iso2: string; nameFa: string; owner: string | null;
  occupied: number; capitalOccupied: boolean; atWar: boolean; owned: boolean;
}
interface MapData {
  countries: MapCountry[];
  wars: { id: number; a_code: string; a_name: string; b_code: string; b_name: string; started_at?: string }[];
  stats: { owned: number; atWar: number; occupiedRegions: number; wars: number };
}
interface Shape { d: string; n: string }
interface MapFile { width: number; height: number; countries: Record<string, Shape> }

export function WorldMap({ notify }: { notify: (m: string, t?: "ok" | "err") => void }) {
  const [data, setData] = useState<MapData | null>(null);
  const [map, setMap] = useState<MapFile | null>(null);
  const [hover, setHover] = useState<MapCountry | null>(null);
  const [profile, setProfile] = useState<any | null>(null);
  const [open, setOpen] = useState(false);

  async function loadStatus() {
    try { setData(await api<MapData>("/world-map")); }
    catch (e) { notify(errorFa(e), "err"); }
  }
  useEffect(() => {
    fetch("/world-map.json").then((r) => r.json()).then(setMap).catch(() => undefined);
  }, []);
  useEffect(() => { loadStatus(); const t = setInterval(loadStatus, 60_000); return () => clearInterval(t); }, []);

  const byCode = useMemo(() => new Map((data?.countries ?? []).map((c) => [c.code, c])), [data]);

  async function openCountry(c: MapCountry) {
    try {
      setProfile(await api(`/profile/country/${c.id}`));
      setOpen(true);
    } catch (e) { notify(errorFa(e), "err"); }
  }

  const statusOf = (c?: MapCountry) => {
    if (!c || !c.owned) return "خاموش";
    if (c.capitalOccupied) return "پایتخت اشغال‌شده";
    if (c.atWar) return "در جنگ";
    if (c.occupied > 0) return `${fnum(c.occupied)} منطقه اشغال‌شده`;
    return "تحت کنترل";
  };

  return (
    <div className="stack">
      <section className="card map-card">
        <div className="between" style={{ marginBottom: 8 }}>
          <div>
            <div className="eyebrow">WORLD STATUS</div>
            <div className="card-title" style={{ color: "var(--ink)", fontSize: 15 }}>وضعیت زنده جهان</div>
          </div>
          <button className="icon-btn" onClick={loadStatus} aria-label="به‌روزرسانی">⟳</button>
        </div>

        {!map || !data ? (
          <div className="skeleton map-skeleton" />
        ) : (
          <div className="map-wrap">
            <svg viewBox={`0 0 ${map.width} ${map.height}`} className="worldmap" role="img" aria-label="نقشه وضعیت جهان">
              <defs>
                <pattern id="occ" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="6" height="6" fill="#33260f" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="#d8a23f" strokeWidth="1.5" opacity="0.75" />
                </pattern>
              </defs>
              {Object.entries(map.countries).map(([code, s]) => {
                const c = byCode.get(code);
                const cls = !c || !c.owned ? "mc unowned"
                  : c.capitalOccupied ? "mc capital"
                  : c.atWar ? "mc atwar"
                  : c.occupied > 0 ? "mc occupied"
                  : "mc owned";
                return (
                  <g key={code}>
                    <path
                      d={s.d}
                      className={cls}
                      onMouseEnter={() => setHover(c ?? null)}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => c && openCountry(c)}
                    >
                      <title>{`${c?.nameFa ?? s.n} — ${statusOf(c)}`}</title>
                    </path>
                    {c && c.occupied > 0 && <path d={s.d} className="mc-occ" pointerEvents="none" />}
                  </g>
                );
              })}
            </svg>
            <div className="map-hover">
              {hover ? (
                <>
                  <Flag iso2={hover.iso2} name={hover.nameFa} />
                  <b>{hover.nameFa}</b>
                  <span className={`pill ${hover.atWar ? "crit" : hover.occupied ? "brass" : hover.owned ? "teal" : ""}`}>{statusOf(hover)}</span>
                  {hover.owner && <span className="muted">{hover.owner}</span>}
                </>
              ) : (
                <span className="muted">برای جزئیات، کشور را لمس کنید.</span>
              )}
            </div>
          </div>
        )}

        <div className="map-legend">
          <span><i className="lg owned" /> تحت کنترل بازیکن</span>
          <span><i className="lg unowned" /> بدون فرمانده</span>
          <span><i className="lg atwar" /> در جنگ</span>
          <span><i className="lg occupied" /> منطقه اشغال‌شده</span>
          <span><i className="lg capital" /> پایتخت سقوط‌کرده</span>
        </div>

        {data && (
          <div className="three" style={{ marginTop: 10 }}>
            <div className="kpi"><div className="k">کشور فعال</div><div className="v">{fnum(data.stats.owned)} / ۱۹۶</div></div>
            <div className="kpi"><div className="k">جنگ فعال</div><div className="v crit">{fnum(data.stats.wars)}</div></div>
            <div className="kpi"><div className="k">منطقه اشغال‌شده</div><div className="v warnc">{fnum(data.stats.occupiedRegions)}</div></div>
          </div>
        )}
      </section>

      {data && data.wars.length > 0 && (
        <section className="card">
          <div className="card-head"><div className="card-title">جنگ‌های جاری</div><span className="pill crit">{fnum(data.wars.length)}</span></div>
          {data.wars.map((w) => (
            <div className="row" key={w.id}>
              <div className="row-main">
                <div className="row-title">{w.a_name} <span className="crit">×</span> {w.b_name}</div>
                <div className="row-sub">از {new Date(w.started_at ?? Date.now()).toLocaleDateString("fa-IR")}</div>
              </div>
              <span className="pill crit">درگیری</span>
            </div>
          ))}
        </section>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={profile?.country?.nameFa ?? ""} subtitle={profile ? `${profile.country.nameEn} · ${profile.country.iso2}` : ""}>
        {profile && (
          <>
            <div className="between">
              <Flag iso2={profile.country.iso2} name={profile.country.nameFa} lg />
              <div style={{ textAlign: "end" }}><div className="eyebrow">GDP</div><div style={{ fontWeight: 700 }}>{fcompact(profile.country.gdp)}</div></div>
              <div style={{ textAlign: "end" }}><div className="eyebrow">رتبه</div><div style={{ fontWeight: 700 }}>{profile.rank ? fnum(profile.rank) : "—"}</div></div>
            </div>
            <div className="three">
              <div className="kpi"><div className="k">پایداری</div><div className="v">{profile.state ? fnum(Math.round(profile.state.stabilityBp / 100)) + "٪" : "—"}</div></div>
              <div className="kpi"><div className="k">ارتش</div><div className="v">{profile.army.band}</div></div>
              <div className="kpi"><div className="k">مناطق</div><div className="v">{fnum(profile.regions.length)}</div></div>
            </div>
            <div className="row"><div className="row-main"><div className="row-title">فرمانده</div><div className="row-sub">{profile.owner ?? "کشور آزاد — قابل انتخاب"}</div></div>{profile.alliance && <span className="pill brass">[{profile.alliance.tag}]</span>}</div>
            <p className="hint">{profile.intelNote}</p>
          </>
        )}
      </Sheet>
    </div>
  );
}
