/**
 * Chat Luna (Mission) — conversation avec outils Roblox réels :
 *   - jeux Roblox publics (pseudo → liste des jeux),
 *   - playtests et console via le plugin Studio officiel (jumelage),
 *   - plans d'action (« plan de match ») acceptés en un clic, avec étapes
 *     mises à jour en direct pendant l'exécution.
 */
import { apiFetch } from "@/lib/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Menu,
  ListChecks,
  Package,
  Box,
  BrainCircuit,
  Bug,
  CircleAlert,
  CircleCheck,
  Gamepad2,
  Loader2,
  MonitorPlay,
  Plus,
  SendHorizontal,
  Sparkles,
  Wrench,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/luna/user-avatar";
import { StudioDesk } from "../studio-desk";
import { LunaMark, LunaLogo } from "@/components/luna/logo";
import { MarkdownContent } from "@/components/luna/markdown-content";
import { DemoBadge } from "@/components/luna/demo-badge";
import { ModelIndicator } from "@/components/luna/model-indicator";
import { PlanCard } from "@/components/luna/plan-card";
import { StudioDialog } from "@/components/luna/studio-dialog";
import { GameExportCard } from "@/components/luna/game-export-card";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useStepSounds } from "@/hooks/use-step-sounds";
import { changedStepSounds } from "@/lib/plan-sound-events";
import type { ThinkingMode } from "@/lib/mission-options";
import type {
  ActionPlanView,
  GameExportView,
  MissionActivity,
  MissionChatResponse,
  MissionHistory,
  StudioConnectionStatus,
} from "@/lib/types";

interface MissionEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  demo?: boolean;
  activity?: MissionActivity[];
}

const MESSAGE_MARKER_REGEX = /\[\[(PLAN|GAME):([a-z0-9-]+)\]\]/gi;

const LAUNCHES: Array<{
  icon: React.ComponentType<{ className?: string; size?: number }>;
  tag: string;
  title: string;
  prompt: string;
}> = [
  {
    icon: Sparkles,
    tag: "Créer",
    title: "Jeu d’aventure complet, GUI, VFX, SFX, export .rbxlx",
    prompt:
      "Crée un petit jeu d'aventure complet avec GUI, VFX et SFX, puis exporte-le en .rbxlx",
  },
  {
    icon: Gamepad2,
    tag: "Gameplay",
    title: "Récompenses quotidiennes avec sauvegarde DataStore",
    prompt:
      "Fais-moi un plan pour ajouter des récompenses quotidiennes avec sauvegarde DataStore",
  },
  {
    icon: Box,
    tag: "Studio",
    title: "Arborescence du jeu ouvert dans Studio",
    prompt: "Montre-moi l'arborescence de mon jeu ouvert dans Studio",
  },
  {
    icon: Bug,
    tag: "Vérifier",
    title: "Playtest et lecture de la console",
    prompt: "Lance un playtest et dis-moi si la console a des erreurs",
  },
];

function ActivityChip({ activity }: { activity: MissionActivity }) {
  return (
    <div
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]",
        activity.status === "error"
          ? "border-red-500/30 bg-red-500/10 text-red-300"
          : activity.status === "running"
            ? "border-primary/40 bg-primary/10 text-foreground"
            : "border-zinc-700/70 bg-zinc-900 text-zinc-300",
      )}
      title={activity.detail ?? activity.label}
    >
      {activity.status === "running" ? (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
      ) : activity.status === "error" ? (
        <CircleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <CircleCheck
          className="h-3 w-3 shrink-0 text-emerald-400"
          aria-hidden="true"
        />
      )}
      <span className="truncate">{activity.label}</span>
      <Wrench className="h-2.5 w-2.5 shrink-0 opacity-60" aria-hidden="true" />
    </div>
  );
}

export function MissionView({ onMenu }: { onMenu: () => void }) {
  const [missionId] = useState(() => useLunaStore.getState().missionId);
  const [trackingError, setTrackingError] = useState(false);
  const [tab, setTab] = useState<"plans" | "exports">("plans");
  const pollVersion = useRef(0);
  const invalidatePoll = useCallback(() => {
    pollVersion.current++;
  }, []);
  const mounted = useRef(false);
  const [startFresh] = useState(() => !!useLunaStore.getState().missionSeed);
  const user = useLunaStore((s) => s.user);
  const missionSeed = useLunaStore((s) => s.missionSeed);
  const setMissionSeed = useLunaStore((s) => s.setMissionSeed);
  const conversationIdRef = useRef<string | null>(null);
  const [entries, setEntries] = useState<MissionEntry[]>([]);
  const [plansById, setPlansById] = useState<Record<string, ActionPlanView>>(
    {},
  );
  const [gamesById, setGamesById] = useState<Record<string, GameExportView>>(
    {},
  );
  const composer = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveActivity, setLiveActivity] = useState<MissionActivity[]>([]);
  const activitySinceRef = useRef<string | null>(null);
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>("standard");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const plansRef = useRef<Record<string, ActionPlanView>>({});
  const { play, unlock } = useStepSounds(soundEnabled);
  useEffect(() => {
    try {
      setSoundEnabled(localStorage.getItem("luna-step-sounds") !== "off");
      setThinkingMode(
        localStorage.getItem("luna-thinking") === "thinking"
          ? "thinking"
          : "standard",
      );
    } catch {
      /* Preferences are optional when storage is blocked. */
    }
  }, []);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [studioStatus, setStudioStatus] =
    useState<StudioConnectionStatus | null>(null);
  const connectionVersion = useRef(0);
  const [studioLoading, setStudioLoading] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    });
  }, []);

  useEffect(() => {
    scrollToEnd();
  }, [entries, busy, scrollToEnd]);

  useEffect(() => {
    if (!missionSeed) return;
    setInput(missionSeed);
    setMissionSeed(null);
  }, [missionSeed, setMissionSeed]);

  const mergePlans = useCallback(
    (plans: ActionPlanView[]) => {
      play(changedStepSounds(plansRef.current, plans));
      const next = { ...plansRef.current };
      for (const plan of plans) next[plan.id] = plan;
      plansRef.current = next;
      setPlansById(next);
    },
    [play],
  );

  const mergeGames = useCallback((games: GameExportView[]) => {
    setGamesById((previous) => {
      const next = { ...previous };
      for (const game of games) next[game.id] = game;
      return next;
    });
  }, []);

  /* -------------------- État du plugin Studio -------------------- */

  const loadStudioStatus = useCallback(async () => {
    const version = ++connectionVersion.current;
    setStudioLoading(true);
    try {
      const response = await apiFetch("/api/studio/connection");
      const status = response.ok
        ? ((await response.json()) as StudioConnectionStatus)
        : null;
      if (version === connectionVersion.current) setStudioStatus(status);
    } catch {
      if (version === connectionVersion.current) setStudioStatus(null);
    } finally {
      if (version === connectionVersion.current) setStudioLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStudioStatus();
    const timer = setInterval(() => void loadStudioStatus(), 15_000);
    return () => clearInterval(timer);
  }, [loadStudioStatus]);

  const studioAction = useCallback(
    async (action: "regenerate" | "disconnect") => {
      connectionVersion.current++;
      setStudioLoading(true);
      try {
        const response = await apiFetch("/api/studio/connection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        if (response.ok) {
          const status = (await response.json()) as StudioConnectionStatus;
          connectionVersion.current++;
          setStudioStatus(status);
          toast.success(
            action === "regenerate"
              ? "Nouveau code de jumelage généré."
              : "Plugin déconnecté.",
          );
        } else throw new Error();
      } catch {
        toast.error("Impossible de modifier la connexion Studio.");
      } finally {
        setStudioLoading(false);
      }
    },
    [],
  );

  /* -------------------- Polling des plans (exécution live) -------------------- */

  const pollPlans = useCallback(async () => {
    const conversationId = conversationIdRef.current;
    const version = ++pollVersion.current;
    const params = new URLSearchParams();
    if (!conversationId && !activitySinceRef.current) return;
    if (conversationId) params.set("conversationId", conversationId);
    else if (activitySinceRef.current)
      params.set("since", activitySinceRef.current);
    try {
      const response = await apiFetch(
        `/api/ai/mission/plans?${params.toString()}`,
      );
      if (!response.ok) throw new Error();
      const data = (await response.json()) as {
        conversationId?: string | null;
        plans?: ActionPlanView[];
        activity?: MissionActivity[];
        games?: GameExportView[];
      };
      if (version !== pollVersion.current) return;
      if (
        conversationIdRef.current &&
        data.conversationId !== conversationIdRef.current
      )
        return;
      setTrackingError(false);
      if (data.plans) mergePlans(data.plans);
      if (data.activity) {
        const persisted = data.activity;
        setLiveActivity((previous) =>
          [
            ...persisted,
            ...previous.filter((item) => item.id.startsWith("act-")),
          ].slice(-30),
        );
      }
      if (data.games) mergeGames(data.games);
    } catch {
      if (version === pollVersion.current) setTrackingError(true);
    }
  }, [mergeGames, mergePlans]);

  /* -------------------- Chargement de l'historique -------------------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (startFresh) return;
        const response = await apiFetch(
          missionId
            ? "/api/ai/mission?conversationId=" + encodeURIComponent(missionId)
            : "/api/ai/mission",
        );
        if (!response.ok) throw new Error();
        const data = (await response.json()) as MissionHistory;
        if (cancelled) return;
        if (data.conversationId) {
          conversationIdRef.current = data.conversationId;
          setEntries(
            data.messages.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              demo: m.demo,
            })),
          );
          mergePlans(data.plans);
          mergeGames(data.games);
          void pollPlans();
        }
      } catch {
        if (!cancelled) toast.error("Impossible de charger la conversation.");
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mergeGames, mergePlans, missionId, pollPlans, startFresh]);

  const executing = Object.values(plansById).some(
    (plan) => plan.status === "accepted",
  );
  useEffect(() => {
    if (!busy && !executing) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      await pollPlans();
      if (!stopped) timer = setTimeout(update, busy ? 1200 : 4000);
    }
    timer = setTimeout(update, 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      invalidatePoll();
    };
  }, [busy, executing, pollPlans, invalidatePoll]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidatePoll();
    };
  }, [invalidatePoll]);
  const recordTurn = useCallback((data: MissionChatResponse) => {
    pollVersion.current++;
    if (mounted.current)
      useLunaStore.setState({ missionId: data.conversationId });
    setLiveActivity((previous) => {
      const events = new Map(previous.map((event) => [event.id, event]));
      for (const item of data.activity)
        events.set(item.id, { ...events.get(item.id), ...item });
      return [...events.values()].slice(-30);
    });
  }, []);

  /* -------------------- Envoi d'un message -------------------- */

  const send = useCallback(
    async (rawMessage: string) => {
      const message = rawMessage.trim();
      if (!message || busy || loadingHistory) return;
      setTab("plans");
      unlock();

      const localId = `u-${Date.now()}`;
      setEntries((prev) => [
        ...prev,
        { id: localId, role: "user", content: message },
      ]);
      setInput("");
      setBusy(true);
      activitySinceRef.current = new Date().toISOString();

      scrollToEnd();

      try {
        const response = await apiFetch("/api/ai/mission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            thinkingMode,
            conversationId: conversationIdRef.current ?? undefined,
          }),
        });
        const data = (await response.json()) as MissionChatResponse & {
          error?: string;
        };
        if (!response.ok) {
          toast.error(data.error ?? "Luna n'a pas répondu. Réessaie.");
          setEntries((prev) => prev.filter((e) => e.id !== localId));
          setInput(message);
          return;
        }
        conversationIdRef.current = data.conversationId;
        recordTurn(data);
        mergePlans(data.plans);
        mergeGames(data.games);
        setEntries((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: data.reply,
            demo: data.demo,
            activity: data.activity,
          },
        ]);
      } catch {
        toast.error("Erreur réseau. Réessaie.");
        setEntries((prev) => prev.filter((e) => e.id !== localId));
        setInput(message);
      } finally {
        if (mounted.current && conversationIdRef.current) await pollPlans();

        setBusy(false);
        scrollToEnd();
      }
    },
    [
      busy,
      loadingHistory,
      mergeGames,
      mergePlans,
      pollPlans,
      recordTurn,
      scrollToEnd,
      thinkingMode,
      unlock,
    ],
  );

  /* -------------------- Acceptation / refus de plan -------------------- */

  const acceptPlan = useCallback(
    async (planId: string) => {
      const conversationId = conversationIdRef.current;
      if (!conversationId || busy) return;
      unlock();

      setBusy(true);
      // Retour visuel immédiat : le plan passe "accepted", les étapes
      // s'actualisent en direct grâce au polling.
      setPlansById((prev) =>
        prev[planId]
          ? { ...prev, [planId]: { ...prev[planId], status: "accepted" } }
          : prev,
      );
      activitySinceRef.current = new Date().toISOString();

      void pollPlans();
      scrollToEnd();

      try {
        const response = await apiFetch("/api/ai/mission/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId,
            planId,
            action: "accept",
            thinkingMode,
          }),
        });
        const data = (await response.json()) as MissionChatResponse & {
          error?: string;
        };
        if (!response.ok) {
          toast.error(data.error ?? "L'exécution du plan a échoué.");
          return;
        }
        conversationIdRef.current = data.conversationId;
        recordTurn(data);
        mergePlans(data.plans);
        mergeGames(data.games);
        setEntries((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: data.reply,
            demo: data.demo,
            activity: data.activity,
          },
        ]);
        if (
          data.plans.find((plan) => plan.id === planId)?.status === "completed"
        )
          toast.success("Plan traité.");
        else toast.info("Exécution interrompue : vérifie les étapes du plan.");
      } catch {
        toast.error("Erreur réseau pendant l'exécution du plan.");
      } finally {
        if (mounted.current && conversationIdRef.current) await pollPlans(); // dernier état connu

        setBusy(false);
        scrollToEnd();
      }
    },
    [
      busy,
      mergeGames,
      mergePlans,
      pollPlans,
      recordTurn,
      scrollToEnd,
      thinkingMode,
      unlock,
    ],
  );

  const refusePlan = useCallback(
    async (planId: string, feedback: string) => {
      const conversationId = conversationIdRef.current;
      if (!conversationId || busy) return;

      setBusy(true);
      try {
        const response = await apiFetch("/api/ai/mission/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId,
            planId,
            action: "refuse",
            thinkingMode,
            feedback: feedback || undefined,
          }),
        });
        const data = (await response.json()) as MissionChatResponse & {
          error?: string;
        };
        if (!response.ok) {
          toast.error(data.error ?? "Le refus n'a pas pu être transmis.");
          return;
        }
        recordTurn(data);
        mergePlans(data.plans);
        mergeGames(data.games);
        setEntries((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: data.reply,
            demo: data.demo,
            activity: data.activity,
          },
        ]);
      } catch {
        toast.error("Erreur réseau. Réessaie.");
      } finally {
        setBusy(false);
        scrollToEnd();
      }
    },
    [busy, mergeGames, mergePlans, recordTurn, scrollToEnd, thinkingMode],
  );

  const resetConversation = () => {
    pollVersion.current++;
    useLunaStore.setState({ missionId: null });
    setTab("plans");
    setTrackingError(false);
    setInput("");
    conversationIdRef.current = null;
    setEntries([]);
    setPlansById({});
    setGamesById({});
    plansRef.current = {};
    setLiveActivity([]);
    activitySinceRef.current = null;
  };

  /* -------------------- Rendu -------------------- */

  const renderAssistantContent = (content: string) => {
    const parts = content.split(MESSAGE_MARKER_REGEX);
    const rendered: React.ReactNode[] = [];
    for (let index = 0; index < parts.length;) {
      const text = parts[index];
      if (text?.trim())
        rendered.push(<MarkdownContent key={`text-${index}`} content={text} />);
      const markerType = parts[index + 1];
      const markerId = parts[index + 2];
      if (!markerType || !markerId) break;
      if (markerType.toUpperCase() === "PLAN") {
        const plan = plansById[markerId];
        if (plan)
          rendered.push(
            <div key={`plan-${markerId}`} className="mt-3">
              <PlanCard
                plan={plan}
                executing={busy && plan.status === "accepted"}
                onAccept={
                  plan.status === "proposed"
                    ? () => void acceptPlan(plan.id)
                    : undefined
                }
                onRefuse={
                  plan.status === "proposed"
                    ? (fb) => void refusePlan(plan.id, fb)
                    : undefined
                }
                disabled={busy}
              />
            </div>,
          );
      } else {
        const game = gamesById[markerId];
        if (game)
          rendered.push(
            <GameExportCard key={`game-${markerId}`} game={game} />,
          );
      }
      index += 3;
    }
    return rendered;
  };

  const connected = studioStatus?.connected ?? false;

  const gamesPrompt = `Liste les jeux publics de mon compte ${user?.username ?? "moi"}`;

  const plans = Object.values(plansById).reverse();
  const games = Object.values(gamesById).reverse();
  return (
    <>
      <StudioDesk
        onReference={(path) => {
          const next = (input.trimEnd() + " " + path + " ").trimStart();
          if (next.length > 4000) {
            toast.error("Le message dépasserait 4 000 caractères.");
            return;
          }
          setInput(next);
          requestAnimationFrame(() => composer.current?.focus());
        }}
        projectId={studioStatus?.placeId || studioStatus?.placeName}
        connected={connected}
        busy={busy || executing}
        activity={liveActivity}
        connect={() => setStudioOpen(true)}
        header={
          <>
            <button aria-label="Ouvrir la navigation" onClick={onMenu}>
              <Menu size={19} />
            </button>
            <LunaLogo className="text-lg" markClassName="size-7" />
            <span className="desk-divider" />
            <span className="desk-project">
              {studioStatus?.placeName || "Espace de travail"}
            </span>
            <span className="desk-spacer" />
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStudioOpen(true)}
              className={cn(
                "h-8 gap-1.5 border-zinc-700 text-[12.5px]",
                connected
                  ? "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                  : "text-zinc-300 hover:bg-zinc-800",
              )}
              aria-label="Gérer la connexion Roblox Studio"
            >
              <MonitorPlay className="h-3.5 w-3.5" />
              {connected ? "Studio connecté" : "Roblox Studio"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={resetConversation}
              disabled={busy || loadingHistory}
              className="h-8 gap-1.5 border-zinc-700 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              aria-label="Nouvelle conversation"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Nouvelle</span>
            </Button>
          </>
        }
        status={
          <>
            <span>{connected ? "Studio connecté" : "Studio hors ligne"}</span>
            <span className="desk-spacer" />
            {trackingError ? (
              <button onClick={() => void pollPlans()}>
                Suivi interrompu · Réessayer
              </button>
            ) : (
              <span aria-live="polite">
                {busy || executing ? "Mission en cours" : "Luna AI"}
              </span>
            )}
          </>
        }
        assistant={
          <>
            <div className="desk-bar">
              <button
                className="desk-tab"
                aria-pressed={tab === "plans"}
                onClick={() => setTab("plans")}
              >
                <ListChecks size={15} />
                Plans ({plans.length})
              </button>
              <button
                className="desk-tab"
                aria-pressed={tab === "exports"}
                onClick={() => setTab("exports")}
              >
                <Package size={15} />
                Exports ({games.length})
              </button>
            </div>
            <div className="mission-tracker scrollbar-thin">
              {tab === "plans" ? (
                plans.length ? (
                  plans.map((plan) => (
                    <PlanCard
                      key={plan.id}
                      plan={plan}
                      executing={plan.status === "accepted"}
                      onAccept={() => void acceptPlan(plan.id)}
                      onRefuse={(feedback) =>
                        void refusePlan(plan.id, feedback)
                      }
                      disabled={busy || loadingHistory}
                    />
                  ))
                ) : (
                  <p className="desk-empty">
                    Les plans à valider et la progression de chaque étape
                    apparaîtront ici.
                  </p>
                )
              ) : games.length ? (
                games.map((game) => (
                  <GameExportCard key={game.id} game={game} />
                ))
              ) : (
                <p className="desk-empty">
                  Les fichiers .rbxlx de cette mission apparaîtront ici.
                </p>
              )}
            </div>
          </>
        }
        main={
          <div className="agent-shell">
            <div ref={scrollRef} className="agent-thread scrollbar-thin">
              {loadingHistory ? (
                <div className="flex h-full items-center justify-center">
                  <Loader2
                    className="h-6 w-6 animate-spin text-violet-400"
                    aria-hidden="true"
                  />
                </div>
              ) : entries.length === 0 ? (
                <div className="agent-empty">
                  <span className="agent-mark">
                    <LunaMark className="h-7 w-7" />
                  </span>
                  <h2>Que veux-tu créer dans Roblox ?</h2>
                  <p>
                    Luna prépare un plan, attend ton accord, puis construit les
                    scripts, le monde et les effets dans Studio.
                  </p>
                  <div className="agent-launch-grid">
                    {LAUNCHES.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => setInput(item.prompt)}
                      >
                        <span>
                          <item.icon size={15} /> {item.tag}
                        </span>
                        <strong>{item.title}</strong>
                      </button>
                    ))}
                    <button
                      type="button"
                      className="agent-launch-wide"
                      onClick={() => setInput(gamesPrompt)}
                    >
                      <span>Compte</span>
                      <strong>
                        Lister les jeux publics de{" "}
                        {user?.username ?? "mon compte"}
                      </strong>
                    </button>
                  </div>
                </div>
              ) : (
                entries.map((entry) =>
                  entry.role === "user" ? (
                    entry.content.startsWith("[Système]") ? (
                      <div key={entry.id} className="flex justify-center">
                        <span className="rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-[12px] text-zinc-400">
                          {entry.content.replace("[Système] ", "")}
                        </span>
                      </div>
                    ) : (
                      <div key={entry.id} className="flex justify-end gap-3">
                        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm border border-violet-500/25 bg-violet-600/15 px-4 py-2.5 text-[13.5px] leading-relaxed text-zinc-100 sm:max-w-[70%]">
                          {entry.content}
                        </div>
                        <UserAvatar
                          username={user?.username ?? "?"}
                          avatarUrl={user?.avatarUrl}
                          size={30}
                        />
                      </div>
                    )
                  ) : (
                    <div key={entry.id} className="flex gap-3">
                      <span className="mt-0.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/10">
                        <LunaMark className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 max-w-full space-y-2 rounded-xl rounded-tl-sm border border-zinc-800 bg-zinc-925 px-4 py-3 sm:max-w-[85%]">
                        {entry.demo ? <DemoBadge className="mb-1" /> : null}
                        {entry.activity && entry.activity.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {entry.activity.map((activity) => (
                              <ActivityChip
                                key={activity.id}
                                activity={activity}
                              />
                            ))}
                          </div>
                        ) : null}
                        {renderAssistantContent(entry.content)}
                      </div>
                    </div>
                  ),
                )
              )}

              {busy ? (
                <div
                  className="flex gap-3"
                  aria-live="polite"
                  aria-label="Luna travaille"
                >
                  <span className="mt-0.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/10">
                    <LunaMark className="h-4 w-4" />
                  </span>
                  <div className="max-w-full space-y-2 rounded-xl rounded-tl-sm border border-zinc-800 bg-zinc-925 px-4 py-3 sm:min-w-72">
                    <div className="flex items-center gap-2">
                      <Loader2
                        className="h-4 w-4 animate-spin text-violet-400"
                        aria-hidden="true"
                      />
                      <span className="text-[13px] text-zinc-400">
                        {thinkingMode === "thinking"
                          ? "Thinking · Luna analyse et vérifie…"
                          : "Luna utilise ses outils Roblox…"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <form
              className="agent-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <div className="agent-composer-row">
                <Textarea
                  ref={composer}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                  placeholder="Décris le jeu, le système ou le bug. Luna prépare un plan avant d’agir."
                  className="agent-input min-h-12 flex-1 resize-none border-0 bg-transparent px-1 py-2 text-[14px] leading-relaxed shadow-none focus-visible:ring-0"
                  maxLength={4000}
                  aria-label="Message pour Luna"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!input.trim() || busy || loadingHistory}
                  className="agent-send"
                  aria-label="Envoyer le message"
                >
                  <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="agent-tools">
                <Button
                  variant={
                    thinkingMode === "thinking" ? "secondary" : "outline"
                  }
                  size="sm"
                  disabled={busy}
                  aria-pressed={thinkingMode === "thinking"}
                  aria-label="Mode Thinking"
                  title="Réflexion renforcée — peut prendre plus de temps et de crédits"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    const mode =
                      thinkingMode === "thinking" ? "standard" : "thinking";
                    setThinkingMode(mode);
                    try {
                      localStorage.setItem("luna-thinking", mode);
                    } catch {
                      /* optional */
                    }
                  }}
                >
                  <BrainCircuit className="h-3.5 w-3.5" /> Thinking
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label="Sons des étapes"
                  aria-pressed={soundEnabled}
                  title={
                    soundEnabled
                      ? "Couper les sons des étapes"
                      : "Activer les sons des étapes"
                  }
                  onClick={() => {
                    if (!soundEnabled) unlock();
                    const enabled = !soundEnabled;
                    setSoundEnabled(enabled);
                    try {
                      localStorage.setItem(
                        "luna-step-sounds",
                        enabled ? "on" : "off",
                      );
                    } catch {
                      /* optional */
                    }
                  }}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </Button>
                <ModelIndicator />
              </div>
            </form>
          </div>
        }
      />
      <StudioDialog
        open={studioOpen}
        onOpenChange={setStudioOpen}
        status={studioStatus}
        loading={studioLoading}
        onRefresh={() => void loadStudioStatus()}
        onRegenerate={() => void studioAction("regenerate")}
        onDisconnect={() => void studioAction("disconnect")}
      />
    </>
  );
}
