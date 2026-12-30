/**
 * Paramètres → Fournisseurs IA : connexion « Sign in with ChatGPT ».
 *
 * Le flux OAuth et les jetons vivent uniquement dans Luna Desktop (Rust) ;
 * cette carte ne reçoit que le statut public des comptes et le catalogue des
 * modèles inclus dans l'abonnement.
 */
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { setCachedChatGptModels } from "@/lib/chatgpt-models";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-download";
import {
  cancelChatGptSignIn,
  DesktopUpdateRequired,
  chatGptListModels,
  chatGptSetActive,
  chatGptSignIn,
  chatGptSignOut,
  chatGptStatus,
  notifyChatGptStatusChanged,
  openChatGptUsage,
  type ChatGptAccount,
  type ChatGptModel,
  type ChatGptStatus,
} from "@/lib/desktop-chatgpt";
import {
  isLunaDesktop,
  normalizeDesktopError,
} from "@/lib/desktop-bridge";

const WELCOME_STORAGE_KEY = "luna.chatgpt.welcome.v1";

type BusyAction =
  | "signin"
  | `signout:${string}`
  | `active:${string}`
  | "models";

export function ChatGptPlanCard() {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  const [status, setStatus] = useState<ChatGptStatus | null>(null);
  const [models, setModels] = useState<ChatGptModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsUpdate, setNeedsUpdate] = useState(false);
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);

  const activeAccount =
    status?.accounts.find((account) => account.key === status.activeKey) ??
    null;
  const activeUsable = Boolean(
    activeAccount?.connected && activeAccount.planEnabled,
  );

  const refresh = useCallback(async () => {
    if (!isLunaDesktop()) {
      setDesktop(false);
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const next = await chatGptStatus();
      setNeedsUpdate(false);
      setStatus(next);
      const active =
        next?.accounts.find((account) => account.key === next.activeKey) ??
        null;
      if (active?.connected && active.planEnabled) {
        try {
          const list = await chatGptListModels(active.key);
          setModels(list);
          setCachedChatGptModels(list);
        } catch (modelsError) {
          setError(normalizeDesktopError(modelsError));
        }
      } else {
        setModels([]);
        setCachedChatGptModels([]);
      }
    } catch (statusError) {
      setNeedsUpdate(statusError instanceof DesktopUpdateRequired);
      setError(normalizeDesktopError(statusError));
    } finally {
      setLoading(false);
      notifyChatGptStatusChanged();
    }
  }, []);

  useEffect(() => {
    const runtime = isLunaDesktop();
    setDesktop(runtime);
    if (!runtime) {
      setLoading(false);
      return;
    }
    void refresh();
  }, [refresh]);

  const markWelcomeSeen = () => {
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      /* Stockage optionnel : la modale pourra réapparaître. */
    }
  };

  const dismissWelcome = () => {
    markWelcomeSeen();
    setWelcomeOpen(false);
  };

  const startSignIn = async (accountKey?: string) => {
    if (busy) return;
    setBusy("signin");
    setError(null);
    try {
      const outcome = await chatGptSignIn(accountKey);
      const normalized = setCachedChatGptModels(outcome.models);
      setModels(normalized);
      if (outcome.warning) {
        toast.warning(outcome.warning);
      } else {
        toast.success(
          `Compte ChatGPT connecté${outcome.account.email ? ` : ${outcome.account.email}` : "."}`,
        );
      }
      if (outcome.account.planEnabled) {
        let seen = false;
        try {
          seen = window.localStorage.getItem(WELCOME_STORAGE_KEY) === "1";
        } catch {
          seen = false;
        }
        if (!seen) setWelcomeOpen(true);
      }
      await refresh();
    } catch (signInError) {
      const message = normalizeDesktopError(signInError);
      if (/annulée/i.test(message)) {
        toast.info("Connexion ChatGPT annulée.");
      } else {
        setError(message);
        toast.error(message);
      }
    } finally {
      setBusy(null);
      notifyChatGptStatusChanged();
    }
  };

  const cancelSignIn = async () => {
    try {
      await cancelChatGptSignIn();
    } catch {
      /* La tentative en cours se termine d'elle-même. */
    }
  };

  const signOut = async (account: ChatGptAccount) => {
    if (busy) return;
    setBusy(`signout:${account.key}`);
    setError(null);
    try {
      await chatGptSignOut(account.key);
      toast.success("Compte ChatGPT déconnecté.");
    } catch (signOutError) {
      const message = normalizeDesktopError(signOutError);
      if (/Déconnecté localement/i.test(message)) {
        toast.warning(message);
      } else {
        setError(message);
        toast.error(message);
      }
    } finally {
      setBusy(null);
      await refresh();
      notifyChatGptStatusChanged();
    }
  };

  const setActive = async (account: ChatGptAccount) => {
    if (busy) return;
    setBusy(`active:${account.key}`);
    setError(null);
    try {
      const next = await chatGptSetActive(account.key);
      setStatus(next);
      toast.success(`Compte ChatGPT actif : ${account.email ?? account.label}`);
    } catch (activeError) {
      const message = normalizeDesktopError(activeError);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
      await refresh();
      notifyChatGptStatusChanged();
    }
  };

  const reloadModels = async () => {
    if (busy) return;
    setBusy("models");
    setError(null);
    try {
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const signInBusy = busy === "signin";

  return (
    <>
      <section
        aria-labelledby="chatgpt-plan-heading"
        className="mt-5 rounded-xl border border-zinc-800 bg-zinc-925 p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <h2
              id="chatgpt-plan-heading"
              className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-zinc-100"
            >
              <ModelBrandIcon brand="openai" size={24} />
              Utiliser ton abonnement ChatGPT
              <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                Sans clé API
              </span>
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-400">
              Complète les requêtes IA éligibles de Luna Desktop avec ton
              abonnement ChatGPT ou ton solde de crédits ChatGPT. Aucune clé API
              n&apos;est nécessaire : la connexion se fait dans ton navigateur
              et les jetons restent stockés localement sur cet ordinateur.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {needsUpdate ? (
              <Button asChild>
                <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">Mettre à jour Luna Desktop</a>
              </Button>
            ) : signInBusy ? (
              <>
                <Button
                  type="button"
                  disabled
                  className="h-9 gap-2 bg-zinc-950 text-zinc-200 ring-1 ring-white/15"
                >
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  En attente du navigateur…
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void cancelSignIn()}
                  className="h-9 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                >
                  Annuler
                </Button>
              </>
            ) : desktop && (status?.accounts.length ?? 0) > 0 ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void startSignIn()}
                disabled={busy !== null}
                className="h-9 gap-2 border-zinc-700 text-zinc-200 hover:bg-zinc-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Ajouter un compte ChatGPT
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void startSignIn()}
                disabled={desktop !== true || loading || !status || busy !== null}
                className="h-10 gap-2 bg-black font-semibold text-white ring-1 ring-white/20 hover:bg-zinc-900 disabled:opacity-50"
              >
                <ModelBrandIcon
                  brand="openai"
                  size={18}
                  className="ring-0"
                />
                Continue with ChatGPT
              </Button>
            )}
          </div>
        </div>

        {desktop === false ? (
          <div className="mt-4 rounded-lg border border-dashed border-zinc-700 bg-zinc-950/50 p-4 text-[12.5px] leading-relaxed text-zinc-400">
            L&apos;utilisation de ton abonnement ChatGPT est disponible
            uniquement dans Luna Desktop (application Windows). La version web
            continue d&apos;utiliser les modèles intégrés et tes clés API
            personnelles.{" "}
            <a
              href="/desktop"
              className="inline-flex items-center gap-1 font-medium text-violet-300 underline-offset-2 hover:text-violet-200 hover:underline"
            >
              Découvrir Luna Desktop
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        ) : loading ? (
          <div className="mt-4 flex items-center gap-2 text-[12.5px] text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Vérification des comptes ChatGPT…
          </div>
        ) : (
          <>
            {error ? (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-500/25 bg-red-500/5 px-3.5 py-3 text-[12.5px] text-red-300">
                <span className="min-w-0 flex-1">{error}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void reloadModels()}
                  disabled={busy !== null}
                  className="h-7 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                >
                  Réessayer
                </Button>
              </div>
            ) : null}

            {(status?.accounts.length ?? 0) === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-zinc-700 bg-zinc-950/50 p-4 text-[12.5px] leading-relaxed text-zinc-400">
                Aucun compte ChatGPT connecté. Clique sur{" "}
                <strong className="font-medium text-zinc-200">
                  Continue with ChatGPT
                </strong>{" "}
                : une page OpenAI s&apos;ouvrira dans ton navigateur pour
                autoriser Luna Desktop, puis tu reviendras automatiquement ici.
              </div>
            ) : (
              <>
                <ul className="mt-4 space-y-2.5">
                  {status?.accounts.map((account) => {
                    const isActive = status.activeKey === account.key;
                    const usable = account.connected && account.planEnabled;
                    const actionBusy = busy !== null;
                    return (
                      <li
                        key={account.key}
                        className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-3"
                      >
                        <ModelBrandIcon brand="openai" size={34} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-[13.5px] font-semibold text-zinc-100">
                              {account.email ?? account.label}
                            </p>
                            {isActive ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Compte actif
                              </span>
                            ) : null}
                            {usable ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                <ShieldCheck
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                Abonnement activé
                              </span>
                            ) : account.connected ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                                <TriangleAlert
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                Autorisation de l&apos;abonnement à renouveler
                              </span>
                            ) : (
                              <span className="text-[11px] text-zinc-500">
                                Déconnecté
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[12px] text-zinc-500">
                            {isActive && usable
                              ? `${models.length} modèle${models.length > 1 ? "s" : ""} chargé${models.length > 1 ? "s" : ""} depuis ton abonnement`
                              : "Jetons ChatGPT stockés localement, jamais envoyés au serveur Luna."}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!isActive && usable ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void setActive(account)}
                              disabled={actionBusy}
                              className="h-8 border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                            >
                              {busy === `active:${account.key}` ? (
                                <Loader2
                                  className="mr-1.5 h-3.5 w-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : null}
                              Utiliser
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void startSignIn(account.key)}
                            disabled={actionBusy}
                            className="h-8 gap-1.5 border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                          >
                            <RefreshCw
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            {usable ? "Reconnecter" : "Autoriser"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => void signOut(account)}
                            disabled={actionBusy}
                            className="h-8 w-8 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                            aria-label={`Déconnecter ${account.email ?? account.label}`}
                            title="Déconnecter ce compte ChatGPT"
                          >
                            {busy === `signout:${account.key}` ? (
                              <Loader2
                                className="h-4 w-4 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <LogOut className="h-4 w-4" aria-hidden="true" />
                            )}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {activeAccount && activeUsable ? (
                  <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12.5px] font-medium text-zinc-300">
                        {models.length > 0
                          ? `Modèles inclus dans ton abonnement (${models.length})`
                          : "Aucun modèle chargé pour ce compte"}
                      </p>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void reloadModels()}
                          disabled={busy !== null}
                          className="h-7 gap-1.5 px-2 text-[11.5px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                        >
                          {busy === "models" ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          )}
                          Actualiser
                        </Button>
                        <button
                          type="button"
                          onClick={() => void openChatGptUsage()}
                          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-violet-300 hover:text-violet-200"
                        >
                          Gérer l&apos;utilisation
                          <ExternalLink
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>
                    {models.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {models.map((model) => (
                          <span
                            key={model.slug}
                            title={`chatgpt/${model.slug}`}
                            className="rounded-full border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11.5px] text-zinc-300"
                          >
                            {model.label}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-zinc-500">
                        Clique sur « Actualiser » pour recharger la liste des
                        modèles disponibles avec ton abonnement.
                      </p>
                    )}
                    <p className="mt-2.5 text-[11.5px] leading-relaxed text-zinc-500">
                      Choisis ensuite un modèle « Mon abonnement ChatGPT » dans
                      la palette de modèles du chat. La consommation de ton
                      abonnement se suit dans les{" "}
                      <button
                        type="button"
                        onClick={() => void openChatGptUsage()}
                        className="font-medium text-violet-300 underline-offset-2 hover:text-violet-200 hover:underline"
                      >
                        paramètres d&apos;utilisation ChatGPT
                      </button>
                      .
                    </p>
                  </div>
                ) : activeAccount ? (
                  <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-500/5 p-3.5 text-[12px] leading-relaxed text-amber-200">
                    {activeAccount.connected
                      ? "Ton compte est connecté, mais l'utilisation de ton abonnement ChatGPT n'a pas encore été autorisée. Clique sur « Autoriser » pour relancer la connexion et accepter le partage d'utilisation."
                      : "Ce compte est déconnecté. Clique sur « Autoriser » pour te reconnecter et recharger tes modèles."}
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3.5 text-[12px] leading-relaxed text-zinc-400">
                    Choisis un compte actif avec le bouton « Utiliser » pour
                    charger les modèles inclus dans son abonnement.
                  </div>
                )}
              </>
            )}

            <div className="mt-4 flex items-start gap-2 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3 text-[12px] leading-relaxed text-zinc-500">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <span>
                Luna Desktop ne voit ni ton mot de passe ni tes conversations
                ChatGPT : seul l&apos;accès à ton abonnement pour les requêtes
                IA éligibles est autorisé. Tu peux déconnecter un compte ou
                gérer ton utilisation à tout moment.{" "}
                <button
                  type="button"
                  onClick={() => void openChatGptUsage()}
                  className="inline-flex items-center gap-1 font-medium text-violet-300 hover:text-violet-200"
                >
                  Gérer l&apos;utilisation
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            </div>
          </>
        )}
      </section>

      <Dialog
        open={welcomeOpen}
        onOpenChange={(open) => {
          if (!open) dismissWelcome();
        }}
      >
        <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-md">
          <DialogHeader className="items-center text-center sm:text-center">
            <span className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-black">
              <ModelBrandIcon brand="openai" size={30} className="ring-0" />
            </span>
            <DialogTitle className="text-center text-[17px] text-zinc-50">
              Tu utilises ton abonnement ChatGPT
            </DialogTitle>
            <DialogDescription className="text-center text-[12.5px] leading-relaxed text-zinc-400">
              Les requêtes IA éligibles de Luna Desktop utilisent désormais ton
              abonnement ChatGPT ou ton solde de crédits ChatGPT. Tu peux
              suivre ton utilisation et ajuster tes limites dans les paramètres
              ChatGPT.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:justify-center">
            <Button
              type="button"
              onClick={dismissWelcome}
              className="w-full bg-violet-600 text-white hover:bg-violet-500 sm:w-auto"
            >
              Compris
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
