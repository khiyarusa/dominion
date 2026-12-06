import { useEffect, useState, type ReactNode } from "react";
import { remaining } from "./format";

export function Flag({ iso2, name, lg }: { iso2: string; name: string; lg?: boolean }) {
  return (
    <img
      className={lg ? "flag lg" : "flag"}
      src={`/flags/${iso2.toLowerCase()}.png`}
      alt={name}
      width={lg ? 56 : 34}
      height={lg ? 38 : 24}
      loading="lazy"
    />
  );
}

export function Meter({ value, tone = "good" }: { value: number; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className={`meter ${tone}`}>
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Countdown({ to, onDone }: { to: string; onDone?: () => void }) {
  const [tick, setTick] = useState(0);
  const r = remaining(to, Date.now() + tick);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (r.hours <= 0) onDone?.();
  }, [r.hours]);
  return <span className="tnum">{r.text}</span>;
}

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grip" />
        <div className="between">
          <div>
            <div className="sheet-title">{title}</div>
            {subtitle && <div className="sub" style={{ marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="بستن">✕</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Splash() {
  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center" }}>
      <div className="stack" style={{ alignItems: "center", gap: 14 }}>
        <div className="brand-mark" style={{ width: 46, height: 46, fontSize: 18 }}>W3</div>
        <div className="brand-name" style={{ letterSpacing: "0.3em" }}>DOMINION</div>
        <div className="spin" />
      </div>
    </div>
  );
}

export function Empty({ title, hint, icon }: { title: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <div style={{ fontWeight: 650, color: "var(--ink-2)" }}>{title}</div>
      {hint && <div style={{ fontSize: 12 }}>{hint}</div>}
    </div>
  );
}

export function Toast({ msg, tone, onClose }: { msg: string; tone: "ok" | "err"; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 3800);
    return () => clearTimeout(t);
  }, [msg]);
  return <div className={`toast ${tone}`} role="status">{msg}</div>;
}
