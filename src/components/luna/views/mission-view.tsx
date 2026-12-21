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
  ArrowUp,
  ArrowUpRight,
  Box,
  BrainCircuit,
  Bug,
  CircleAlert,
  CircleCheck,
  Gamepad2,
  Loader2,
  ShieldCheck,
  Sparkles,
  UserRound,
  Volume2,
  VolumeX,
} from "lucide-react";
import { UserAvatar } from "@/components/luna/user-avatar";
import { MissionWorkspace } from "@/components/luna/mission-workspace";
import { LunaMark } from "@/components/luna/logo";
import { MarkdownContent } from "@/components/luna/markdown-content";
import { DemoBadge } from "@/components/luna/demo-badge";
import { ModelIndicator } from "@/components/luna/model-indicator";
import { PlanCard } from "@/components/luna/plan-card";
import { StudioDialog } from "@/components/luna/studio-dialog";
import { GameExportCard } from "@/components/luna/game-export-card";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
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
    <span
      className="mwx-activity-chip"
      data-status={activity.status}
      title={activity.detail ?? activity.label}
    >
      {activity.status === "running" ? (
        <Loader2 className="animate-spin" size={11} aria-hidden="true" />
      ) : activity.status === "error" ? (
        <CircleAlert size={11} aria-hidden="true" />
      ) : (
        <CircleCheck size={11} aria-hidden="true" />
      )}
      <span>{activity.label}</span>
    </span>
  );
}

export function MissionView({ onMenu }: { onMenu: () => void }) {
  const [missionId] = useState(() => useLunaStore.getState().missionId);
  const [trackingError, setTrackingError] = useState(false);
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
  const latestActivity = liveActivity[liveActivity.length - 1];

  const fillPrompt = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => composer.current?.focus());
  };

  return (
    <>
      <MissionWorkspace
        projectName={studioStatus?.placeName}
        projectId={studioStatus?.placeId || studioStatus?.placeName}
        connected={connected}
        busy={busy}
        executing={executing}
        activity={liveActivity}
        onMenu={onMenu}
        onConnect={() => setStudioOpen(true)}
        onReference={(path) => {
          const next = (input.trimEnd() + " " + path + " ").trimStart();
          if (next.length > 4000) {
            toast.error("Le message dépasserait 4 000 caractères.");
            return;
          }
          fillPrompt(next);
        }}
        onReset={resetConversation}
        resetDisabled={busy || loadingHistory}
        trackingError={trackingError}
        onRetry={() => void pollPlans()}
        plansCount={plans.length}
        exportsCount={games.length}
        plansList={plans.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            executing={plan.status === "accepted"}
            onAccept={() => void acceptPlan(plan.id)}
            onRefuse={(feedback) => void refusePlan(plan.id, feedback)}
            disabled={busy || loadingHistory}
          />
        ))}
        exportsList={games.map((game) => (
          <GameExportCard key={game.id} game={game} />
        ))}
      >
        <div className="mwx">
          <div ref={scrollRef} className="mwx-thread scrollbar-thin">
            <div className="mwx-thread-inner">
              {loadingHistory ? (
                <div className="mwx-loading">
                  <Loader2
                    size={24}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                </div>
              ) : entries.length === 0 ? (
                <div className="mwx-empty">
                  <div className="mwx-orb" aria-hidden="true">
                    <span />
                    <LunaMark className="size-8" />
                  </div>
                  <span className="mwx-empty-badge">
                    <Sparkles size={12} /> Agent expert · plan sécurisé
                  </span>
                  <h2>Que veux-tu construire aujourd’hui&nbsp;?</h2>
                  <p>
                    Décris une idée, un système ou un bug. Luna explore ton
                    projet, prépare un plan vérifiable et l’exécute dans Studio
                    avec ton accord.
                  </p>
                  <div className="mwx-launch-grid">
                    {LAUNCHES.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        className="mwx-launch"
                        onClick={() => fillPrompt(item.prompt)}
                      >
                        <span className="mwx-launch-icon">
                          <item.icon size={16} />
                        </span>
                        <span className="mwx-launch-copy">
                          <small>{item.tag}</small>
                          <strong>{item.title}</strong>
                        </span>
                        <ArrowUpRight size={15} className="mwx-launch-arrow" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="mwx-launch-account"
                    onClick={() => fillPrompt(gamesPrompt)}
                  >
                    <span className="mwx-launch-icon">
                      <UserRound size={15} />
                    </span>
                    <span>
                      Lister les jeux publics de{" "}
                      <strong>{user?.username ?? "mon compte"}</strong>
                    </span>
                    <ArrowUpRight size={14} />
                  </button>
                </div>
              ) : (
                entries.map((entry) =>
                  entry.role === "user" ? (
                    entry.content.startsWith("[Système]") ? (
                      <div key={entry.id} className="mwx-system">
                        <span>{entry.content.replace("[Système] ", "")}</span>
                      </div>
                    ) : (
                      <div key={entry.id} className="mwx-row is-user">
                        <div className="mwx-bubble">{entry.content}</div>
                        <UserAvatar
                          username={user?.username ?? "?"}
                          avatarUrl={user?.avatarUrl}
                          avatarColor={user?.avatarColor}
                          size={32}
                        />
                      </div>
                    )
                  ) : (
                    <div key={entry.id} className="mwx-row is-assistant">
                      <span className="mwx-avatar">
                        <LunaMark className="size-[18px]" />
                      </span>
                      <div className="mwx-answer">
                        {entry.demo ? <DemoBadge className="mb-2" /> : null}
                        {entry.activity && entry.activity.length > 0 ? (
                          <div className="mwx-activity-row">
                            {entry.activity.map((item) => (
                              <ActivityChip key={item.id} activity={item} />
                            ))}
                          </div>
                        ) : null}
                        <div className="mwx-prose">
                          {renderAssistantContent(entry.content)}
                        </div>
                      </div>
                    </div>
                  ),
                )
              )}

              {busy ? (
                <div
                  className="mwx-row is-assistant"
                  aria-live="polite"
                  aria-label="Luna travaille"
                >
                  <span className="mwx-avatar is-busy">
                    <LunaMark className="size-[18px]" />
                  </span>
                  <div className="mwx-thinking">
                    <div className="mwx-thinking-head">
                      <span className="mwx-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <strong>
                        {thinkingMode === "thinking"
                          ? "Thinking · analyse approfondie"
                          : "Luna travaille sur ton projet"}
                      </strong>
                    </div>
                    <p>
                      {latestActivity?.status === "running"
                        ? latestActivity.label
                        : thinkingMode === "thinking"
                          ? "Luna vérifie les hypothèses et prépare son plan…"
                          : "Luna orchestre ses outils Roblox et prépare sa réponse…"}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="mwx-dock">
            <form
              className="mwx-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <div className="mwx-composer-box">
                <textarea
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
                  placeholder="Décris ton idée, ton système ou ton bug…"
                  className="mwx-textarea"
                  rows={2}
                  maxLength={4000}
                  aria-label="Message pour Luna"
                />
                <div className="mwx-composer-bar">
                  <button
                    type="button"
                    className="mwx-mode-btn"
                    aria-pressed={thinkingMode === "thinking"}
                    aria-label="Mode Thinking"
                    title="Réflexion renforcée — peut prendre plus de temps"
                    disabled={busy}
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
                    <BrainCircuit size={14} /> Thinking
                  </button>
                  <button
                    type="button"
                    className="mwx-icon-btn"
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
                      <Volume2 size={15} />
                    ) : (
                      <VolumeX size={15} />
                    )}
                  </button>
                  <div className="mwx-model">
                    <ModelIndicator />
                  </div>
                  <span className="mwx-spacer" />
                  <span className="mwx-hint">
                    Entrée pour envoyer · Maj+Entrée pour une ligne
                  </span>
                  <button
                    type="submit"
                    className="mwx-send"
                    disabled={!input.trim() || busy || loadingHistory}
                    aria-label="Envoyer le message"
                  >
                    <ArrowUp size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </form>
            <p className="mwx-footnote">
              <ShieldCheck size={12} /> Luna prépare un plan et attend ton
              accord avant chaque modification dans Studio.
            </p>
          </div>
        </div>
      </MissionWorkspace>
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
