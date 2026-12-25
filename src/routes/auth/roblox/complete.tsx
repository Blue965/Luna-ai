import { useClerk, useSignIn } from "@clerk/tanstack-react-start";
import { CheckCircle2, Gamepad2, Loader2, ShieldCheck, TriangleAlert } from "lucide-react";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { LunaLogo } from "@/components/luna/logo";

function authReturnPath(): string {
  if (typeof window === "undefined") return "/";
  try {
    const stored = sessionStorage.getItem("luna-auth-return");
    if (stored && stored.startsWith("/") && !stored.startsWith("//")) return stored;
  } catch {
    /* stockage indisponible */
  }
  return "/";
}

const ERROR_MESSAGES: Record<string, string> = {
  denied:
    "Tu as annulé la connexion Roblox. Aucun compte Luna n'a été créé et rien n'a été modifié.",
  not_configured:
    "La connexion Roblox n'est pas encore configurée sur le serveur. Ajoute ROBLOX_OAUTH_CLIENT_ID et ROBLOX_OAUTH_CLIENT_SECRET dans les variables d'environnement, puis relance le déploiement.",
  invalid_callback:
    "La réponse de Roblox est incomplète. Relance la connexion pour réessayer.",
  invalid_state:
    "La session de connexion a expiré ou n'est plus valide. Relance la connexion avec Roblox.",
  authorization_failed:
    "Roblox n'a pas autorisé la connexion. Relance la connexion pour réessayer.",
  exchange_failed:
    "Roblox n'a pas pu confirmer la connexion. Vérifie ta connexion et réessaie.",
  profile_failed:
    "Impossible de récupérer ton profil Roblox pour le moment. Réessaie dans quelques instants.",
  account_unavailable:
    "Impossible de préparer ton compte Luna pour le moment. Réessaie dans quelques instants.",
  session_failed:
    "La session Luna n'a pas pu être créée. Relance la connexion avec Roblox.",
  ticket_missing:
    "La session de connexion a expiré. Relance la connexion avec Roblox.",
  ticket_failed:
    "La session de connexion n'a pas pu être ouverte. Relance la connexion avec Roblox.",
  finalize_failed:
    "Ta session Luna n'a pas pu être finalisée. Relance la connexion avec Roblox.",
  unexpected:
    "Une erreur inattendue est survenue pendant la connexion. Relance la connexion avec Roblox.",
  invalid_desktop:
    "La demande de connexion depuis Luna Desktop est invalide. Relance la connexion depuis l'application.",
  desktop_handoff_failed:
    "La connexion a réussi mais Luna Desktop n'a pas pu récupérer ta session. Relance la connexion depuis l'application.",
};

function errorMessage(code: string | null): string {
  return (code && ERROR_MESSAGES[code]) || ERROR_MESSAGES.unexpected;
}

export const Route = createFileRoute("/auth/roblox/complete")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { error?: string; desktop?: boolean } => ({
    error: typeof search.error === "string" ? search.error.slice(0, 64) : undefined,
    desktop: search.desktop === "1" || search.desktop === "true" ? true : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Connexion Roblox — Luna AI" },
      { name: "description", content: "Finalisation de la connexion sécurisée avec Roblox." },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: RobloxOAuthCompletePage,
});

function RobloxOAuthCompletePage() {
  const search = Route.useSearch();
  const desktop = search.desktop === true;
  const [returnTo] = useState(authReturnPath);
  const initialError = typeof search.error === "string" ? search.error : null;
  const [errorCode, setErrorCode] = useState<string | null>(initialError);
  const [phase, setPhase] = useState<"loading" | "redirecting" | "error">(
    initialError ? "error" : "loading",
  );
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const startedRef = useRef(false);

  useEffect(() => {
    if (initialError || desktop || startedRef.current || !clerk.loaded) return;
    startedRef.current = true;

    void (async () => {
      try {
        const response = await fetch("/api/auth/roblox/ticket", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        const payload = (await response.json().catch(() => null)) as
          | { ticket?: unknown; code?: unknown }
          | null;

        if (!response.ok || typeof payload?.ticket !== "string" || !payload.ticket) {
          setErrorCode(payload?.code === "TICKET_MISSING" ? "ticket_missing" : "ticket_failed");
          setPhase("error");
          return;
        }

        const ticketResult = await signIn.ticket({ ticket: payload.ticket });
        if (ticketResult.error) {
          console.error(
            "[roblox-oauth] ticket Clerk refusé :",
            ticketResult.error.message,
          );
          setErrorCode("ticket_failed");
          setPhase("error");
          return;
        }
        if (signIn.status !== "complete") {
          setErrorCode("ticket_failed");
          setPhase("error");
          return;
        }

        setPhase("redirecting");
        let navigated = false;
        const finalizeResult = await signIn.finalize({
          navigate: ({ decorateUrl }) => {
            navigated = true;
            window.location.replace(decorateUrl(returnTo));
          },
        });
        if (finalizeResult.error) {
          console.error(
            "[roblox-oauth] finalisation Clerk impossible :",
            finalizeResult.error.message,
          );
          setErrorCode("finalize_failed");
          setPhase("error");
          return;
        }
        if (!navigated) window.location.replace(returnTo);
      } catch (error) {
        console.error(
          "[roblox-oauth] finalisation impossible :",
          error instanceof Error ? error.message : "erreur inconnue",
        );
        setErrorCode("unexpected");
        setPhase("error");
      }
    })();
  }, [clerk.loaded, desktop, initialError, returnTo, signIn]);

  const isError = phase === "error";

  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 py-10">
      <section
        aria-live="polite"
        className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-7 text-zinc-100 shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between gap-4">
          <LunaLogo />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-950/70 px-2.5 py-1 text-[11px] font-medium text-zinc-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            OAuth Roblox
          </span>
        </div>

        {isError ? (
          <div className="mt-6">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-400">
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-lg font-semibold tracking-tight text-zinc-50">
              Connexion Roblox interrompue
            </h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400">
              {errorMessage(errorCode)}
            </p>
            {desktop ? (
              <p className="mt-3 text-[12.5px] leading-relaxed text-zinc-500">
                Ferme cet onglet puis relance la connexion depuis Luna Desktop.
              </p>
            ) : null}
            <div className="mt-6 flex flex-col gap-2.5">
              {!desktop ? (
                <a
                  href="/api/auth/roblox/start"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900"
                >
                  <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                  Réessayer avec Roblox
                </a>
              ) : null}
              <a
                href={returnTo}
                className="inline-flex w-full items-center justify-center rounded-xl border border-zinc-700 bg-zinc-950/60 px-4 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
              >
                {returnTo === "/desktop" ? "Retour à Luna Desktop" : "Retour à Luna"}
              </a>
            </div>
          </div>
        ) : desktop ? (
          <div className="mt-8 flex flex-col items-center text-center">
            <CheckCircle2
              className="h-9 w-9 text-emerald-400"
              aria-hidden="true"
            />
            <h1 className="mt-4 text-lg font-semibold tracking-tight text-zinc-50">
              Connexion Roblox réussie
            </h1>
            <p className="mt-2 max-w-xs text-[13px] leading-relaxed text-zinc-400">
              Retourne dans Luna Desktop : ta session s&apos;ouvre automatiquement.
              Tu peux fermer cet onglet.
            </p>
          </div>
        ) : (
          <div className="mt-8 flex flex-col items-center text-center">
            <Loader2
              className="h-8 w-8 animate-spin text-violet-400"
              aria-label="Connexion en cours"
            />
            <h1 className="mt-4 text-lg font-semibold tracking-tight text-zinc-50">
              {phase === "redirecting"
                ? "Connexion réussie, ouverture de Luna…"
                : "Finalisation de ta connexion Roblox…"}
            </h1>
            <p className="mt-2 max-w-xs text-[13px] leading-relaxed text-zinc-400">
              Vérification de ton compte Roblox et ouverture de ta session sécurisée Luna.
            </p>
          </div>
        )}

        <p className="mt-7 border-t border-zinc-800 pt-4 text-[11.5px] leading-relaxed text-zinc-500">
          Luna AI utilise l&apos;authentification officielle OAuth 2.0 de Roblox (PKCE). Ton mot de
          passe Roblox n&apos;est jamais partagé avec Luna.
        </p>
      </section>
    </main>
  );
}
