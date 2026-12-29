/**
 * Fournisseur IA de Luna AI.
 *
 * Le modèle est choisi côté serveur. Aucun fournisseur ou modèle n'est
 * configuré depuis le navigateur : les clés restent privées et le site
 * conserve une qualité constante pour tous les comptes.
 */
import type { AiProviderId } from "@/lib/types";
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

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiCallResult {
  content: string;
  provider: AiProviderId;
  demo: boolean;
}

export function availableProvider(): Exclude<AiProviderId, "demo"> {
  return "lovable";
}

export function aiProviderLabel(): AiProviderId {
  return availableProvider();
}

const GATEWAY_MODEL = "openai/gpt-6-astra";

/** Modèles servis directement par la passerelle IA intégrée. */
const GATEWAY_MODELS = new Set([
  "openai/gpt-6-astra",
  "google/gemini-4-argon",
  "openai/gpt-6-sol",
  "google/gemini-3.8-flash",
]);

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/**
 * Chaîne de repli gratuite servie par OpenRouter (`OPENROUTER_API_KEY` côté
 * serveur uniquement). L'utilisateur n'a jamais de clé à fournir : si le
 * modèle demandé ou son fournisseur principal échoue, le serveur bascule
 * automatiquement sur ces modèles gratuits avant la passerelle payante.
 */
const OPENROUTER_FREE_MODELS = [
  "z-ai/glm-5.3:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "liquid/lfm-3-1.7b:free",
  "prime-intellect/intellect-4:free",
  "scaledown/toolcall:free",
  "scaledown/toolcall-fast:free",
  "~recursive/flint-latest:free",
  "recursive/flint-v1.1:free",
  "~z-ai/glm-latest:free",
  "openrouter/free",
] as const;

const FREE_SUFFIX = ":free";

/** Retire le suffixe de palette `:free` quand le fournisseur ne l'accepte pas. */
function withoutFreeSuffix(model: string): string {
  return model.endsWith(FREE_SUFFIX)
    ? model.slice(0, -FREE_SUFFIX.length)
    : model;
}

/**
 * xKiro expose ses modèles gratuits Qwen/Meta/Stealth/Reflection/Recursive/
 * Subquadratic avec `:free`, mais les modèles gratuits Cohere et SenseNova
 * sans ce suffixe.
 */
const XKIRO_SUFFIXED_OWNERS = new Set([
  "qwen",
  "meta",
  "stealth",
  "reflection",
  "recursive",
  "subquadratic",
]);

function xkiroModelId(model: string): string {
  if (!model.endsWith(FREE_SUFFIX)) return model;
  const owner = model.slice(0, model.indexOf("/"));
  return XKIRO_SUFFIXED_OWNERS.has(owner) ? model : withoutFreeSuffix(model);
}

/** OpenRouter garde `:free` sur ses modèles, sauf son alias `openrouter/free`. */
function openRouterModelId(model: string): string {
  return model.startsWith("openrouter/") ? withoutFreeSuffix(model) : model;
}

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
): Promise<string> {
  const payload = {
    messages: [{ role: "system" as const, content: system }, ...messages],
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
    for await (const event of stream) {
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
    return content;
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

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string | null,
  model: string,
  system: string,
  messages: AiMessage[],
  mode: ThinkingMode,
  onDelta?: (delta: string) => void,
  options: CompatOptions = {},
): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const requestedMax = { standard: 16384, balanced: 24576, thinking: 32768 }[mode];
  const supportsEffort = baseUrl === "https://api.groq.com/openai/v1" &&
    (model === "openai/gpt-oss-120b" || model === "openai/gpt-oss-20b");
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: system }, ...messages],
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
    return content;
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
  onDelta?.(content);
  return content;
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
): Promise<string> {
  const lastUser =
    [...messages].reverse().find((message) => message.role === "user")
      ?.content ?? "";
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
  return body;
}

async function callCohere(
  apiKey: string,
  model: string,
  system: string,
  messages: AiMessage[],
  mode: ThinkingMode,
  onDelta?: (delta: string) => void,
): Promise<string> {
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
          content: message.content,
        })),
      ],
      temperature: 0.25,
      max_tokens: mode === "standard" ? 4096 : 8192,
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const data = (await response.json().catch(() => null)) as {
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
  return content;
}

/* ------------------------------------------------------------------ */
/* Point d'entrée unique                                               */
/* ------------------------------------------------------------------ */

/**
 * Appelle le modèle Luna intégré côté serveur. Les erreurs sont propagées
 * pour afficher un message clair (plus de faux « mode démo » silencieux).
 */
export async function callLuna(
  system: string,
  messages: AiMessage[],
  model: string = GATEWAY_MODEL,
  thinkingMode: ThinkingMode = "standard",
  onDelta?: (delta: string) => void,
): Promise<AiCallResult> {
  const fullSystem =
    system +
    QUALITY_GUIDE +
    (thinkingMode === "thinking" ? THINKING_GUIDE :
      thinkingMode === "balanced" ? "\nVérifie les dépendances utiles à la demande et propose un test concret dans Roblox Studio." : "");
  const attempts: Array<{
    provider: AiProviderId;
    run: (emit?: (delta: string) => void) => Promise<string>;
  }> = [];
  const xkiroKey = process.env.XKIRO_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const cohereKey = process.env.COHERE_API_KEY;
  const requestyKey = process.env.REQUESTY_API_KEY;
  const orcarouterKey = process.env.ORCAROUTER_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;

  const runFlm = (emit?: (delta: string) => void) =>
    callOpenAiCompatible(
      "https://flm.stonech.at/v1",
      "flm_anonymous",
      "auto",
      fullSystem,
      messages,
      thinkingMode,
      emit,
      { maxTokensCap: 8192 },
    );
  const runGrexlabs = (emit?: (delta: string) => void) =>
    callOpenAiCompatible(
      "https://www.grexlabs.in/api/v1",
      null,
      "auto:free",
      fullSystem,
      messages,
      thinkingMode,
      emit,
      { maxTokensCap: 8192 },
    );
  const runPollinations = (emit?: (delta: string) => void) =>
    callPollinations(fullSystem, messages, emit);

  const pushOpenRouter = (modelId: string) => {
    if (!openRouterKey) return;
    attempts.push({
      provider: "openrouter",
      run: (emit) =>
        callOpenAiCompatible(
          OPENROUTER_BASE_URL,
          openRouterKey,
          modelId,
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  };

  if (GATEWAY_MODELS.has(model) && process.env.LOVABLE_API_KEY) {
    attempts.push({
      provider: "lovable",
      run: (emit) =>
        callGateway(fullSystem, messages, model, thinkingMode, emit),
    });
  }
  if (model.startsWith("xkiro/") && xkiroKey) {
    attempts.push({
      provider: "xkiro",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.xkiro.com/v1",
          xkiroKey,
          xkiroModelId(model.slice(6)),
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }
  if (model.startsWith("groq/") && groqKey) {
    attempts.push({
      provider: "groq",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.groq.com/openai/v1",
          groqKey,
          model.slice(5),
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }
  if (model.startsWith("cohere/") && cohereKey) {
    attempts.push({
      provider: "cohere",
      run: (emit) =>
        callCohere(
          cohereKey,
          model.slice(7),
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }
  if (model.startsWith("requesty/") && requestyKey) {
    attempts.push({
      provider: "requesty",
      run: (emit) =>
        callOpenAiCompatible(
          "https://router.requesty.ai/v1",
          requestyKey,
          withoutFreeSuffix(model.slice(9)),
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }
  if (model.startsWith("orcarouter/") && orcarouterKey) {
    attempts.push({
      provider: "orcarouter",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.orcarouter.ai/v1",
          orcarouterKey,
          withoutFreeSuffix(model.slice(11)),
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }

  // Modèle OpenRouter choisi explicitement (y compris les modèles `:free`).
  if (model.startsWith("openrouter/")) {
    pushOpenRouter(openRouterModelId(model.slice("openrouter/".length)));
  }

  // Passerelles gratuites sans clé choisies explicitement dans la palette.
  if (model.startsWith("flm/")) {
    attempts.push({ provider: "flm", run: runFlm });
  }
  if (model.startsWith("grexlabs/")) {
    attempts.push({ provider: "grexlabs", run: runGrexlabs });
  }
  if (model.startsWith("pollinations/")) {
    attempts.push({ provider: "pollinations", run: runPollinations });
  }

  // Repli gratuit OpenRouter (sans clé utilisateur).
  if (openRouterKey) {
    const alreadyTried = model.startsWith("openrouter/")
      ? model.slice("openrouter/".length)
      : null;
    for (const freeModel of OPENROUTER_FREE_MODELS) {
      if (freeModel === alreadyTried) continue;
      pushOpenRouter(freeModel);
    }
  }

  if (model.startsWith("requesty/") && requestyKey) {
    attempts.push({
      provider: "requesty",
      run: (emit) =>
        callOpenAiCompatible(
          "https://router.requesty.ai/v1",
          requestyKey,
          "google/gemma-4-31b-it",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }
  if (model.startsWith("orcarouter/") && orcarouterKey) {
    attempts.push({
      provider: "orcarouter",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.orcarouter.ai/v1",
          orcarouterKey,
          "z-ai/glm-5.3-flash-free",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  }

  if (!model.startsWith("xkiro/") && xkiroKey)
    attempts.push({
      provider: "xkiro",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.xkiro.com/v1",
          xkiroKey,
          "qwen/qwen3.8-max:free",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  if (!model.startsWith("groq/") && groqKey)
    attempts.push({
      provider: "groq",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.groq.com/openai/v1",
          groqKey,
          "openai/gpt-oss-120b",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  if (!model.startsWith("orcarouter/") && orcarouterKey)
    attempts.push({
      provider: "orcarouter",
      run: (emit) =>
        callOpenAiCompatible(
          "https://api.orcarouter.ai/v1",
          orcarouterKey,
          "z-ai/glm-5.3-flash-free",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  if (!model.startsWith("requesty/") && requestyKey)
    attempts.push({
      provider: "requesty",
      run: (emit) =>
        callOpenAiCompatible(
          "https://router.requesty.ai/v1",
          requestyKey,
          "google/gemma-4-31b-it",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  if (!model.startsWith("cohere/") && cohereKey)
    attempts.push({
      provider: "cohere",
      run: (emit) =>
        callCohere(
          cohereKey,
          "command-a-03-2025",
          fullSystem,
          messages,
          thinkingMode,
          emit,
        ),
    });
  if (process.env.LOVABLE_API_KEY)
    attempts.push({
      provider: "lovable",
      run: (emit) =>
        callGateway(
          fullSystem,
          messages,
          "openai/gpt-6-astra",
          thinkingMode,
          emit,
        ),
    });

  // Repli sans clé, toujours disponible : même sans aucun secret configuré,
  // un modèle choisi dans la palette répond (le client n'a jamais de clé).
  if (!model.startsWith("flm/")) {
    attempts.push({ provider: "flm", run: runFlm });
  }
  if (!model.startsWith("grexlabs/")) {
    attempts.push({ provider: "grexlabs", run: runGrexlabs });
  }
  if (!model.startsWith("pollinations/")) {
    attempts.push({ provider: "pollinations", run: runPollinations });
  }

  const errors: string[] = [];
  for (const attempt of attempts) {
    let emitted = false;
    try {
      const content = await attempt.run(
        onDelta
          ? (delta) => {
              emitted = true;
              onDelta(delta);
            }
          : undefined,
      );
      return { content, provider: attempt.provider, demo: false };
    } catch (error) {
      errors.push(
        `${attempt.provider}: ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      console.warn(
        "[Luna AI] fournisseur indisponible",
        attempt.provider,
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

  console.error(
    "[Luna AI] tous les fournisseurs sont indisponibles",
    errors.join(" · "),
  );
  throw new AiGatewayError(
    502,
    "Les modèles IA sont momentanément indisponibles. Réessaie dans quelques instants.",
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
