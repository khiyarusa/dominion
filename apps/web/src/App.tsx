import { useCallback, useEffect, useState } from "react";
import { api, errorFa, setCsrf } from "./api";
import type { Me } from "./types";
import { Shell } from "./Shell";
import { Splash, Toast } from "./ui";
import { Tutorial } from "./Tutorial";
import { Auth } from "./pages/Auth";
import { Select } from "./pages/Select";
import { Dashboard } from "./pages/Dashboard";
import { Economy } from "./pages/Economy";
import { Market } from "./pages/Market";
import { World } from "./pages/World";
import { Settings } from "./pages/Settings";
import { Military } from "./pages/Military";
import { Diplomacy } from "./pages/Diplomacy";

const ROUTES = ["dashboard", "economy", "market", "military", "diplomacy", "world", "settings"];

function readRoute(): string {
  const h = location.hash.replace(/^#\/?/, "").split("?")[0]!;
  return ROUTES.includes(h) ? h : "dashboard";
}

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [route, setRoute] = useState(readRoute());
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const notify = useCallback((msg: string, tone: "ok" | "err" = "ok") => setToast({ msg, tone }), []);

  const refresh = useCallback(async () => {
    try {
      const m = await api<Me>("/me");
      setCsrf(m.csrf);
      setMe(m);
    } catch {
      setMe({ user: null });
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    const onLost = () => refresh();
    window.addEventListener("dominion:no-country", onLost);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("dominion:no-country", onLost);
    };
  }, [refresh]);

  const go = useCallback((r: string) => {
    location.hash = `#/${r}`;
    setRoute(r);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  if (me === undefined) return <Splash />;

  if (!me || !me.user) {
    return <Auth onDone={refresh} />;
  }

  if (!me.country) {
    return <Select onDone={refresh} />;
  }

  if (me.tutorialDone === false) {
    return (
      <Tutorial
        country={me.country.nameFa}
        onDone={async () => {
          try { await api("/tutorial/done", { method: "POST", body: "{}" }); } catch { /* ignore */ }
          await refresh();
        }}
      />
    );
  }

  const current = me;

  const page =
    route === "economy" ? <Economy go={go} notify={notify} /> :
    route === "market" ? <Market notify={notify} /> :
    route === "military" ? <Military notify={notify} go={go} /> :
    route === "diplomacy" ? <Diplomacy notify={notify} /> :
    route === "world" ? <World notify={notify} me={current.user?.handle ?? ""} /> :
    route === "settings" ? <Settings me={current} onLogout={() => { setMe({ user: null }); go("dashboard"); }} notify={notify} /> :
    <Dashboard go={go} />;

  return (
    <>
      <Shell me={current} route={route} go={go} onUnread={(n) => setMe((m) => (m ? { ...m, unread: n } : m))}>{page}</Shell>
      {toast && <Toast msg={toast.msg} tone={toast.tone} onClose={() => setToast(null)} />}
    </>
  );
}
