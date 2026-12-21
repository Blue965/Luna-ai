/**
 * Fournisseur IA de Luna AI.
 *
 * Le modèle est choisi côté serveur. Aucun fournisseur ou modèle n'est
 * configuré depuis le navigateur : les clés restent privées et le site
 * conserve une qualité constante pour tous les comptes.
 */
import type { AiProviderId } from "@/lib/types";
import { GatewayError, streamChatCompletion } from "@lovable.dev/ai-gateway";
import { reasoningEffort, THINKING_GUIDE, type ThinkingMode } from "@/lib/mission-options";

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

const GATEWAY_MODEL = "requesty/gpt-6-luna";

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
async function callGateway(system: string, messages: AiMessage[], model: string = GATEWAY_MODEL, mode: ThinkingMode = "standard"): Promise<string> {
  const payload = { messages: [{ role: "system" as const, content: system }, ...messages], reasoning_effort: reasoningEffort(mode) };
  try {
    const stream = await (() => {
      switch (model) {
        case "google/gemini-4-argon": return streamChatCompletion({ ...payload, model: "google/gemini-4-argon" });
        case "google/gemini-3.8-flash": return streamChatCompletion({ ...payload, model: "google/gemini-3.8-flash" });
        case "openai/gpt-6-sol": return streamChatCompletion({ ...payload, model: "openai/gpt-6-sol" });
        case "openai/gpt-6-astra": return streamChatCompletion({ ...payload, model: "openai/gpt-6-astra" });
        default: throw new AiGatewayError(400, "Modèle Luna inconnu. Choisis un modèle intégré disponible.");
      }

    })();
    let content = "";
    for await (const event of stream) {
      if ("choices" in event) content += event.choices[0]?.delta.content ?? "";
    }
    if (!content.trim()) throw new AiGatewayError(502, "Réponse du modèle vide.");
    return content;
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    console.error("[Luna AI] Gateway", error.code, error.ids, error.outcome);
    const status = error.httpStatus ?? 502;
    const message = status === 429 ? "Trop de demandes. Réessaie dans quelques instants."
      : status === 402 ? "Les crédits IA du site sont épuisés. Réessaie plus tard."
      : status === 403 ? "Ce modèle est indisponible pour ce site."
      : "La génération n'a pas pu aboutir. Ta demande est conservée ; vérifie avant de la relancer.";
    throw new AiGatewayError(status, message);
  }
}

interface OpenAiCompatibleResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  system: string,
  messages: AiMessage[],
  mode: ThinkingMode,
): Promise<string> {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, ...messages],
      temperature: 0.25,
      max_tokens: mode === "thinking" ? 32768 : 16384,
      ...(mode === "thinking" ? { reasoning_effort: "high" } : {}),
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const data = (await response.json().catch(() => null)) as OpenAiCompatibleResponse | null;
  if (!response.ok || data?.error) {
    throw new AiGatewayError(response.status, data?.error?.message ?? `Le fournisseur IA a répondu ${response.status}.`);
  }
  const content = data?.choices?.[0]?.message?.content;
  if (!content?.trim()) throw new AiGatewayError(502, "Réponse du modèle vide.");
  return content;
}

async function callCohere(
  apiKey: string,
  model: string,
  system: string,
  messages: AiMessage[],
  mode: ThinkingMode,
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
        ...messages.map((message) => ({ role: message.role, content: message.content })),
      ],
      temperature: 0.25,
      max_tokens: 8192,
      ...(mode === "thinking" ? { thinking: { type: "enabled" } } : {}),
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const data = (await response.json().catch(() => null)) as {
    message?: { content?: Array<{ type?: string; text?: string }> };
    error?: { message?: string };
  } | null;
  if (!response.ok || data?.error) {
    throw new AiGatewayError(response.status, data?.error?.message ?? `Cohere a répondu ${response.status}.`);
  }
  const content = data?.message?.content?.map((part) => part.text ?? "").join("") ?? "";
  if (!content.trim()) throw new AiGatewayError(502, "Réponse Cohere vide.");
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
  thinkingMode: ThinkingMode = "standard"
): Promise<AiCallResult> {
  const fullSystem = system + QUALITY_GUIDE + (thinkingMode === "thinking" ? THINKING_GUIDE : "");
  const attempts: Array<{ provider: AiProviderId; run: () => Promise<string> }> = [];
  const xkiroKey = process.env.XKIRO_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const cohereKey = process.env.COHERE_API_KEY;
  const requestyKey = process.env.REQUESTY_API_KEY ?? process.env.ORCAROUTER_API_KEY;

  if (model.startsWith("xkiro/") && xkiroKey) {
    attempts.push({
      provider: "xkiro",
      run: () => callOpenAiCompatible("https://api.xkiro.com/v1", xkiroKey, model.slice(6), fullSystem, messages, thinkingMode),
    });
  }
  if (model.startsWith("groq/") && groqKey) {
    attempts.push({
      provider: "groq",
      run: () => callOpenAiCompatible("https://api.groq.com/openai/v1", groqKey, model.slice(5), fullSystem, messages, thinkingMode),
    });
  }
  if (model.startsWith("cohere/") && cohereKey) {
    attempts.push({
      provider: "cohere",
      run: () => callCohere(cohereKey, model.slice(7), fullSystem, messages, thinkingMode),
    });
  }
  if (model.startsWith("requesty/") && requestyKey) {
    attempts.push({
      provider: "requesty",
      run: () => callOpenAiCompatible("https://router.requesty.ai/v1", requestyKey, model.slice(9), fullSystem, messages, thinkingMode),
    });
  }

  if (model.startsWith("requesty/") && requestyKey) {
    attempts.push({
      provider: "requesty",
      run: () => callOpenAiCompatible("https://router.requesty.ai/v1", requestyKey, "google/gemma-4-31b-it", fullSystem, messages, thinkingMode),
    });
  }

  if (!model.startsWith("xkiro/") && xkiroKey) attempts.push({ provider: "xkiro", run: () => callOpenAiCompatible("https://api.xkiro.com/v1", xkiroKey, "qwen/qwen3.8-max:free", fullSystem, messages, thinkingMode) });
  if (!model.startsWith("groq/") && groqKey) attempts.push({ provider: "groq", run: () => callOpenAiCompatible("https://api.groq.com/openai/v1", groqKey, "llama-3.3-70b-versatile", fullSystem, messages, thinkingMode) });
  if (!model.startsWith("requesty/") && requestyKey) attempts.push({ provider: "requesty", run: () => callOpenAiCompatible("https://router.requesty.ai/v1", requestyKey, "google/gemma-4-31b-it", fullSystem, messages, thinkingMode) });
  if (!model.startsWith("cohere/") && cohereKey) attempts.push({ provider: "cohere", run: () => callCohere(cohereKey, "command-a-03-2025", fullSystem, messages, thinkingMode) });
  if (process.env.LOVABLE_API_KEY) attempts.push({ provider: "lovable", run: () => callGateway(fullSystem, messages, "openai/gpt-6-astra", thinkingMode) });

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const content = await attempt.run();
      return { content, provider: attempt.provider, demo: false };
    } catch (error) {
      errors.push(`${attempt.provider}: ${error instanceof Error ? error.message : "erreur inconnue"}`);
      console.warn("[Luna AI] fournisseur indisponible", attempt.provider, error);
    }
  }

  throw new AiGatewayError(502, `Aucun fournisseur IA serveur n'est disponible. ${errors.join(" · ")}`);
}

/* ------------------------------------------------------------------ */
/* Analyse de la réponse                                               */
/* ------------------------------------------------------------------ */

/**
 * Extrait un objet JSON d'une réponse IA. Tolère les blocs de code
 * ```json … ``` et le texte parasite autour de l'objet.
 */
export function extractJsonObject<T>(raw: string): T | null {
  let text = raw.trim();
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) text = fenceMatch[1].trim();

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
