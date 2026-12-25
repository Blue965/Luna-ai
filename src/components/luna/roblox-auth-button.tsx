import { useEffect, useState, type ReactNode } from "react";
import { Gamepad2, Loader2 } from "lucide-react";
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

export function rememberAuthReturn(returnTo?: string): void {
  if (!returnTo || typeof window === "undefined") return;
  try {
    sessionStorage.setItem("luna-auth-return", returnTo);
  } catch {
    /* stockage indisponible : on garde la redirection par défaut */
  }
}

/**
 * Bouton officiel « Continuer avec Roblox » (OAuth Authorization Code + PKCE).
 * Toujours visible ; si les identifiants OAuth manquent côté serveur, un
 * message discret l'indique et le clic mène à la page d'explication.
 */
export function RobloxAuthButton({
  className,
  divider = false,
  dividerLabel = "ou avec ton email",
  label = "Continuer avec Roblox",
  returnTo,
  onRobloxClick,
  busy = false,
  disabled = false,
  notice,
}: {
  className?: string;
  divider?: boolean;
  dividerLabel?: string;
  label?: string;
  returnTo?: string;
  /** Si fourni, intercepte le clic (desktop : navigateur système + polling). */
  onRobloxClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Message additionnel affiché juste sous le bouton. */
  notice?: ReactNode;
}) {
  const configured = useRobloxOAuthConfigured();
  const blocked = busy || disabled;

  return (
    <div className={cn("w-full", className)}>
      <a
        href="/api/auth/roblox/start"
        aria-disabled={blocked || undefined}
        onClick={(event) => {
          if (!onRobloxClick) {
            rememberAuthReturn(returnTo);
            return;
          }
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          ) {
            return;
          }
          event.preventDefault();
          if (blocked) return;
          rememberAuthReturn(returnTo);
          onRobloxClick();
        }}
        className={cn(
          "inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300/10 bg-zinc-50 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900",
          blocked && "pointer-events-none opacity-60",
        )}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Gamepad2 className="h-4 w-4" aria-hidden="true" />
        )}
        {busy ? "Connexion Roblox en cours…" : label}
      </a>
      {notice}
      {configured === false ? (
        <p className="mt-2 text-center text-[11.5px] leading-relaxed text-amber-400/90">
          Connexion Roblox à configurer côté serveur : ajoute{" "}
          <code className="font-mono text-[11px] text-amber-300">ROBLOX_OAUTH_CLIENT_ID</code> et{" "}
          <code className="font-mono text-[11px] text-amber-300">ROBLOX_OAUTH_CLIENT_SECRET</code>.
        </p>
      ) : null}
      {divider ? (
        <div className="flex items-center gap-3 py-4 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
          {dividerLabel}
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
}
