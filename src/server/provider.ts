/**
 * Fournisseur IA de Luna AI.
 *
 * Le modèle est choisi côté serveur. Aucun fournisseur ou modèle n'est
 * configuré depuis le navigateur : les clés restent privées et le site
 * conserve une qualité constante pour tous les comptes.
 */
import {
  BUILTIN_MODELS,
  DEFAULT_BUILTIN_MODEL,
  type AiProviderId,
  type ModelUsage,
} from "@/lib/types";
import {
  GatewayError,
  generateImage,
  streamChatCompletion,
} from "@lovable.dev/ai-gateway";
import {
  reasoningEffort,
  THINKING_GUIDE,
  type ThinkingMode,
} from "@/lib/mission-options";
import {
  PROVIDER_KEY_ENV,
  PROVIDER_LABELS,
  resolveRoutes,
  routesForModel,
  type ModelRouteSpec,
} from "@/server/model-routes";
import {
  USER_PROVIDERS,
  parseByokModelId,
  type UserProviderId,
} from "@/lib/ai-providers";
import { isChatGptModelId } from "@/lib/chatgpt-models";
import {
  getUserProviderKey,
  UserProviderError,
} from "@/server/user-providers";

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
  /** Images jointes (data URL) pour les modèles compatibles vision. */
  images?: string[];
}

type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

/** Convertit les messages Luna au format OpenAI chat-completions (texte + images). */
function toChatMessages(
  messages: AiMessage[],
): Array<
  | { role: "user"; content: string | ChatContentPart[] }
  | { role: "assistant"; content: string }
> {
  return messages.map((message) => {
    if (message.role === "user") {
      if (message.images && message.images.length > 0) {
        const parts: ChatContentPart[] = [
          { type: "text", text: message.content },
          ...message.images.map(
            (url): ChatContentPart => ({
              type: "image_url",
              image_url: { url },
            }),
          ),
        ];
        return { role: "user" as const, content: parts };
      }
      return { role: "user" as const, content: message.content };
    }
    return { role: "assistant" as const, content: message.content };
  });
}

/** Repli texte pour les fournisseurs sans vision : signale les images ignorées. */
function textWithImageNote(message: AiMessage): string {
  if (!message.images || message.images.length === 0) return message.content;
  return `${message.content}\n[${message.images.length} image(s) jointe(s) non transmise(s) : ce fournisseur ne prend pas en charge les images.]`;
}

export interface AiCallResult {
  content: string;
  provider: AiProviderId;
  demo: boolean;
  /** Modèle demandé, route réellement utilisée et modèle servi. */
  model: ModelUsage;
}

interface ProviderTextResult {
  content: string;
  /** Modèle réellement servi quand le fournisseur l'indique. */
  servedModel: string | null;
}

export function availableProvider(): Exclude<AiProviderId, "demo"> {
  return "lovable";
}

export function aiProviderLabel(): AiProviderId {
  return availableProvider();
}

const GATEWAY_MODEL = DEFAULT_BUILTIN_MODEL;

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** Consignes communes : qualité des builds UI et du Luau, ajoutées à chaque assistant. */
const QUALITY_GUIDE = `

## Exigences de qualité Luna (toujours appliquer)
- Luau moderne et typé (--!strict quand pertinent), services via game:GetService, aucune API dépréciée (pas de wait(), spawn(), delay() : utiliser task.wait/task.spawn/task.delay).
- Sécurité : ne jamais faire confiance au client ; valider tous les RemoteEvent/RemoteFunction côté serveur (types, distances, cooldowns).
- Interfaces (UI) soignées et professionnelles :
  - ScreenGui avec ResetOnSpawn = false, IgnoreGuiInset réfléchi, ZIndexBehavior = Sibling.
  - Combiner Scale et Offset selon le contenu, AnchorPoint adapté, UIAspectRatioConstraint / UISizeConstraint pour mobile, tablette et PC.
  - Mise en page avec UIListLayout / UIGridLayout / UIPadding, jamais de positions codées en dur pour des listes.
  - Direction artistique adaptée au jeu et à la demande : palette cohérente, contraste lisible, UICorner/UIStroke/UIGradient seulement si utiles, police Roblox réelle ou FontFace autorisée ; TextScaled avec UITextSizeConstraint seulement si pertinent.
  - Animations fluides avec TweenService (ouverture/fermeture, survol, clic), feedback visuel sur chaque bouton.
  - Compatible manette et tactile (Activated plutôt que MouseButton1Click), lisible et accessible.
- Pour une correction, relie le symptôme à une observation du projet. Si tu ne peux pas lancer le jeu, donne la manipulation et le résultat attendu pour que le créateur puisse vérifier.
- Pour une mécanique multijoueur, vérifie au moins un cas à deux joueurs quand il est pertinent (par exemple, un achat effectué par un joueur ne débite que son propre solde).
- Code organisé (ModuleScripts réutilisables), commenté en français, prêt à coller dans Roblox Studio.`;

export class AiGatewayError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AiGatewayError";
    this.status = status;
  }
}

/** Appel au modèle intégré (Lovable AI), en streaming consommé côté serveur. */
async function callGateway(
  system: string,
  messages: AiMessage[],
  model: string = GATEWAY_MODEL,
  mode: ThinkingMode = "standard",
  onDelta?: (delta: string) => void,
): Promise<ProviderTextResult> {
  const payload = {
    messages: [
      { role: "system" as const, content: system },
      ...toChatMessages(messages),
    ],
    reasoning_effort: reasoningEffort(mode),
  };
  try {
    const stream = await (() => {
      switch (model) {
        case "google/gemini-4-argon":
          return streamChatCompletion({
            ...payload,
            model: "google/gemini-4-argon",
          });
        case "google/gemini-3.8-flash":
          return streamChatCompletion({
            ...payload,
            model: "google/gemini-3.8-flash",
          });
        case "openai/gpt-6-sol":
          return streamChatCompletion({
            ...payload,
            model: "openai/gpt-6-sol",
          });
        case "openai/gpt-6-astra":
          return streamChatCompletion({
            ...payload,
            model: "openai/gpt-6-astra",
          });
        default:
          throw new AiGatewayError(
            400,
            "Modèle Luna inconnu. Choisis un modèle intégré disponible.",
          );
      }
    })();
    let content = "";
    let servedModel: string | null = null;
    for await (const event of stream) {
      const reported = (event as { model?: unknown }).model;
      if (typeof reported === "string" && reported.trim())
        servedModel = reported;
      if ("choices" in event) {
        const delta = event.choices[0]?.delta.content ?? "";
        if (delta) {
          content += delta;
          onDelta?.(delta);
        }
      }
    }
    if (!content.trim())
      throw new AiGatewayError(502, "Réponse du modèle vide.");
    return { content, servedModel };
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    console.error("[Luna AI] Gateway", error.code, error.ids, error.outcome);
    const status = error.httpStatus ?? 502;
    const message =
      status === 429
        ? "Trop de demandes. Réessaie dans quelques instants."
        : status === 402
          ? "Les crédits IA du site sont épuisés. Réessaie plus tard."
          : status === 403
            ? "Ce modèle est indisponible pour ce site."
            : "La génération n'a pas pu aboutir. Ta demande est conservée ; vérifie avant de la relancer.";
    throw new AiGatewayError(status, message);
  }
}

interface OpenAiCompatibleResponse {
  model?: unknown;
  choices?: Array<{
    message?: {
      content?: unknown;
      text?: unknown;
    };
  }>;
  error?: { message?: string };
}

interface CompatOptions {
  /** Plafond de jetons de sortie accepté par le fournisseur. */
  maxTokensCap?: number;
  /** En-têtes supplémentaires éventuels. */
  headers?: Record<string, string>;
}

/** Texte d'un contenu OpenAI (chaîne, objet texte ou tableau de parties). */
function deltaContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(deltaContent).join("");
  if (value && typeof value === "object") {
    const record = value as { text?: unknown; content?: unknown };
    if (typeof record.text === "string") return record.text;
    if (record.content !== undefined) return deltaContent(record.content);
  }
  return "";
}

function reportedModel(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string | null,
  model: string,
  system: string,
  messages: AiMessage[],
  mode: ThinkingMode,
  onDelta?: (delta: string) => void,
  options: CompatOptions = {},
): Promise<ProviderTextResult> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const requestedMax = { standard: 16384, balanced: 24576, thinking: 32768 }[
    mode
  ];
  const supportsEffort =
    baseUrl === "https://api.groq.com/openai/v1" &&
    (model === "openai/gpt-oss-120b" || model === "openai/gpt-oss-20b");
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          ...toChatMessages(messages),
        ],
        temperature: 0.25,
        max_tokens: options.maxTokensCap
          ? Math.min(requestedMax, options.maxTokensCap)
          : requestedMax,
        ...(supportsEffort ? { reasoning_effort: reasoningEffort(mode) } : {}),
        ...(onDelta ? { stream: true } : {}),
      }),
      signal: AbortSignal.timeout(onDelta ? 180_000 : 90_000),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AiGatewayError(
      502,
      timedOut
        ? "Le fournisseur IA a mis trop de temps à répondre."
        : "Impossible de joindre le fournisseur IA.",
    );
  }

  const headerModel = reportedModel(
    response.headers.get("x-model-used"),
    response.headers.get("x-model"),
  );
  const contentType = response.headers.get("content-type") ?? "";
  if (
    onDelta &&
    response.ok &&
    contentType.includes("text/event-stream") &&
    response.body
  ) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let servedModel: string | null = headerModel;
    let streamError: string | null = null;
    let finished = false;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return;
      const payload = trimmed.slice(5).trim();
      if (!payload) return;
      if (payload === "[DONE]") {
        finished = true;
        return;
      }
      try {
        const parsed = JSON.parse(payload) as {
          model?: unknown;
          choices?: Array<{
            delta?: { content?: unknown; text?: unknown };
            message?: { content?: unknown };
          }>;
          error?: { message?: string };
        };
        if (parsed.error?.message) {
          streamError = parsed.error.message;
          return;
        }
        const modelFromChunk = reportedModel(parsed.model);
        if (modelFromChunk) servedModel = modelFromChunk;
        const choice = parsed.choices?.[0];
        const text = deltaContent(
          choice?.delta?.content ?? choice?.delta?.text,
        );
        if (text) {
          content += text;
          onDelta(text);
        }
      } catch {
        /* Ligne SSE non JSON (commentaire keep-alive) : ignorée. */
      }
    };

    try {
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          handleLine(buffer.slice(0, newline).replace(/\r$/, ""));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
          if (finished || streamError) break;
        }
        if (streamError) break;
      }
    } catch {
      if (!content.trim() && !streamError)
        streamError = "Le flux du fournisseur IA s'est interrompu.";
    }
    if (finished) await reader.cancel().catch(() => undefined);
    buffer += decoder.decode();
    if (!streamError && !finished && buffer.trim()) handleLine(buffer);
    if (streamError) {
      await reader.cancel().catch(() => undefined);
      throw new AiGatewayError(502, streamError);
    }
    if (!content.trim())
      throw new AiGatewayError(502, "Réponse du modèle vide.");
    return { content, servedModel };
  }

  const data = (await response
    .json()
    .catch(() => null)) as OpenAiCompatibleResponse | null;
  if (!response.ok || data?.error) {
    throw new AiGatewayError(
      response.status,
      data?.error?.message ?? `Le fournisseur IA a répondu ${response.status}.`,
    );
  }
  const message = data?.choices?.[0]?.message;
  const content = deltaContent(message?.content) || deltaContent(message?.text);
  if (!content.trim()) throw new AiGatewayError(502, "Réponse du modèle vide.");
  const servedModel = reportedModel(headerModel, data?.model);
  onDelta?.(content);
  return { content, servedModel };
}

/**
 * Repli sans clé (Pollinations, GET texte simple) : dernier recours quand
 * aucun fournisseur configuré ne répond. Le prompt est compacté pour tenir
 * dans l'URL.
 */
async function callPollinations(
  system: string,
  messages: AiMessage[],
  onDelta?: (delta: string) => void,
): Promise<ProviderTextResult> {
  const lastUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  const lastUser = lastUserMessage
    ? textWithImageNote(lastUserMessage)
    : "";
  const prompt = `${system.slice(-3200)}\n\n${lastUser.slice(-2000)}`;
  let response: Response;
  try {
    response = await fetch(
      `https://text.pollinations.ai/${encodeURIComponent(prompt)}`,
      {
        headers: { Accept: "text/plain" },
        signal: AbortSignal.timeout(75_000),
      },
    );
  } catch {
    throw new AiGatewayError(502, "Impossible de joindre Pollinations.");
  }
  const servedModel = reportedModel(
    response.headers.get("x-model-used"),
    response.headers.get("x-model"),
  );
  const body = (await response.text().catch(() => "")).trim();
  if (!response.ok || !body) {
    let detail = "";
    try {
      detail =
        (JSON.parse(body) as { error?: { message?: string } }).error?.message ??
        "";
    } catch {
      /* Corps non JSON. */
    }
    throw new AiGatewayError(
      response.status || 502,
      detail || `Pollinations a répondu ${response.status}.`,
    );
  }
  if (body.startsWith("{") && body.includes('"error"')) {
    throw new AiGatewayError(502, "Réponse Pollinations invalide.");
  }
  onDelta?.(body);
  return { content: body, servedModel };
}

async function callCohere(
  apiKey: string,
  model: string,
  system: string,
  messages: AiMessage[],
  mode: ThinkingMode,
  onDelta?: (delta: string) => void,
): Promise<ProviderTextResult> {
  const response = await fetch("https://api.cohere.com/v2/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        ...messages.map((message) => ({
          role: message.role,
          content: textWithImageNote(message),
        })),
      ],
      temperature: 0.25,
      max_tokens: mode === "standard" ? 4096 : 8192,
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const data = (await response.json().catch(() => null)) as {
    model?: unknown;
    message?: { content?: Array<{ type?: string; text?: string }> };
    error?: { message?: string };
  } | null;
  if (!response.ok || data?.error) {
    throw new AiGatewayError(
      response.status,
      data?.error?.message ?? `Cohere a répondu ${response.status}.`,
    );
  }
  const content =
    data?.message?.content?.map((part) => part.text ?? "").join("") ?? "";
  if (!content.trim()) throw new AiGatewayError(502, "Réponse Cohere vide.");
  onDelta?.(content);
  return { content, servedModel: reportedModel(data?.model) };
}

/* ------------------------------------------------------------------ */
/* Point d'entrée unique                                               */
/* ------------------------------------------------------------------ */

/**
 * Appelle le modèle Luna intégré côté serveur. Les erreurs sont propagées
 * pour afficher un message clair (plus de faux « mode démo » silencieux).
 */
function apiKeyFor(provider: AiProviderId): string | null {
  const envName = PROVIDER_KEY_ENV[provider];
  if (!envName) return null;
  return process.env[envName]?.trim() || null;
}

async function runRoute(
  route: ModelRouteSpec,
  fullSystem: string,
  messages: AiMessage[],
  mode: ThinkingMode,
  emit?: (delta: string) => void,
): Promise<ProviderTextResult> {
  const apiKey = apiKeyFor(route.provider);
  switch (route.provider) {
    case "lovable":
      return callGateway(
        fullSystem,
        messages,
        route.model ?? GATEWAY_MODEL,
        mode,
        emit,
      );
    case "flm":
      return callOpenAiCompatible(
        "https://flm.stonech.at/v1",
        "flm_anonymous",
        route.model ?? "auto",
        fullSystem,
        messages,
        mode,
        emit,
        { maxTokensCap: 8192 },
      );
    case "grexlabs":
      return callOpenAiCompatible(
        "https://www.grexlabs.in/api/v1",
        null,
        route.model ?? "auto:free",
        fullSystem,
        messages,
        mode,
        emit,
        { maxTokensCap: 8192 },
      );
    case "pollinations":
      return callPollinations(fullSystem, messages, emit);
    case "openrouter":
      if (!apiKey) throw new AiGatewayError(503, "Clé OpenRouter absente.");
      return callOpenAiCompatible(
        OPENROUTER_BASE_URL,
        apiKey,
        route.model ?? "openrouter/free",
        fullSystem,
        messages,
        mode,
        emit,
      );
    case "xkiro":
      if (!apiKey) throw new AiGatewayError(503, "Clé xKiro absente.");
      return callOpenAiCompatible(
        "https://api.xkiro.com/v1",
        apiKey,
        route.model ?? "",
        fullSystem,
        messages,
        mode,
        emit,
      );
    case "groq":
      if (!apiKey) throw new AiGatewayError(503, "Clé Groq absente.");
      return callOpenAiCompatible(
        "https://api.groq.com/openai/v1",
        apiKey,
        route.model ?? "",
        fullSystem,
        messages,
        mode,
        emit,
      );
    case "cohere":
      if (!apiKey) throw new AiGatewayError(503, "Clé Cohere absente.");
      return callCohere(
        apiKey,
        route.model ?? "command-a-03-2025",
        fullSystem,
        messages,
        mode,
        emit,
      );
    case "requesty":
      if (!apiKey) throw new AiGatewayError(503, "Clé Requesty absente.");
      return callOpenAiCompatible(
        "https://router.requesty.ai/v1",
        apiKey,
        route.model ?? "",
        fullSystem,
        messages,
        mode,
        emit,
      );
    case "orcarouter":
      if (!apiKey) throw new AiGatewayError(503, "Clé OrcaRouter absente.");
      return callOpenAiCompatible(
        "https://api.orcarouter.ai/v1",
        apiKey,
        route.model ?? "",
        fullSystem,
        messages,
        mode,
        emit,
      );
    default:
      throw new AiGatewayError(
        503,
        `Passerelle non prise en charge : ${route.provider}.`,
      );
  }
}

/**
 * Appelle le modèle personnel de l'utilisateur (`byok/<fournisseur>/<modèle>`)
 * avec la clé API chiffrée de son compte. Aucun repli vers un autre fournisseur :
 * la clé et la facturation restent celles de l'utilisateur.
 */
async function callUserProvider(
  parsed: { provider: UserProviderId; model: string },
  modelId: string,
  fullSystem: string,
  messages: AiMessage[],
  mode: ThinkingMode,
  onDelta: ((delta: string) => void) | undefined,
  userId: string | undefined,
): Promise<AiCallResult> {
  const def = USER_PROVIDERS[parsed.provider];
  const label = `${def.label} · ${parsed.model}`;
  if (!userId) {
    throw new AiGatewayError(
      503,
      `Le modèle « ${label} » utilise ta clé ${def.label}. Connecte-toi pour l'utiliser.`,
    );
  }
  let apiKey: string | null;
  try {
    apiKey = await getUserProviderKey(userId, parsed.provider);
  } catch (error) {
    if (error instanceof UserProviderError) {
      throw new AiGatewayError(error.status, error.message);
    }
    throw error;
  }
  if (!apiKey) {
    throw new AiGatewayError(
      503,
      `Aucune clé ${def.label} enregistrée pour ce compte. Ajoute-la dans Paramètres → Fournisseurs IA, ou choisis un autre modèle.`,
    );
  }
  try {
    const outcome = await callOpenAiCompatible(
      def.baseUrl,
      apiKey,
      parsed.model,
      fullSystem,
      messages,
      mode,
      onDelta,
    );
    return {
      content: outcome.content,
      provider: def.usageProvider,
      demo: false,
      model: {
        requestedModel: modelId,
        requestedLabel: label,
        mode: "exact",
        provider: def.usageProvider,
        providerLabel: `${def.label} (ta clé)`,
        sentModel: parsed.model,
        servedModel: outcome.servedModel,
        fallback: false,
      },
    };
  } catch (error) {
    if (
      error instanceof AiGatewayError &&
      (error.status === 401 || error.status === 403)
    ) {
      throw new AiGatewayError(
        502,
        `Clé ${def.label} refusée. Vérifie-la dans Paramètres → Fournisseurs IA.`,
      );
    }
    throw error;
  }
}

/**
 * Appelle le modèle choisi dans Luna via une route vérifiée qui le sert
 * réellement. Les erreurs sont propagées pour afficher un message clair :
 * - modèle précis : uniquement des routes qui envoient ce modèle exact
 *   (une autre passerelle peut prendre le relais, le repli est signalé) ;
 * - modèle Auto : la passerelle choisit son modèle, un autre mode Auto peut
 *   prendre le relais (également signalé) ;
 * - modèle `byok/<fournisseur>/<modèle>` : appel direct avec la clé chiffrée
 *   du compte, sans repli silencieux.
 * Aucun repli silencieux vers un autre modèle n'est effectué.
 */
export async function callLuna(
  system: string,
  messages: AiMessage[],
  model: string = GATEWAY_MODEL,
  thinkingMode: ThinkingMode = "standard",
  onDelta?: (delta: string) => void,
  options: { userId?: string } = {},
): Promise<AiCallResult> {
  const fullSystem =
    system +
    QUALITY_GUIDE +
    (thinkingMode === "thinking"
      ? THINKING_GUIDE
      : thinkingMode === "balanced"
        ? "\nVérifie les dépendances utiles à la demande et propose un test concret dans Roblox Studio."
        : "");
  const byok = parseByokModelId(model);
  if (byok) {
    return callUserProvider(
      byok,
      model,
      fullSystem,
      messages,
      thinkingMode,
      onDelta,
      options.userId,
    );
  }
  if (isChatGptModelId(model)) {
    throw new AiGatewayError(
      400,
      "Ce modèle utilise ton abonnement ChatGPT dans Luna Desktop. Ouvre Luna Desktop pour l'utiliser (les jetons ChatGPT restent sur ton ordinateur).",
    );
  }
  const requestedLabel =
    BUILTIN_MODELS.find((entry) => entry.id === model)?.label ?? model;
  const allRoutes = routesForModel(model);
  if (allRoutes.length === 0) {
    throw new AiGatewayError(
      503,
      `Le modèle « ${requestedLabel} » (${model}) n'a aucune route vérifiée. Choisis un modèle Auto ou un autre modèle de la palette.`,
    );
  }
  const routes = resolveRoutes(model);
  if (routes.length === 0) {
    const providers = Array.from(
      new Set(allRoutes.map((route) => PROVIDER_LABELS[route.provider])),
    ).join(", ");
    throw new AiGatewayError(
      503,
      `Aucune passerelle configurée sur le serveur ne peut servir « ${requestedLabel} » (${model}). Routes vérifiées : ${providers}. Ajoute une clé côté serveur ou choisis un modèle Auto.`,
    );
  }

  const primary = allRoutes[0];
  const primaryConfigured = Boolean(
    primary &&
    routes.some(
      (candidate) =>
        candidate.provider === primary.provider &&
        candidate.model === primary.model &&
        candidate.mode === primary.mode,
    ),
  );
  const failedProviders: string[] = [];
  let lastReason = "";
  for (const [index, route] of routes.entries()) {
    let emitted = false;
    try {
      const outcome = await runRoute(
        route,
        fullSystem,
        messages,
        thinkingMode,
        onDelta
          ? (delta) => {
              emitted = true;
              onDelta(delta);
            }
          : undefined,
      );
      const switchedGateway = Boolean(
        primary && route.provider !== primary.provider,
      );
      const fallback = index > 0 || switchedGateway;
      const reasons: string[] = [];
      if (switchedGateway && primary && !primaryConfigured) {
        reasons.push(
          `${PROVIDER_LABELS[primary.provider]} non configuré sur le serveur`,
        );
      }
      if (failedProviders.length > 0) {
        reasons.push(`échec de ${failedProviders.join(", ")}`);
      }
      const fallbackReason = reasons.join(" ; ");
      return {
        content: outcome.content,
        provider: route.provider,
        demo: false,
        model: {
          requestedModel: model,
          requestedLabel,
          mode: route.mode,
          provider: route.provider,
          providerLabel: PROVIDER_LABELS[route.provider],
          sentModel: route.model,
          servedModel: outcome.servedModel,
          fallback,
          ...(failedProviders.length > 0
            ? { failedProviders: [...failedProviders] }
            : {}),
          ...(fallback && fallbackReason ? { fallbackReason } : {}),
        },
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "erreur inconnue";
      lastReason = reason;
      const providerLabel = PROVIDER_LABELS[route.provider];
      failedProviders.push(providerLabel);
      console.warn(
        "[Luna AI] route indisponible",
        providerLabel,
        route.model,
        error,
      );
      // Un flux déjà commencé ne doit pas être rejoué chez un autre fournisseur
      // (le texte serait dupliqué côté client).
      if (emitted) {
        throw error instanceof AiGatewayError
          ? error
          : new AiGatewayError(
              502,
              "La réponse du modèle s'est interrompue en cours de génération.",
            );
      }
    }
  }

  const detail = lastReason.trim().slice(0, 180);
  throw new AiGatewayError(
    503,
    `Aucune route n'a pu servir « ${requestedLabel} » (${model}). Passerelles essayées : ${failedProviders.join(", ")}.${detail ? ` Détail : ${detail}` : ""}`,
  );
}

/* ------------------------------------------------------------------ */
/* Créations visuelles (miniatures & items UGC)                        */
/* ------------------------------------------------------------------ */

export type CreationStyle =
  "auto" | "cartoon" | "cinematic" | "anime" | "minimal";

const CREATION_STYLE_GUIDE: Record<CreationStyle, string> = {
  auto: "Direction artistique soignée, couleurs riches et lisibles, rendu 3D haut de gamme.",
  cartoon:
    "Style cartoon 3D coloré et expressif, façon gros jeu Roblox, formes rondes et lumineuses.",
  cinematic:
    "Rendu 3D cinématique réaliste, éclairage volumétrique dramatique, contraste riche.",
  anime:
    "Style anime cel-shaded, lignes nettes, couleurs saturées et éclairage dynamique.",
  minimal:
    "Style épuré et minimaliste, formes géométriques nettes, composition aérée.",
};

/** Construit le prompt final envoyé au générateur d'images. */
export function buildCreationPrompt(
  rawPrompt: string,
  kind: "thumbnail" | "ugc",
  style: CreationStyle,
): string {
  const brief = rawPrompt.replace(/\s+/g, " ").trim();
  const styleGuide = CREATION_STYLE_GUIDE[style];
  if (kind === "thumbnail") {
    return [
      "Miniature de jeu Roblox professionnelle, format 16:9, pensée pour convertir dans un catalogue de jeux.",
      `Sujet demandé : ${brief}.`,
      styleGuide,
      "Composition dynamique avec un point focal clair, profondeur et action, éclairage cinématographique, détails nets, haute lisibilité même en petite vignette.",
      "Ne pas inclure de watermark, de capture d'écran terne, de cadre, ni de logo Roblox officiel. Évite tout texte illisible.",
    ].join(" ");
  }
  return [
    "Rendu produit 3D d'un item UGC (accessoire ou mesh) pour jeu Roblox, format carré 1:1.",
    `Sujet demandé : ${brief}.`,
    styleGuide,
    "Objet unique centré et détouré, présenté sur un fond studio sombre propre avec un léger halo lumineux et une ombre de contact douce.",
    "Matières et volumes crédibles, reflets soignés, éclairage rim light violet/cyan, aucun personnage, aucun texte, aucun watermark, pas de logo Roblox officiel.",
  ].join(" ");
}

const CREATION_MODELS = [
  "google/gemini-3.1-flash-image",
  "google/gemini-2.5-flash-image",
] as const;

function imageError(error: unknown): AiGatewayError {
  if (error instanceof AiGatewayError) return error;
  if (error instanceof GatewayError) {
    console.error("[Luna AI] Gateway image", error.code, error.httpStatus);
    if (error.code === "configuration_error" || error.httpStatus === 500) {
      return new AiGatewayError(
        503,
        "La génération d'images n'est pas configurée sur ce serveur (clé IA manquante).",
      );
    }
    if (error.code === "authentication_error" || error.httpStatus === 401) {
      return new AiGatewayError(
        503,
        "La clé du service d'images est invalide. Vérifie la configuration Lovable.",
      );
    }
    if (error.code === "payment_required") {
      return new AiGatewayError(
        402,
        "Les crédits IA du site sont épuisés. Réessaie plus tard.",
      );
    }
    if (error.code === "rate_limited" || error.httpStatus === 429) {
      return new AiGatewayError(
        429,
        "Trop de générations d'images. Réessaie dans quelques instants.",
      );
    }
    if (error.code === "timeout") {
      return new AiGatewayError(
        504,
        "La génération d'image a expiré. Réessaie avec une demande plus courte.",
      );
    }
    return new AiGatewayError(
      502,
      "La génération d'image n'a pas pu aboutir. Réessaie dans un instant.",
    );
  }
  console.error("[Luna AI] image", error);
  return new AiGatewayError(
    502,
    "La génération d'image n'a pas pu aboutir. Réessaie dans un instant.",
  );
}

async function toDataUrl(item: {
  b64_json?: string;
  url?: string;
}): Promise<string | null> {
  if (item.b64_json) {
    const raw = item.b64_json.trim();
    return raw.startsWith("data:") ? raw : `data:image/png;base64,${raw}`;
  }
  if (item.url) {
    if (item.url.startsWith("data:")) return item.url;
    try {
      const response = await fetch(item.url, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) return null;
      const type =
        response.headers.get("content-type")?.split(";")[0] || "image/png";
      const buffer = Buffer.from(await response.arrayBuffer());
      return `data:${type};base64,${buffer.toString("base64")}`;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Génère une miniature ou un item UGC via le gateway d'images Lovable.
 * Renvoie l'image finale encodée en data URL, prête à afficher et télécharger.
 */
export async function generateCreationImage(
  rawPrompt: string,
  kind: "thumbnail" | "ugc",
  style: CreationStyle,
): Promise<{ image: string; fullPrompt: string }> {
  const fullPrompt = buildCreationPrompt(rawPrompt, kind, style);
  if (!process.env.LOVABLE_API_KEY) {
    throw new AiGatewayError(
      503,
      "La génération d'images n'est pas configurée sur ce serveur (LOVABLE_API_KEY manquante).",
    );
  }
  const aspect_ratio = kind === "thumbnail" ? "16:9" : "1:1";
  let lastError: unknown = null;
  for (const model of CREATION_MODELS) {
    try {
      const data = await generateImage({
        model,
        prompt: fullPrompt,
        modalities: ["text", "image"],
        image_config: { aspect_ratio },
      });
      const first = data?.data?.[0];
      const image = first ? await toDataUrl(first) : null;
      if (image) return { image, fullPrompt };
      lastError = new AiGatewayError(
        502,
        "Le modèle d'image n'a renvoyé aucune image.",
      );
    } catch (error) {
      lastError = error;
      if (
        error instanceof GatewayError &&
        [
          "configuration_error",
          "authentication_error",
          "payment_required",
          "rate_limited",
        ].includes(error.code)
      )
        break;
    }
  }
  throw imageError(lastError);
}

/* ------------------------------------------------------------------ */
/* Analyse de la réponse                                               */
/* ------------------------------------------------------------------ */

/** Objet JSON équilibré commençant exactement à `start`. */
function balancedObjectAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Extrait un objet JSON d'une réponse IA. Tolère les blocs de code
 * ```json … ```, le texte parasite autour de l'objet et plusieurs objets
 * successifs (on retient le premier objet valide).
 */
export function extractJsonObject<T>(raw: string): T | null {
  let text = raw.trim();
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) text = fenceMatch[1].trim();

  for (
    let start = text.indexOf("{");
    start !== -1;
    start = text.indexOf("{", start + 1)
  ) {
    const candidate = balancedObjectAt(text, start);
    if (!candidate) continue;
    try {
      return JSON.parse(candidate) as T;
    } catch {
      /* Objet invalide : on cherche le suivant. */
    }
  }
  return null;
}
