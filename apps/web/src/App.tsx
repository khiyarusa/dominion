import { useCallback, useEffect, useState } from "react";
import { api, errorFa, setCsrf } from "./api";
import type { Me } from "./types";
import { Shell } from "./Shell";
import { Splash, Toast } from "./ui";
import { Auth } from "./pages/Auth";
import { Select } from "./pages/Select";
import { Dashboard } from "./pages/Dashboard";
import { Economy } from "./pages/Economy";
import { Market } from "./pages/Market";
import { World } from "./pages/World";
import { Settings } from "./pages/Settings";

const ROUTES = ["dashboard", "economy", "market", "world", "settings"];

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
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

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

  const current = me;

  const page =
    route === "economy" ? <Economy go={go} notify={notify} /> :
    route === "market" ? <Market notify={notify} /> :
    route === "world" ? <World notify={notify} /> :
    route === "settings" ? <Settings me={current} onLogout={() => { setMe({ user: null }); go("dashboard"); }} notify={notify} /> :
    <Dashboard go={go} />;

  return (
    <>
      <Shell me={current} route={route} go={go}>{page}</Shell>
      {toast && <Toast msg={toast.msg} tone={toast.tone} onClose={() => setToast(null)} />}
    </>
  );
}
