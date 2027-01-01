import { useAuth } from "@clerk/tanstack-react-start";
import { useEffect, useState } from "react";
import { Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useLunaStore } from "@/hooks/use-luna-store";
import { useDesktopThemeRoot } from "@/hooks/use-luna-theme";
import { LunaMark } from "@/components/luna/logo";
import type { AppPublicConfig, UserProfile } from "@/lib/types";
import { DesktopAuth } from "./desktop-auth";
import { DesktopShell } from "./desktop-shell";

import { DesktopFrame } from "./desktop-frame";

type Phase = "splash" | "auth" | "ready" | "error";

export function DesktopPage() {
  useDesktopThemeRoot();
  const [project, setProject] = useState("");
  return (
    <DesktopFrame project={project}>
      <DesktopContent onProjectChange={setProject} />
    </DesktopFrame>
  );
}

function DesktopContent({ onProjectChange }: { onProjectChange: (name: string) => void }) {
  const { isLoaded, isSignedIn } = useAuth();
  const user = useLunaStore((s) => s.user);
  const setUser = useLunaStore((s) => s.setUser);
  const setConfig = useLunaStore((s) => s.setConfig);
  const [phase, setPhase] = useState<Phase>("splash");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/config")
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        setConfig((await response.json()) as AppPublicConfig);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [setConfig]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      setUser(null);
      setPhase("auth");
      return;
    }
    let cancelled = false;
    setPhase("splash");
    void (async () => {
      try {
        const response = await apiFetch("/api/user/profile");
        if (cancelled) return;
        if (response.status === 401) {
          setUser(null);
          setPhase("auth");
          return;
        }
        if (!response.ok) throw new Error("profile");
        const profile = (await response.json()) as UserProfile;
        if (cancelled) return;
        setUser(profile);
        useLunaStore.setState({ missionId: null, missionSeed: null });
        useLunaStore.getState().setView("mission");
        setPhase("ready");
      } catch {
        if (!cancelled) setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, retry, setUser]);

  if (!isLoaded || phase === "splash") {
    return (
      <main className="dt-splash" aria-live="polite">
        <div className="dt-splash-orb" aria-hidden="true">
          <span />
          <LunaMark className="size-9" />
        </div>
        <strong>Luna Desktop</strong>
        <p>
          <Loader2 size={13} className="is-spinning" />
          Préparation de ton espace de travail…
        </p>
      </main>
    );
  }

  if (phase === "auth" || !isSignedIn) {
    return <DesktopAuth />;
  }

  if (phase === "error") {
    return (
      <main className="dt-splash" aria-live="polite">
        <div className="dt-splash-error">
          <TriangleAlert size={20} />
        </div>
        <strong>Impossible de charger ton profil Luna</strong>
        <p>Le serveur Luna n&apos;a pas répondu. Vérifie ta connexion puis réessaie.</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>
          <RefreshCw size={14} />
          Réessayer
        </button>
      </main>
    );
  }

  if (!user) {
    return <DesktopAuth />;
  }

  return <DesktopShell user={user} onProjectChange={onProjectChange} />;
}
