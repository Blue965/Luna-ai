import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@clerk/tanstack-react-start";
import { Loader2 } from "lucide-react";
import { LandingPage } from "@/components/luna/landing/landing-page";
import { AppShell } from "@/components/luna/app-shell";
import { AuthDialog } from "@/components/luna/auth-dialog";
import { useLunaStore } from "@/hooks/use-luna-store";
import { apiFetch } from "@/lib/api-client";
import type { AppPublicConfig, UserProfile } from "@/lib/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Luna AI — L'assistant IA pour Roblox Studio" },
      { name: "description", content: "Génère du Luau sécurisé, corrige tes bugs et construis des mécaniques de gameplay plus intelligentes pour Roblox Studio." },
      { property: "og:title", content: "Luna AI — Code plus vite. Crée sans limites." },
      { property: "og:description", content: "L'assistant IA conçu pour Roblox Studio : génération Luau sécurisée, débogage intelligent et conception de gameplay." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

function Home() {
  const { isLoaded, isSignedIn } = useAuth();
  const view = useLunaStore((s) => s.view);
  const authChecked = useLunaStore((s) => s.authChecked);
  const setAuthChecked = useLunaStore((s) => s.setAuthChecked);
  const setUser = useLunaStore((s) => s.setUser);
  const setConfig = useLunaStore((s) => s.setConfig);
  const hydrateFromHash = useLunaStore((s) => s.hydrateFromHash);

  useEffect(() => {
    hydrateFromHash();
    let cancelled = false;

    apiFetch("/api/config")
      .then(async (r) => { if (r.ok && !cancelled) setConfig((await r.json()) as AppPublicConfig); })
      .catch(() => undefined);

    const loadProfile = async () => {
      try {
        const response = await apiFetch("/api/user/profile");
        if (cancelled) return;
        // Seul un refus explicite (401) déconnecte : une erreur passagère ne doit
        // plus jeter l'utilisateur dehors (c'était la cause des déconnexions).
        if (response.ok) {
          const profile = (await response.json()) as UserProfile;
          if (cancelled) return;
          setUser(profile);
          const state = useLunaStore.getState();
          state.setAuthDialogOpen(false);
          if (state.view === "landing") state.setView("mission");
        } else if (response.status === 401) setUser(null);
      } catch {
        // réseau : on garde l'état actuel
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    };

    if (!isLoaded) return () => { cancelled = true; };

    if (!isSignedIn) {
      setUser(null);
      setAuthChecked(true);
      return () => { cancelled = true; };
    }

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [hydrateFromHash, isLoaded, isSignedIn, setAuthChecked, setConfig, setUser]);

  const isAppView = view !== "landing";

  if (!authChecked && isAppView) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-zinc-950">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" aria-label="Chargement de Luna AI" />
      </div>
    );
  }

  return (
    <>
      {isAppView ? <AppShell /> : <LandingPage />}
      <AuthDialog />
    </>
  );
}
