import { useEffect, useState } from "react";
import { Gamepad2 } from "lucide-react";
import { useLunaStore } from "@/hooks/use-luna-store";
import { cn } from "@/lib/utils";
import type { AppPublicConfig } from "@/lib/types";

/** Lit /api/config une fois si le store ne l'a pas encore chargé. */
export function useRobloxOAuthConfigured(): boolean | null {
  const config = useLunaStore((s) => s.config);
  const setConfig = useLunaStore((s) => s.setConfig);
  const [fetched, setFetched] = useState<boolean | null>(null);

  useEffect(() => {
    if (config) return;
    let cancelled = false;
    fetch("/api/config")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as AppPublicConfig;
      })
      .then((data) => {
        if (cancelled) return;
        if (data && typeof data.robloxOAuthConfigured === "boolean") {
          setConfig(data);
          setFetched(data.robloxOAuthConfigured);
        } else {
          setFetched(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFetched(false);
      });
    return () => {
      cancelled = true;
    };
  }, [config, setConfig]);

  if (config) return config.robloxOAuthConfigured;
  return fetched;
}

/**
 * Bouton officiel « Continuer avec Roblox » (OAuth Authorization Code + PKCE).
 * Masqué tant que les identifiants OAuth ne sont pas configurés côté serveur.
 */
export function RobloxAuthButton({
  className,
  divider = false,
  label = "Continuer avec Roblox",
}: {
  className?: string;
  divider?: boolean;
  label?: string;
}) {
  const configured = useRobloxOAuthConfigured();
  if (configured !== true) return null;

  return (
    <div className={cn("w-full", className)}>
      <a
        href="/api/auth/roblox/start"
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300/10 bg-zinc-50 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900"
      >
        <Gamepad2 className="h-4 w-4" aria-hidden="true" />
        {label}
      </a>
      {divider ? (
        <div className="flex items-center gap-3 py-4 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
          ou avec ton email
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
}
