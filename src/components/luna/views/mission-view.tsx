/**
 * Chat Luna (Mission) — conversation avec outils Roblox réels :
 *   - jeux Roblox publics (pseudo → liste des jeux),
 *   - playtests et console via le pont Studio MCP de Luna Desktop,
 *   - plans d'action (« plan de match ») acceptés en un clic, avec étapes
 *     mises à jour en direct pendant l'exécution.
 */
import { apiFetch } from "@/lib/api-client";
import { consumeMissionStream } from "@/lib/mission-stream";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  Box,
  BrainCircuit,
  Bug,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  FileText,
  Gamepad2,
  Image as ImageIcon,
  ListChecks,
  Loader2,
  Paperclip,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Timer,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UserAvatar } from "@/components/luna/user-avatar";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { ChatGptPlanCard } from "@/components/luna/chatgpt-plan-card";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-download";
import { useDailyCredits } from "@/hooks/use-credits";
import { useRetryCooldown } from "@/hooks/use-retry-cooldown";
import { MissionWorkspace } from "@/components/luna/mission-workspace";
import { LunaMark } from "@/components/luna/logo";
import { MarkdownContent } from "@/components/luna/markdown-content";
import { DemoBadge } from "@/components/luna/demo-badge";
import { ModelUsageBadge } from "@/components/luna/model-usage-badge";
import { ModelIndicator } from "@/components/luna/model-indicator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PlanCard } from "@/components/luna/plan-card";
import { QuestionnaireCard } from "@/components/luna/questionnaire-card";
import { StudioDialog } from "@/components/luna/studio-dialog";
import { GameExportCard } from "@/components/luna/game-export-card";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
import { useStepSounds } from "@/hooks/use-step-sounds";
import { changedStepSounds } from "@/lib/plan-sound-events";
import { readThinkingMode, type ThinkingMode } from "@/lib/mission-options";
import {
  decodeQuestionnaireMarker,
  displayUserContent,
  encodeAnswersMarker,
  extractAnswerPayloads,
  formatAnswersText,
  type MissionAnswers,
  type MissionQuestionnaire,
} from "@/lib/mission-questions";
import {
  encodeAttachmentsMarker,
  extractAttachmentSummaries,
  formatAttachmentSize,
  MAX_ATTACHMENT_TOTAL_CHARS,
  MAX_MISSION_ATTACHMENTS,
  readMissionAttachment,
  summarizeAttachments,
  type MissionAttachment,
  type MissionAttachmentSummary,
} from "@/lib/mission-attachments";
import type {
  ActionPlanView,
  GameExportView,
  LunaLearning,
  MissionActivity,
  MissionChatResponse,
  MissionHistory,
  ModelUsage,
  ScreenCapture,
  StudioConnectionStatus,
} from "@/lib/types";
import { DEFAULT_BUILTIN_MODEL, LUNA_LESSON_MAX_LENGTH } from "@/lib/types";
import { isChatGptModelId } from "@/lib/chatgpt-models";
import {
  chatGptComplete,
  chatGptStatus,
  DesktopUpdateRequired,
  isChatGptUsageLimitError,
  openChatGptUsage,
  type ChatGptCompletionMessage,
} from "@/lib/desktop-chatgpt";
import { isLunaDesktop, normalizeDesktopError } from "@/lib/desktop-bridge";

interface MissionEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  demo?: boolean;
  activity?: MissionActivity[];
  model?: ModelUsage;
  streaming?: boolean;
  captures?: ScreenCapture[];
}

const MESSAGE_MARKER_REGEX = /\[\[(PLAN|GAME|QUESTIONS):([^\]]+)\]\]/gi;

const MESSAGE_LIMIT = 4000;

const EFFORT_OPTIONS: Array<{
  value: ThinkingMode;
  label: string;
  title: string;
}> = [
  { value: "standard", label: "Rapide", title: "Réponse rapide, effort faible" },
  { value: "balanced", label: "Équilibré", title: "Réflexion équilibrée" },
  { value: "thinking", label: "Approfondi", title: "Analyse approfondie, effort élevé" },
];

const ATTACHMENT_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.json,.lua,.luau,.ts,.tsx,.js,.jsx,.py,.css,.html,.xml,.yaml,.yml,.toml,.csv,.log,.rbxlx";

async function postLocalTurn(path: "start" | "step", body: unknown) {
  const response = await apiFetch(`/api/ai/mission/local/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error("Serveur Luna injoignable. Vérifie ta connexion et réessaie.");
  });
  if (response.status >= 500) {
    throw new Error("Serveur Luna indisponible. Réessaie dans quelques instants.");
  }
  return response;
}

interface LocalTurnModel {
  id: string;
  slug: string;
  label: string;
}

interface LocalTurnRequest {
  system: string;
  messages: Array<{ role: string; content: string; images?: string[] }>;
  thinkingMode?: ThinkingMode;
}

interface LocalTurnResponse {
  conversationId: string;
  turnId: string;
  model: LocalTurnModel;
  request: LocalTurnRequest;
}

interface LocalStepContinue extends LocalTurnResponse {
  type: "continue";
  activity?: MissionActivity[];
}

interface LocalStepDone {
  type: "done";
  data: MissionChatResponse;
}

type LocalTurnStartInput =
  | {
      kind: "message";
      message: string;
      thinkingMode: ThinkingMode;
      questionMode: boolean;
      answers?: MissionAnswers;
      attachments?: MissionAttachment[];
      conversationId?: string;
    }
  | {
      kind: "plan";
      conversationId: string;
      planId: string;
      action: "accept" | "refuse";
      feedback?: string;
      thinkingMode: ThinkingMode;
    };

const LAUNCHES: Array<{
  icon: React.ComponentType<{ className?: string; size?: number }>;
  tag: string;
  title: string;
  prompt: string;
}> = [
  {
    icon: Sparkles,
    tag: "Créer",
    title: "Créer un jeu d’aventure",
    prompt:
      "Crée un petit jeu d'aventure complet avec GUI, VFX et SFX, puis exporte-le en .rbxlx",
  },
  {
    icon: Gamepad2,
    tag: "Gameplay",
    title: "Ajouter des récompenses quotidiennes",
    prompt:
      "Fais-moi un plan pour ajouter des récompenses quotidiennes avec sauvegarde DataStore",
  },
  {
    icon: Box,
    tag: "Studio",
    title: "Explorer mon projet",
    prompt: "Montre-moi l'arborescence de mon jeu ouvert dans Studio",
  },
  {
    icon: Bug,
    tag: "Vérifier",
    title: "Tester mon jeu",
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
      <span className="mwx-activity-copy">
        <span className="mwx-activity-label">{activity.label}</span>
        {activity.detail ? (
          <small className="mwx-activity-detail">{activity.detail}</small>
        ) : null}
      </span>
    </span>
  );
}

async function postLearning(
  payload: Record<string, unknown>,
): Promise<{ learning?: LunaLearning; error?: string } | null> {
  try {
    const response = await apiFetch("/api/user/learning", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => null)) as {
      learning?: LunaLearning;
      error?: string;
    } | null;
    if (!response.ok || !data?.learning) {
      toast.error(data?.error ?? "Impossible d'enregistrer ce retour.");
      return null;
    }
    const current = useLunaStore.getState().user;
    if (current) {
      useLunaStore.getState().setUser({
        ...current,
        preferences: { ...current.preferences, lunaLearning: data.learning },
      });
    }
    return data;
  } catch {
    toast.error("Erreur réseau pendant l'apprentissage.");
    return null;
  }
}

/**
 * Retour rapide sur une réponse de Luna : « Utile » ou « À améliorer ».
 * Un 👎 ouvre un champ pour transformer la correction en consigne apprise
 * et ainsi améliorer les réponses suivantes, sur tous les assistants.
 */
function AnswerFeedback() {
  const [sent, setSent] = useState<"up" | "down" | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const rate = async (useful: boolean) => {
    if (busy || sent) return;
    setSent(useful ? "up" : "down");
    setBusy(true);
    const data = await postLearning({ action: "feedback", useful });
    setBusy(false);
    if (!data) {
      setSent(null);
      return;
    }
    if (useful) toast.success("Merci ! Luna prend note de ce retour.");
    else setOpen(true);
  };

  const teach = async (event: React.FormEvent) => {
    event.preventDefault();
    const lesson = text.trim();
    if (lesson.length < 3) {
      toast.error("Écris ce que Luna doit retenir (3 caractères minimum).");
      return;
    }
    setBusy(true);
    const data = await postLearning({ action: "teach", text: lesson });
    setBusy(false);
    if (!data) return;
    setText("");
    setOpen(false);
    toast.success(
      "Luna a retenu cette consigne pour toutes ses prochaines réponses.",
    );
  };

  return (
    <div className="mwx-feedback">
      <div className="mwx-feedback-actions">
        <button
          type="button"
          className="mwx-feedback-btn"
          aria-label="Réponse utile"
          aria-pressed={sent === "up"}
          disabled={busy || sent !== null}
          onClick={() => void rate(true)}
        >
          <ThumbsUp size={12} aria-hidden="true" />
          Utile
        </button>
        <button
          type="button"
          className="mwx-feedback-btn"
          aria-label="Réponse à améliorer"
          aria-pressed={sent === "down"}
          disabled={busy || sent !== null}
          onClick={() => void rate(false)}
        >
          <ThumbsDown size={12} aria-hidden="true" />
          À améliorer
        </button>
        {sent === "up" ? (
          <span className="mwx-feedback-thanks">Merci, c&apos;est noté.</span>
        ) : null}
      </div>
      {open ? (
        <form className="mwx-teach" onSubmit={(e) => void teach(e)}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={LUNA_LESSON_MAX_LENGTH}
            placeholder="Que doit retenir Luna pour la prochaine fois ?"
            aria-label="Consigne à apprendre à Luna"
            disabled={busy}
          />
          <button type="submit" disabled={busy || text.trim().length < 3}>
            {busy ? "Enregistrement…" : "Apprendre"}
          </button>
        </form>
      ) : null}
    </div>
  );
}

export function MissionView({
  onMenu,
  desktop = false,
  startFresh: startFreshProp = false,
  onConversation,
  onProjectChange,
}: {
  onMenu: () => void;
  desktop?: boolean;
  onProjectChange?: (name: string) => void;
  startFresh?: boolean;
  onConversation?: (conversationId: string) => void;
}) {
  const [missionId] = useState(() => useLunaStore.getState().missionId);
  const [trackingError, setTrackingError] = useState(false);
  const pollVersion = useRef(0);
  const invalidatePoll = useCallback(() => {
    pollVersion.current++;
  }, []);
  const mounted = useRef(false);
  const [startFresh] = useState(
    () => startFreshProp || !!useLunaStore.getState().missionSeed,
  );
  const onConversationRef = useRef(onConversation);
  const notifiedConversationRef = useRef<string | null>(null);
  useEffect(() => {
    onConversationRef.current = onConversation;
  }, [onConversation]);
  const notifyConversation = useCallback((conversationId: string) => {
    if (!conversationId || notifiedConversationRef.current === conversationId)
      return;
    notifiedConversationRef.current = conversationId;
    onConversationRef.current?.(conversationId);
  }, []);
  const user = useLunaStore((s) => s.user);
  const missionSeed = useLunaStore((s) => s.missionSeed);
  const setMissionSeed = useLunaStore((s) => s.setMissionSeed);
  const { applyFromResponse } = useDailyCredits();
  const {
    active: coolingDown,
    remainingSeconds: cooldownSeconds,
    start: startCooldown,
  } = useRetryCooldown(10_000);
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
  const [questionMode, setQuestionMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [attachments, setAttachments] = useState<MissionAttachment[]>([]);
  const [readingFiles, setReadingFiles] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const attachmentsRef = useRef<MissionAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);
  const addFiles = useCallback(async (incoming: FileList | File[]) => {
    const files = Array.from(incoming);
    if (files.length === 0) return;
    setReadingFiles(true);
    try {
      const current = attachmentsRef.current;
      const accepted: MissionAttachment[] = [];
      let totalChars =
        current.reduce((sum, item) => sum + item.content.length, 0) +
        accepted.reduce((sum, item) => sum + item.content.length, 0);
      for (const file of files) {
        if (current.length + accepted.length >= MAX_MISSION_ATTACHMENTS) {
          toast.error(
            `${MAX_MISSION_ATTACHMENTS} pièces jointes maximum par message.`,
          );
          break;
        }
        try {
          const item = await readMissionAttachment(file);
          if (
            current.some(
              (existing) =>
                existing.name === item.name &&
                existing.size === item.size &&
                existing.kind === item.kind,
            ) ||
            accepted.some(
              (existing) =>
                existing.name === item.name &&
                existing.size === item.size &&
                existing.kind === item.kind,
            )
          ) {
            continue;
          }
          if (totalChars + item.content.length > MAX_ATTACHMENT_TOTAL_CHARS) {
            toast.error(
              `${item.name} dépasse la taille totale autorisée pour les pièces jointes.`,
            );
            continue;
          }
          accepted.push(item);
          totalChars += item.content.length;
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : `Impossible de lire ${file.name}.`,
          );
        }
      }
      if (accepted.length > 0) {
        setAttachments((previous) => [...previous, ...accepted]);
      }
    } finally {
      setReadingFiles(false);
    }
  }, []);
  const plansRef = useRef<Record<string, ActionPlanView>>({});
  const { play, unlock } = useStepSounds(soundEnabled);
  useEffect(() => {
    try {
      setSoundEnabled(localStorage.getItem("luna-step-sounds") !== "off");
      setThinkingMode(
        readThinkingMode(localStorage.getItem("luna-thinking")),
      );
      setQuestionMode(localStorage.getItem("luna-questions") === "on");
    } catch {
      /* Preferences are optional when storage is blocked. */
    }
  }, []);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [studioStatus, setStudioStatus] =
    useState<StudioConnectionStatus | null>(null);
  const activeProject = studioStatus?.connected ? studioStatus.placeName ?? "" : "";
  useEffect(() => {
    onProjectChange?.(activeProject);
    return () => onProjectChange?.("");
  }, [activeProject, onProjectChange]);
  const connectionVersion = useRef(0);
  const [studioLoading, setStudioLoading] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [usageLimitOpen, setUsageLimitOpen] = useState(false);
  const [reconnectOpen, setReconnectOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToEnd = useCallback((instant = false) => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: instant ? "auto" : "smooth",
      });
    });
  }, []);

  useEffect(() => {
    if (entries.length === 0 && !busy) return;
    scrollToEnd(busy);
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

  /* -------------------- État du pont Studio -------------------- */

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
              : "Pont Studio déconnecté.",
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
    notifyConversation(data.conversationId);
    setLiveActivity((previous) => {
      const events = new Map(previous.map((event) => [event.id, event]));
      for (const item of data.activity)
        events.set(item.id, { ...events.get(item.id), ...item });
      return [...events.values()].slice(-30);
    });
  }, [notifyConversation]);

  const appendTurn = useCallback(
    (data: MissionChatResponse, streamId?: string) => {
      recordTurn(data);
      mergePlans(data.plans);
      mergeGames(data.games);
      setEntries((prev) => {
        const entry: MissionEntry = {
          id: streamId ?? `a-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          demo: data.demo,
          activity: data.activity,
          model: data.model,
          ...(data.captures && data.captures.length > 0
            ? { captures: data.captures }
            : {}),
        };
        if (streamId && prev.some((e) => e.id === streamId))
          return prev.map((e) => (e.id === streamId ? entry : e));
        return [...prev, entry];
      });
    },
    [mergeGames, mergePlans, recordTurn],
  );

  /** Lit la réponse en streaming (SSE) ou le JSON de repli, puis finalise le tour. */
  const consumeTurn = useCallback(
    async (
      response: Response,
      streamId: string,
    ): Promise<MissionChatResponse> => {
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        const data = (await response.json()) as MissionChatResponse;
        appendTurn(data, streamId);
        return data;
      }
      let result: MissionChatResponse | null = null;
      let failure: string | null = null;
      await consumeMissionStream(response, (event) => {
        if (event.type === "conversation") {
          conversationIdRef.current = event.conversationId;
          if (mounted.current)
            useLunaStore.setState({ missionId: event.conversationId });
          notifyConversation(event.conversationId);
        } else if (event.type === "delta") {
          const text = event.text;
          setEntries((prev) =>
            prev.some((e) => e.id === streamId)
              ? prev.map((e) =>
                  e.id === streamId
                    ? { ...e, content: e.content + text, streaming: true }
                    : e,
                )
              : [
                  ...prev,
                  {
                    id: streamId,
                    role: "assistant",
                    content: text,
                    streaming: true,
                  },
                ],
          );
        } else if (event.type === "activity") {
          const activity = event.activity;
          setLiveActivity((prev) => {
            const map = new Map(prev.map((item) => [item.id, item]));
            map.set(activity.id, { ...map.get(activity.id), ...activity });
            return [...map.values()].slice(-30);
          });
          setEntries((prev) =>
            prev.map((e) =>
              e.id === streamId
                ? {
                    ...e,
                    activity: [
                      ...(e.activity ?? []).filter(
                        (item) => item.id !== activity.id,
                      ),
                      activity,
                    ],
                  }
                : e,
            ),
          );
        } else if (event.type === "done") {
          const data = event.data;
          result = data;
          appendTurn(data, streamId);
        } else if (event.type === "error") {
          failure = event.error;
        }
      });
      if (failure) throw new Error(failure);
      if (!result) throw new Error("Le flux de réponse s'est interrompu.");
      return result;
    },
    [appendTurn, notifyConversation],
  );

  /* -------------------- Boucle locale ChatGPT (Luna Desktop) -------------------- */

  const updateLocalActivity = useCallback((items: MissionActivity[]) => {
    if (items.length === 0) return;
    setLiveActivity((previous) => {
      const events = new Map(previous.map((event) => [event.id, event]));
      for (const item of items) events.set(item.id, { ...events.get(item.id), ...item });
      return [...events.values()].slice(-30);
    });
  }, []);

  /**
   * Tour de chat dont l'inférence est faite localement avec l'abonnement
   * ChatGPT : le serveur prépare le tour et exécute les outils, le client
   * desktop fournit chaque réponse du modèle sans jamais envoyer ses jetons.
   */
  const runLocalTurn = useCallback(
    async (
      startInput: LocalTurnStartInput,
      streamId: string,
    ): Promise<MissionChatResponse> => {
      let current: LocalTurnResponse | null = null;

      const cancelCurrent = async () => {
        if (!current) return;
        const { conversationId, turnId } = current;
        current = null;
        try {
          const response = await apiFetch("/api/ai/mission/local/cancel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ conversationId, turnId }),
          });
          applyFromResponse(response);
        } catch {
          /* Remboursement best-effort : l'erreur d'origine reste affichée. */
        }
      };

      try {
        const status = await chatGptStatus();
        const account = status?.accounts.find(item => item.key === status.activeKey);
        if (!account?.connected || !account.planEnabled) {
          throw new Error("Reconnecte ton compte ChatGPT pour utiliser ton abonnement.");
        }
        const startResponse = await postLocalTurn("start", startInput);
        applyFromResponse(startResponse);
        if (!startResponse.ok) {
          const data = (await startResponse.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(
            data?.error ?? "Le chat avec ton abonnement ChatGPT n'a pas pu démarrer.",
          );
        }
        const started = (await startResponse.json()) as LocalTurnResponse;
        current = started;
        conversationIdRef.current = started.conversationId;
        if (mounted.current)
          useLunaStore.setState({ missionId: started.conversationId });
        notifyConversation(started.conversationId);

        for (let guard = 0; guard < 40 && current; guard++) {
          const turn = current;
          const messages = turn.request.messages.flatMap<
            ChatGptCompletionMessage
          >((message) =>
            message.role === "user" || message.role === "assistant"
              ? [
                  {
                    role: message.role,
                    content: message.content,
                    ...(message.images && message.images.length > 0
                      ? { images: message.images }
                      : {}),
                  },
                ]
              : [],
          );
          const completion = await chatGptComplete({
            accountKey: account.key,
            model: turn.model.slug,
            system: turn.request.system,
            messages,
            thinkingMode: turn.request.thinkingMode,
          });
          const stepResponse = await postLocalTurn("step", {
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            content: completion.content,
            servedModel: completion.servedModel ?? undefined,
          });
          applyFromResponse(stepResponse);
          const stepData = (await stepResponse.json().catch(() => null)) as
            | LocalStepContinue
            | LocalStepDone
            | { error?: string }
            | null;
          if (!stepResponse.ok) {
            throw new Error(
              (stepData as { error?: string } | null)?.error ??
                "Luna n'a pas pu poursuivre ce tour.",
            );
          }
          if (stepData && "type" in stepData && stepData.type === "done") {
            current = null;
            appendTurn(stepData.data, streamId);
            return stepData.data;
          }
          if (stepData && "type" in stepData && stepData.type === "continue") {
            current = stepData;
            if (stepData.activity?.length) {
              updateLocalActivity(stepData.activity);
            }
            if (stepData.conversationId) {
              conversationIdRef.current = stepData.conversationId;
              notifyConversation(stepData.conversationId);
            }
            continue;
          }
          throw new Error("Réponse locale invalide du serveur Luna.");
        }
        throw new Error(
          "Trop d'étapes pour ce tour Luna. Reformule ou découpe ta demande.",
        );
      } catch (error) {
        await cancelCurrent();
        throw error instanceof Error
          ? error
          : new Error(normalizeDesktopError(error));
      }
    },
    [
      appendTurn,
      applyFromResponse,
      notifyConversation,
      updateLocalActivity,
    ],
  );

  const localModelRequested = useCallback(() => {
    const model = useLunaStore.getState().user?.preferences.builtinModel;
    return Boolean(isLunaDesktop() && model && isChatGptModelId(model));
  }, []);

  const reportTurnFailure = useCallback((error: unknown, fallback: string) => {
    const message =
      error instanceof Error && error.message
        ? error.message
        : normalizeDesktopError(error);
    if (isChatGptUsageLimitError(message)) {
      setUsageLimitOpen(true);
      return;
    }
    if (error instanceof DesktopUpdateRequired) {
      toast.error(message, { action: { label: "Télécharger", onClick: () => window.open(DESKTOP_DOWNLOAD_URL, "_blank", "noopener") } });
      return;
    }
    if (/reconnecte ton compte|aucun compte ChatGPT actif/i.test(message)) {
      toast.error(message, { action: { label: "Reconnecter ChatGPT", onClick: () => setReconnectOpen(true) } });
      return;
    }
    toast.error(message || fallback);
  }, []);

  const switchToLunaCredits = useCallback(async () => {
    const current = useLunaStore.getState().user;
    if (!current) return;
    const preferences = {
      ...current.preferences,
      builtinModel: DEFAULT_BUILTIN_MODEL,
    };
    try {
      const response = await apiFetch("/api/user/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferences),
      });
      if (!response.ok) {
        toast.error("Impossible de changer de modèle pour le moment.");
        return;
      }
      useLunaStore.getState().setUser({ ...current, preferences });
      toast.success("Modèle Luna par défaut réactivé.");
    } catch {
      toast.error("Impossible de changer de modèle pour le moment.");
    }
  }, []);

  /* -------------------- Envoi d'un message -------------------- */

  const send = useCallback(
    async (
      rawMessage: string,
      options?: { answers?: MissionAnswers; attachments?: MissionAttachment[] },
    ) => {
      const outgoing = options?.attachments ?? attachments;
      const typed = rawMessage.trim();
      if ((!typed && outgoing.length === 0) || busy || loadingHistory || coolingDown || readingFiles)
        return;
      unlock();

      const message = typed || "Analyse les pièces jointes.";
      const entryContent =
        outgoing.length > 0
          ? `${encodeAttachmentsMarker(summarizeAttachments(outgoing))}${message}`
          : message;
      const localId = `u-${Date.now()}`;
      const streamId = `a-${Date.now()}-stream`;
      setEntries((prev) => [
        ...prev,
        { id: localId, role: "user", content: entryContent },
      ]);
      setInput("");
      setAttachments([]);
      setBusy(true);
      activitySinceRef.current = new Date().toISOString();

      scrollToEnd();
      let responded = false;
      const wireMessage = displayUserContent(message);
      const local = localModelRequested();
      const restoreDraft = () => {
        if (outgoing.length > 0) setAttachments(outgoing);
        setInput(displayUserContent(message) === "Analyse les pièces jointes." && !typed ? "" : displayUserContent(message));
      };

      try {
        if (local) {
          await runLocalTurn(
            {
              kind: "message",
              message: wireMessage,
              thinkingMode,
              questionMode,
              answers: options?.answers,
              ...(outgoing.length > 0 ? { attachments: outgoing } : {}),
              conversationId: conversationIdRef.current ?? undefined,
            },
            streamId,
          );
          responded = true;
          return;
        }
        const response = await apiFetch("/api/ai/mission", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            message: wireMessage,
            thinkingMode,
            questionMode,
            answers: options?.answers,
            ...(outgoing.length > 0 ? { attachments: outgoing } : {}),
            conversationId: conversationIdRef.current ?? undefined,
          }),
        });
        responded = true;
        applyFromResponse(response);
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          toast.error(data?.error ?? "Luna n'a pas répondu. Réessaie.");
          startCooldown();
          setEntries((prev) => prev.filter((e) => e.id !== localId));
          restoreDraft();
          return;
        }
        await consumeTurn(response, streamId);
      } catch (error) {
        startCooldown();
        if (local) {
          reportTurnFailure(error, "Luna n'a pas répondu. Réessaie.");
          setEntries((prev) =>
            prev.filter((e) => e.id !== localId && e.id !== streamId),
          );
          restoreDraft();
        } else if (responded) {
          toast.error(
            error instanceof Error && error.message
              ? error.message
              : "Erreur réseau. Réessaie.",
          );
          setEntries((prev) => prev.filter((e) => e.id !== streamId));
          if (outgoing.length > 0) setAttachments(outgoing);
          setInput((draft) => draft || (typed ? displayUserContent(message) : ""));
        } else {
          toast.error("Erreur réseau. Réessaie.");
          setEntries((prev) =>
            prev.filter((e) => e.id !== localId && e.id !== streamId),
          );
          restoreDraft();
        }
      } finally {
        setBusy(false);
        scrollToEnd();
        if (mounted.current && conversationIdRef.current) await pollPlans();
      }
    },
    [
      applyFromResponse,
      attachments,
      busy,
      consumeTurn,
      coolingDown,
      loadingHistory,
      localModelRequested,
      pollPlans,
      questionMode,
      readingFiles,
      reportTurnFailure,
      runLocalTurn,
      scrollToEnd,
      startCooldown,
      thinkingMode,
      unlock,
    ],
  );

  /* -------------------- Acceptation / refus de plan -------------------- */

  const acceptPlan = useCallback(
    async (planId: string) => {
      const conversationId = conversationIdRef.current;
      if (!conversationId || busy || coolingDown) return;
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
      const streamId = `a-${Date.now()}-stream`;
      const local = localModelRequested();

      void pollPlans();
      scrollToEnd();

      try {
        let data: MissionChatResponse;
        if (local) {
          data = await runLocalTurn(
            {
              kind: "plan",
              conversationId,
              planId,
              action: "accept",
              thinkingMode,
            },
            streamId,
          );
        } else {
          const response = await apiFetch("/api/ai/mission/plan", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "text/event-stream",
            },
            body: JSON.stringify({
              conversationId,
              planId,
              action: "accept",
              thinkingMode,
            }),
          });
          applyFromResponse(response);
          if (!response.ok) {
            const data = (await response.json().catch(() => null)) as {
              error?: string;
            } | null;
            toast.error(data?.error ?? "L'exécution du plan a échoué.");
            startCooldown();
            return;
          }
          data = await consumeTurn(response, streamId);
        }
        if (
          data.plans.find((plan) => plan.id === planId)?.status === "completed"
        )
          toast.success("Plan traité.");
        else toast.info("Exécution interrompue : vérifie les étapes du plan.");
      } catch (error) {
        startCooldown();
        if (local) {
          reportTurnFailure(
            error,
            "Erreur réseau pendant l'exécution du plan.",
          );
        } else {
          toast.error(
            error instanceof Error && error.message
              ? error.message
              : "Erreur réseau pendant l'exécution du plan.",
          );
        }
        setEntries((prev) => prev.filter((e) => e.id !== streamId));
      } finally {
        setBusy(false);
        scrollToEnd();
        if (mounted.current && conversationIdRef.current) await pollPlans(); // dernier état connu
      }
    },
    [
      applyFromResponse,
      busy,
      consumeTurn,
      coolingDown,
      localModelRequested,
      pollPlans,
      reportTurnFailure,
      runLocalTurn,
      scrollToEnd,
      startCooldown,
      thinkingMode,
      unlock,
    ],
  );

  const refusePlan = useCallback(
    async (planId: string, feedback: string) => {
      const conversationId = conversationIdRef.current;
      if (!conversationId || busy || coolingDown) return;

      setBusy(true);
      const streamId = `a-${Date.now()}-stream`;
      const local = localModelRequested();
      try {
        if (local) {
          await runLocalTurn(
            {
              kind: "plan",
              conversationId,
              planId,
              action: "refuse",
              feedback: feedback || undefined,
              thinkingMode,
            },
            streamId,
          );
          return;
        }
        const response = await apiFetch("/api/ai/mission/plan", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            conversationId,
            planId,
            action: "refuse",
            thinkingMode,
            feedback: feedback || undefined,
          }),
        });
        applyFromResponse(response);
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          toast.error(data?.error ?? "Le refus n'a pas pu être transmis.");
          startCooldown();
          return;
        }
        await consumeTurn(response, streamId);
      } catch (error) {
        startCooldown();
        if (local) {
          reportTurnFailure(error, "Erreur réseau. Réessaie.");
        } else {
          toast.error(
            error instanceof Error && error.message
              ? error.message
              : "Erreur réseau. Réessaie.",
          );
        }
        setEntries((prev) => prev.filter((e) => e.id !== streamId));
      } finally {
        setBusy(false);
        scrollToEnd();
      }
    },
    [
      applyFromResponse,
      busy,
      consumeTurn,
      coolingDown,
      localModelRequested,
      reportTurnFailure,
      runLocalTurn,
      scrollToEnd,
      startCooldown,
      thinkingMode,
    ],
  );

  const submitAnswers = useCallback(
    (questionnaire: MissionQuestionnaire, answers: MissionAnswers) => {
      const message = `${encodeAnswersMarker(answers)}\n${formatAnswersText(questionnaire, answers)}`;
      void send(message, { answers });
    },
    [send],
  );

  const resetConversation = () => {
    pollVersion.current++;
    notifiedConversationRef.current = null;
    useLunaStore.setState({ missionId: null });
    setTrackingError(false);
    setInput("");
    setAttachments([]);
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
    const answerPayloads = entries.flatMap((entry) =>
      entry.role === "user" ? extractAnswerPayloads(entry.content) : [],
    );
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
                disabled={busy || coolingDown}
              />
            </div>,
          );
      } else if (markerType.toUpperCase() === "QUESTIONS") {
        const questionnaire = decodeQuestionnaireMarker(markerId);
        if (questionnaire) {
          const answers = answerPayloads.find(
            (payload) => payload.questionnaireId === questionnaire.id,
          );
          rendered.push(
            <QuestionnaireCard
              key={`questions-${markerId}`}
              questionnaire={questionnaire}
              answers={answers}
              disabled={busy || loadingHistory || coolingDown}
              onSubmit={(payload) => submitAnswers(questionnaire, payload)}
            />,
          );
        }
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
  const streamingEntry = entries.find((entry) => entry.streaming);

  const fillPrompt = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => composer.current?.focus());
  };

  return (
    <>
      <MissionWorkspace
        desktop={desktop}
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
          if (next.length > MESSAGE_LIMIT) {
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
            disabled={busy || loadingHistory || coolingDown}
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
                    <LunaMark className="size-8" />
                  </div>
                  <h2>Que veux-tu construire dans Studio&nbsp;?</h2>
                  <p>
                    Pars d’une idée ou choisis une piste ci-dessous. Tu pourras
                    relire le plan avant que Luna modifie ton jeu.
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
                        <div className="mwx-bubble">
                          {(() => {
                            const files = extractAttachmentSummaries(entry.content);
                            if (files.length === 0) return null;
                            return (
                              <div className="mwx-file-chips">
                                {files.map((file, index) => (
                                  <span
                                    key={`${file.name}-${index}`}
                                    className="mwx-file-chip"
                                    data-kind={file.kind}
                                    title={`${file.name} · ${formatAttachmentSize(file.size)}`}
                                  >
                                    {file.kind === "image" ? (
                                      <ImageIcon size={12} aria-hidden="true" />
                                    ) : (
                                      <FileText size={12} aria-hidden="true" />
                                    )}
                                    <span className="mwx-file-chip-name">
                                      {file.name}
                                    </span>
                                    <small>{formatAttachmentSize(file.size)}</small>
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                          <span>{displayUserContent(entry.content)}</span>
                        </div>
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
                        <ModelUsageBadge model={entry.model} className="mb-2" />
                        {entry.activity && entry.activity.length > 0 ? (
                          <div className="mwx-activity-row">
                            {entry.activity.map((item) => (
                              <ActivityChip key={item.id} activity={item} />
                            ))}
                          </div>
                        ) : null}
                        <div
                          className={`mwx-prose${entry.streaming ? " is-streaming" : ""}`}
                        >
                          {renderAssistantContent(entry.content)}
                        </div>
                        {entry.captures && entry.captures.length > 0 ? (
                          <div className="mwx-captures">
                            {entry.captures.map((capture, index) => (
                              <figure
                                key={`${entry.id}-capture-${index}`}
                                className="mwx-capture"
                              >
                                <a
                                  href={capture.dataUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Ouvrir la capture en grand"
                                >
                                  <img
                                    src={capture.dataUrl}
                                    alt={
                                      capture.label ??
                                      `${capture.source}${capture.width ? ` (${capture.width}×${capture.height})` : ""}`
                                    }
                                    loading="lazy"
                                  />
                                </a>
                                <figcaption>
                                  {capture.label ??
                                    `${capture.source}${capture.width ? ` · ${capture.width}×${capture.height}` : ""}`}
                                </figcaption>
                              </figure>
                            ))}
                          </div>
                        ) : null}
                        {!entry.streaming ? <AnswerFeedback /> : null}
                      </div>
                    </div>
                  ),
                )
              )}

              {busy && !streamingEntry ? (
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
                      {latestActivity?.status === "running" ? (
                        <>
                          {latestActivity.label}
                          {latestActivity.detail ? (
                            <span className="mwx-thinking-detail">
                              {latestActivity.detail}
                            </span>
                          ) : null}
                        </>
                      ) : thinkingMode === "thinking" ? (
                        "Luna vérifie les hypothèses et prépare son plan…"
                      ) : (
                        "Luna orchestre ses outils Roblox et prépare sa réponse…"
                      )}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="mwx-dock">
            {input.length >= MESSAGE_LIMIT - 400 && (
              <div className="mwx-dock-top">
                <span className="mwx-length" role="status">
                  {MESSAGE_LIMIT - input.length} caractères restants
                </span>
              </div>
            )}
            <form
              className={`mwx-composer${dragActive ? " is-dragging" : ""}`}
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              onDragOver={(e) => {
                if (e.dataTransfer?.types?.includes("Files")) {
                  e.preventDefault();
                  setDragActive(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDragActive(false);
                }
              }}
              onDrop={(e) => {
                if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                  e.preventDefault();
                  setDragActive(false);
                  void addFiles(e.dataTransfer.files);
                }
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ATTACHMENT_ACCEPT}
                className="mwx-file-input"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void addFiles(e.target.files);
                  }
                  e.target.value = "";
                }}
              />
              <div className="mwx-composer-box">
                {dragActive ? (
                  <div className="mwx-drop-hint" aria-hidden="true">
                    <Paperclip size={15} /> Dépose tes fichiers ou images ici
                  </div>
                ) : null}
                {attachments.length > 0 || readingFiles ? (
                  <div className="mwx-attachments-preview">
                    {attachments.map((attachment, index) => (
                      <div
                        key={`${attachment.name}-${index}`}
                        className="mwx-attachment"
                        data-kind={attachment.kind}
                      >
                        {attachment.kind === "image" ? (
                          <img
                            src={attachment.content}
                            alt={attachment.name}
                            className="mwx-attachment-thumb"
                          />
                        ) : (
                          <span className="mwx-attachment-icon" aria-hidden="true">
                            <FileText size={15} />
                          </span>
                        )}
                        <span className="mwx-attachment-meta">
                          <strong>{attachment.name}</strong>
                          <small>{formatAttachmentSize(attachment.size)}</small>
                        </span>
                        <button
                          type="button"
                          className="mwx-attachment-remove"
                          aria-label={`Retirer ${attachment.name}`}
                          title="Retirer"
                          onClick={() =>
                            setAttachments((previous) =>
                              previous.filter((_, i) => i !== index),
                            )
                          }
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {readingFiles ? (
                      <span className="mwx-attachment-loading" role="status">
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                        Lecture…
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <textarea
                  ref={composer}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onPaste={(e) => {
                    const files = e.clipboardData?.files;
                    if (files && files.length > 0) {
                      e.preventDefault();
                      void addFiles(files);
                    }
                  }}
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
                  maxLength={MESSAGE_LIMIT}
                  aria-label="Message pour Luna"
                  title="Entrée pour envoyer · Maj+Entrée pour une ligne"
                />
                <div className="mwx-composer-bar">
                  <div className="mwx-composer-tools">
                  <button
                    type="button"
                    className="mwx-icon-btn mwx-attach-btn"
                    aria-label="Joindre un fichier ou une image"
                    title="Joindre un fichier texte ou une image (ou glisser-déposer)"
                    disabled={
                      busy ||
                      loadingHistory ||
                      readingFiles ||
                      attachments.length >= MAX_MISSION_ATTACHMENTS
                    }
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip size={15} aria-hidden="true" />
                  </button>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button type="button" className="mwx-mode-btn" aria-label="Options du message">
                        <BrainCircuit size={15} aria-hidden="true" /> Options
                      </button>
                    </PopoverTrigger>
                    <PopoverContent side="top" align="start" collisionPadding={12} aria-label="Options du message">
                  <p className="mb-2 text-sm font-medium">Effort de réflexion</p>
                  <div
                    className="mwx-effort"
                    role="group"
                    aria-label="Effort de réflexion"
                    title="Effort de réflexion"
                  >
                    <span className="mwx-effort-icon" aria-hidden="true">
                      <BrainCircuit size={14} />
                    </span>
                    {EFFORT_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className="mwx-effort-option"
                        aria-pressed={thinkingMode === option.value}
                        aria-label={`Effort de réflexion : ${option.label}`}
                        title={option.title}
                        disabled={busy || coolingDown}
                        onClick={() => {
                          setThinkingMode(option.value);
                          try {
                            localStorage.setItem("luna-thinking", option.value);
                          } catch {
                            /* optional */
                          }
                        }}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="mwx-mode-btn"
                    aria-pressed={questionMode}
                    aria-label="Mode Questions"
                    title="Luna prépare un questionnaire à cocher avant d'agir"
                    disabled={busy || coolingDown}
                    onClick={() => {
                      const next = !questionMode;
                      setQuestionMode(next);
                      try {
                        localStorage.setItem(
                          "luna-questions",
                          next ? "on" : "off",
                        );
                      } catch {
                        /* optional */
                      }
                    }}
                  >
                    <ListChecks size={14} />{" "}
                    <span>Questions</span>
                  </button>
                  <button
                    type="button"
                    className="mwx-mode-btn"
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
                    <span>Sons {soundEnabled ? "activés" : "coupés"}</span>
                  </button>
                  </div>
                    </PopoverContent>
                  </Popover>
                  </div>
                  <div className="mwx-composer-actions">
                    <div className="mwx-model">
                      <ModelIndicator />
                    </div>
                    <button
                      type="submit"
                      className="mwx-send"
                      disabled={
                        (!input.trim() && attachments.length === 0) ||
                        busy ||
                        loadingHistory ||
                        coolingDown ||
                        readingFiles
                      }
                      aria-label="Envoyer le message"
                      title="Envoyer (Entrée) · Maj+Entrée pour une ligne"
                    >
                      <ArrowUp size={17} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </form>
            <p
              className={`mwx-footnote${coolingDown ? " is-cooldown" : ""}`}
              role={coolingDown ? "status" : undefined}
              aria-live={coolingDown ? "polite" : undefined}
            >
              {coolingDown ? (
                <>
                  <Timer size={12} aria-hidden="true" /> Nouvelle tentative IA
                  possible dans {cooldownSeconds} s
                </>
              ) : (
                <>
                  <ShieldCheck size={12} aria-hidden="true" /> Luna prépare un
                  plan et attend ton accord avant chaque modification dans
                  Studio.
                </>
              )}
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
      <Dialog open={reconnectOpen} onOpenChange={setReconnectOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reconnecter ChatGPT</DialogTitle>
            <DialogDescription>Une fois le compte connecté, ferme cette fenêtre pour reprendre ton message.</DialogDescription>
          </DialogHeader>
          <ChatGptPlanCard />
        </DialogContent>
      </Dialog>
      <Dialog open={usageLimitOpen} onOpenChange={setUsageLimitOpen}>
        <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[16px] text-zinc-50">
              <ModelBrandIcon brand="openai" size={22} />
              Limite d&apos;utilisation ChatGPT atteinte
            </DialogTitle>
            <DialogDescription className="text-[12.5px] leading-relaxed text-zinc-400">
              Ton abonnement ChatGPT a atteint sa limite d&apos;utilisation pour
              le moment. Tu peux suivre ton utilisation ou attendre le
              rétablissement de ton quota, ou continuer avec les crédits Luna et
              un autre modèle.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button
              type="button"
              onClick={() => {
                setUsageLimitOpen(false);
                void openChatGptUsage();
              }}
              className="w-full bg-violet-600 text-white hover:bg-violet-500"
            >
              <ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Manage usage
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setUsageLimitOpen(false);
                void switchToLunaCredits();
              }}
              className="w-full border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
            >
              Continuer avec les crédits Luna
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
