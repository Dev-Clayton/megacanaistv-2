import { useCallback, useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

const APP_BUILD = 202612241400;
const VERSION_URL = "/updates/version.json";

type ReleaseInfo = {
  version?: string;
  build?: number;
  message?: string;
  mandatory?: boolean;
};

export function AppUpdateNotice() {
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(false);

  const checkForUpdate = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    setChecking(true);
    try {
      const response = await fetch(`${VERSION_URL}?_=${Date.now()}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return;
      const latest = (await response.json()) as ReleaseInfo;
      if (typeof latest.build === "number" && latest.build > APP_BUILD) setRelease(latest);
      else setRelease(null);
    } catch {
      // Falhas de rede não devem interromper a navegação.
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkForUpdate();
    const interval = window.setInterval(() => void checkForUpdate(), 5 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkForUpdate();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [checkForUpdate]);

  if (!release || (dismissed && !release.mandatory)) return null;

  return (
    <aside role="status" aria-live="polite" className="fixed inset-x-3 bottom-3 z-[100] mx-auto flex max-w-2xl flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-card p-4 shadow-2xl sm:inset-x-6">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
        <RefreshCw className={checking ? "size-5 animate-spin" : "size-5"} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold">Nova atualização disponível{release.version ? ` · v${release.version}` : ""}</p>
        <p className="text-sm text-muted-foreground">{release.message || "Atualize para receber as melhorias mais recentes do Mega Canais TV."}</p>
      </div>
      <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-full bg-primary px-5 py-2 text-sm font-bold text-primary-foreground transition hover:brightness-110">
        Atualizar agora
      </button>
      {!release.mandatory && (
        <button type="button" onClick={() => setDismissed(true)} className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label="Dispensar aviso de atualização">
          <X className="size-4" />
        </button>
      )}
    </aside>
  );
}
