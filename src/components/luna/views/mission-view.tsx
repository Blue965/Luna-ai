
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
  Bot,
  BrainCircuit,
  CircleAlert,
  CircleCheck,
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
import { LunaMark } from "@/components/luna/logo";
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

const SUGGESTIONS = (pseudo: string): string[] => [
  `Crée un petit jeu d'aventure complet avec GUI, VFX et SFX, puis exporte-le en .rbxlx`,
  `Fais-moi un plan pour ajouter des récompenses quotidiennes avec sauvegarde DataStore`,
  `Liste les jeux publics de mon compte ${pseudo}`,
  "Lance un playtest et dis-moi si la console a des erreurs",
  "Montre-moi l'arborescence de mon jeu ouvert dans Studio",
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
            : "border-zinc-700/70 bg-zinc-900 text-zinc-300"
      )}
      title={activity.detail ?? activity.label}
    >
      {activity.status === "running" ? (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
      ) : activity.status === "error" ? (
        <CircleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <CircleCheck className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
      )}
      <span className="truncate">{activity.label}</span>
      <Wrench className="h-2.5 w-2.5 shrink-0 opacity-60" aria-hidden="true" />
    </div>
  );
}

export function MissionView() {
  const user = useLunaStore((s) => s.user);
  const conversationIdRef = useRef<string | null>(null);
  const [entries, setEntries] = useState<MissionEntry[]>([]);
  const [plansById, setPlansById] = useState<Record<string, ActionPlanView>>({});
  const [gamesById, setGamesById] = useState<Record<string, GameExportView>>({});
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveActivity, setLiveActivity] = useState<MissionActivity[]>([]);
  const activitySinceRef = useRef<string | null>(null);
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>("standard");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const plansRef = useRef<Record<string, ActionPlanView>>({});
  const sounds = useStepSounds(soundEnabled);
  useEffect(() => {
    try {
      setSoundEnabled(localStorage.getItem("luna-step-sounds") !== "off");
      setThinkingMode(localStorage.getItem("luna-thinking") === "thinking" ? "thinking" : "standard");
    } catch { /* Preferences are optional when storage is blocked. */ }
  }, []);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [studioStatus, setStudioStatus] = useState<StudioConnectionStatus | null>(null);
  const [studioLoading, setStudioLoading] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    });
  }, []);

  useEffect(() => {
    scrollToEnd();
  }, [entries, plansById, busy, scrollToEnd]);

  const mergePlans = useCallback((plans: ActionPlanView[]) => {
    sounds.play(changedStepSounds(plansRef.current, plans));
    const next = { ...plansRef.current };
    for (const plan of plans) next[plan.id] = plan;
    plansRef.current = next;
    setPlansById(next);
  }, [sounds.play]);

  const mergeGames = useCallback((games: GameExportView[]) => {
    setGamesById((previous) => {
      const next = { ...previous };
      for (const game of games) next[game.id] = game;
      return next;
    });
  }, []);

  /* -------------------- Chargement de l'historique -------------------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await apiFetch("/api/ai/mission");
        if (!response.ok) return;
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
            }))
          );
          mergePlans(data.plans);
          mergeGames(data.games);
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mergeGames, mergePlans]);

  /* -------------------- État du plugin Studio -------------------- */

  const loadStudioStatus = useCallback(async () => {
    setStudioLoading(true);
    try {
      const response = await apiFetch("/api/studio/connection");
      if (response.ok) setStudioStatus((await response.json()) as StudioConnectionStatus);
    } catch {
      // Silencieux : le voyant reste gris.
    } finally {
      setStudioLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStudioStatus();
    const timer = setInterval(() => void loadStudioStatus(), 15_000);
    return () => clearInterval(timer);
  }, [loadStudioStatus]);

  const studioAction = useCallback(
    async (action: "regenerate" | "disconnect") => {
      setStudioLoading(true);
      try {
        const response = await apiFetch("/api/studio/connection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        if (response.ok) {
          setStudioStatus((await response.json()) as StudioConnectionStatus);
          toast.success(action === "regenerate" ? "Nouveau code de jumelage généré." : "Plugin déconnecté.");
        }
      } finally {
        setStudioLoading(false);
      }
    },
    []
  );

  /* -------------------- Polling des plans (exécution live) -------------------- */

  const pollPlans = useCallback(async () => {
    const conversationId = conversationIdRef.current;
    const params = new URLSearchParams();
    if (conversationId) params.set("conversationId", conversationId);
    if (activitySinceRef.current) params.set("since", activitySinceRef.current);
    try {
      const response = await apiFetch(`/api/ai/mission/plans?${params.toString()}`);
      if (!response.ok) return;
      const data = (await response.json()) as { conversationId?: string | null; plans?: ActionPlanView[]; activity?: MissionActivity[]; games?: GameExportView[] };
      if (!conversationIdRef.current && data.conversationId) conversationIdRef.current = data.conversationId;
      if (data.plans) mergePlans(data.plans);
      if (data.activity) setLiveActivity(data.activity);
      if (data.games) mergeGames(data.games);
    } catch {
      // Ignoré : le prochain tick rattrapera.
    }
  }, [mergeGames, mergePlans]);

  /* -------------------- Envoi d'un message -------------------- */

  const send = useCallback(
    async (rawMessage: string) => {
      const message = rawMessage.trim();
      if (!message || busy) return;
      sounds.unlock();

      const localId = `u-${Date.now()}`;
      setEntries((prev) => [...prev, { id: localId, role: "user", content: message }]);
      setInput("");
      setBusy(true);
      activitySinceRef.current = new Date().toISOString();
      setLiveActivity([]);
      const pollTimer = setInterval(() => void pollPlans(), 1000);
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
        const data = (await response.json()) as MissionChatResponse & { error?: string };
        if (!response.ok) {
          toast.error(data.error ?? "Luna n'a pas répondu. Réessaie.");
          setEntries((prev) => prev.filter((e) => e.id !== localId));
          setInput(message);
          return;
        }
        conversationIdRef.current = data.conversationId;
        mergePlans(data.plans);
        mergeGames(data.games);
        setEntries((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", content: data.reply, demo: data.demo, activity: data.activity },
        ]);
      } catch {
        toast.error("Erreur réseau. Réessaie.");
        setEntries((prev) => prev.filter((e) => e.id !== localId));
        setInput(message);
      } finally {
        clearInterval(pollTimer);
        await pollPlans();
        setLiveActivity([]);
        setBusy(false);
        scrollToEnd();
      }
    },
    [busy, mergeGames, mergePlans, pollPlans, scrollToEnd, thinkingMode, sounds.unlock]
  );

  /* -------------------- Acceptation / refus de plan -------------------- */

  const acceptPlan = useCallback(
    async (planId: string) => {
      const conversationId = conversationIdRef.current;
      if (!conversationId || busy) return;
      sounds.unlock();

      setBusy(true);
      // Retour visuel immédiat : le plan passe "accepted", les étapes
      // s'actualisent en direct grâce au polling.
      setPlansById((prev) =>
        prev[planId] ? { ...prev, [planId]: { ...prev[planId], status: "accepted" } } : prev
      );
      activitySinceRef.current = new Date().toISOString();
      setLiveActivity([]);
      const pollTimer = setInterval(() => void pollPlans(), 1000);
      void pollPlans();
      scrollToEnd();

      try {
        const response = await apiFetch("/api/ai/mission/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId, planId, action: "accept", thinkingMode }),
        });
        const data = (await response.json()) as MissionChatResponse & { error?: string };
        if (!response.ok) {
          toast.error(data.error ?? "L'exécution du plan a échoué.");
          return;
        }
        conversationIdRef.current = data.conversationId;
        mergePlans(data.plans);
        mergeGames(data.games);
        setEntries((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", content: data.reply, demo: data.demo, activity: data.activity },
        ]);
        if (data.plans.find((plan) => plan.id === planId)?.status === "completed") toast.success("Plan traité.");
        else toast.info("Exécution interrompue : vérifie les étapes du plan.");
      } catch {
        toast.error("Erreur réseau pendant l'exécution du plan.");
      } finally {
        clearInterval(pollTimer);
        await pollPlans(); // dernier état connu
        setLiveActivity([]);
        setBusy(false);
        scrollToEnd();
      }
    },
    [busy, mergeGames, mergePlans, pollPlans, scrollToEnd, thinkingMode, sounds.unlock]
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
          body: JSON.stringify({ conversationId, planId, action: "refuse", thinkingMode, feedback: feedback || undefined }),
        });
        const data = (await response.json()) as MissionChatResponse & { error?: string };
        if (!response.ok) {
          toast.error(data.error ?? "Le refus n'a pas pu être transmis.");
          return;
        }
        mergePlans(data.plans);
        mergeGames(data.games);
        setEntries((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", content: data.reply, demo: data.demo, activity: data.activity },
        ]);
      } catch {
        toast.error("Erreur réseau. Réessaie.");
      } finally {
        setBusy(false);
        scrollToEnd();
      }
    },
    [busy, mergeGames, mergePlans, scrollToEnd, thinkingMode]
  );

  const resetConversation = () => {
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
      if (text?.trim()) rendered.push(<MarkdownContent key={`text-${index}`} content={text} />);
      const markerType = parts[index + 1];
      const markerId = parts[index + 2];
      if (!markerType || !markerId) break;
      if (markerType.toUpperCase() === "PLAN") {
        const plan = plansById[markerId];
        if (plan) rendered.push(
          <div key={`plan-${markerId}`} className="mt-3">
            <PlanCard
              plan={plan}
              executing={busy && plan.status === "accepted"}
              onAccept={plan.status === "proposed" ? () => void acceptPlan(plan.id) : undefined}
              onRefuse={plan.status === "proposed" ? (fb) => void refusePlan(plan.id, fb) : undefined}
              disabled={busy}
            />
          </div>
        );
      } else {
        const game = gamesById[markerId];
        if (game) rendered.push(<GameExportCard key={`game-${markerId}`} game={game} />);
      }
      index += 3;
    }
    return rendered;
  };

  const connected = studioStatus?.connected ?? false;

  return (
    <div className="mx-auto flex h-[calc(100dvh-56px)] max-w-4xl flex-col px-5 py-5 sm:px-8 lg:h-dvh lg:py-8">
      {/* En-tête */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/10">
          <Bot className="h-5 w-5 text-violet-400" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-50">Chat Luna</h1>
          <p className="text-[13px] text-zinc-400">
            Outils Roblox Studio, playtests et plans d&apos;action acceptés étape par étape.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant={thinkingMode === "thinking" ? "secondary" : "outline"}
            size="sm"
            disabled={busy}
            aria-pressed={thinkingMode === "thinking"}
            aria-label="Mode Thinking"
            title="Réflexion renforcée — peut prendre plus de temps et de crédits"
            className="h-8 gap-1.5 text-xs"
            onClick={() => {
              const mode = thinkingMode === "thinking" ? "standard" : "thinking";
              setThinkingMode(mode);
              try { localStorage.setItem("luna-thinking", mode); } catch { /* optional */ }
            }}
          >
            <BrainCircuit className="h-3.5 w-3.5" /> Thinking
          </Button>
          <Button
            variant="ghost" size="icon" className="h-8 w-8"
            aria-label="Sons des étapes" aria-pressed={soundEnabled}
            title={soundEnabled ? "Couper les sons des étapes" : "Activer les sons des étapes"}
            onClick={() => {
              if (!soundEnabled) sounds.unlock();
              const enabled = !soundEnabled;
              setSoundEnabled(enabled);
              try { localStorage.setItem("luna-step-sounds", enabled ? "on" : "off"); } catch { /* optional */ }
            }}
          >{soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}</Button>
          <ModelIndicator />
          <Button
            variant="outline"
            size="sm"
            onClick={() => setStudioOpen(true)}
            className={cn(
              "h-8 gap-1.5 border-zinc-700 text-[12.5px]",
              connected ? "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10" : "text-zinc-300 hover:bg-zinc-800"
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
            disabled={busy}
            className="h-8 gap-1.5 border-zinc-700 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Nouvelle conversation"
          >
            <Plus className="h-3.5 w-3.5" />
            Nouvelle
          </Button>
        </div>
      </div>

      {/* Fil de conversation */}
      <div ref={scrollRef} className="mt-6 flex-1 space-y-5 overflow-y-auto scrollbar-thin pb-4 pr-1">
        {loadingHistory ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-violet-400" aria-hidden="true" />
          </div>
        ) : entries.length === 0 ? (
          <div className="relative flex h-full flex-col items-center justify-center gap-5 overflow-hidden text-center">
            <div aria-hidden="true" className="absolute h-72 w-72 rounded-full bg-violet-500/10 blur-[90px]" />
            <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-500/20 to-sky-500/10 shadow-[0_0_50px_-20px_rgba(139,92,246,.7)]">
              <LunaMark className="h-7 w-7" />
            </span>
            <div className="relative">
              <p className="text-[17px] font-semibold tracking-tight text-zinc-100">Que veux-tu créer dans Roblox ?</p>
              <p className="mx-auto mt-2 max-w-lg text-[13px] leading-relaxed text-zinc-500">
                Décris ton idée en langage naturel. Luna propose un plan, puis construit les
                scripts, objets, effets et systèmes après ton accord.
              </p>
            </div>
            <div className="relative grid w-full max-w-2xl gap-2 sm:grid-cols-2">
              {SUGGESTIONS(user?.username ?? "toi").map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-left text-[12.5px] leading-relaxed text-zinc-400 transition-all hover:-translate-y-0.5 hover:border-violet-500/40 hover:bg-violet-500/8 hover:text-violet-200"
                >
                  {s}
                </button>
              ))}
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
                  <UserAvatar username={user?.username ?? "?"} avatarUrl={user?.avatarUrl} size={30} />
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
                        <ActivityChip key={activity.id} activity={activity} />
                      ))}
                    </div>
                  ) : null}
                  {renderAssistantContent(entry.content)}
                </div>
              </div>
            )
          )
        )}

        {busy ? (
          <div className="flex gap-3" aria-live="polite" aria-label="Luna travaille">
            <span className="mt-0.5 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/10">
              <LunaMark className="h-4 w-4" />
            </span>
            <div className="max-w-full space-y-2 rounded-xl rounded-tl-sm border border-zinc-800 bg-zinc-925 px-4 py-3 sm:min-w-72">
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-violet-400" aria-hidden="true" />
                <span className="text-[13px] text-zinc-400">{thinkingMode === "thinking" ? "Thinking · Luna analyse et vérifie…" : "Luna utilise ses outils Roblox…"}</span>
              </div>
              {liveActivity.length > 0 ? (
                <div className="space-y-2 border-t border-zinc-800 pt-2" aria-label="Actions Roblox Studio en direct">
                  {liveActivity.slice(-6).map((activity) => (
                    <div key={activity.id} className="space-y-1">
                      <ActivityChip activity={activity} />
                      {activity.detail ? <p className="max-w-md break-words pl-1 text-[11px] leading-relaxed text-zinc-500">{activity.detail}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Zone de saisie — agent créatif */}
      <div className="mt-4 shrink-0 rounded-2xl border border-violet-500/25 bg-gradient-to-b from-zinc-900 to-zinc-950 p-3 shadow-[0_-12px_60px_-35px_rgba(139,92,246,.55)]">
        <div className="flex items-center gap-2 px-2 pb-2">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-40" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-violet-400" />
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-300">Luna Agent</span>
          <span className="text-[11px] text-zinc-600">·</span>
          <span className="text-[11px] text-zinc-500">Plan + outils Roblox + export .rbxlx</span>
          <Sparkles className="ml-auto h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          className="flex items-end gap-2 rounded-xl border border-zinc-800/80 bg-black/25 px-2 py-2 transition-colors focus-within:border-violet-500/40 focus-within:bg-black/35"
        >
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder="Ex : fais-moi un plan pour ajouter un système de quêtes quotidiennes…"
            className="min-h-12 flex-1 resize-none border-0 bg-transparent px-2 py-3 text-[14px] leading-relaxed placeholder:text-zinc-600 focus-visible:ring-0"
            maxLength={4000}
            aria-label="Message pour Luna"
          />
          <div className="flex shrink-0 items-center gap-1.5 pb-1">
            <span className="hidden rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-[10.5px] text-zinc-500 sm:inline">
              Agent
            </span>
            <Button
              type="submit"
              size="icon"
              disabled={!input.trim() || busy}
              className="h-10 w-10 shrink-0 rounded-xl bg-violet-600 text-white shadow-lg shadow-violet-950/40 hover:bg-violet-500"
              aria-label="Envoyer le message"
            >
              <SendHorizontal className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </form>
        <p className="px-2 pb-1 pt-2 text-[10.5px] text-zinc-600">
          Entrée pour envoyer · Maj+Entrée pour aller à la ligne · Luna demande ton accord avant toute modification
        </p>
      </div>

      <StudioDialog
        open={studioOpen}
        onOpenChange={setStudioOpen}
        status={studioStatus}
        loading={studioLoading}
        onRefresh={() => void loadStudioStatus()}
        onRegenerate={() => void studioAction("regenerate")}
        onDisconnect={() => void studioAction("disconnect")}
      />
    </div>
  );
}
