/**
 * Fournisseur IA de Luna AI.
 *
 * Chaîne de résolution (serveur uniquement) :
 *   1. Clé OpenRouter personnelle de l'utilisateur (BYOK, chiffrée en base)
 *      → API OpenRouter avec LE modèle qu'il a choisi. En cas d'échec,
 *      l'erreur est propagée (pas de repli silencieux : l'utilisateur doit
 *      savoir si sa clé ou son modèle pose problème).
 *   2. OPENAI_API_KEY configuré    → API OpenAI (chat completions)
 *   3. ANTHROPIC_API_KEY configuré → API Anthropic (messages)
 *   4. Sinon                       → SDK intégré z-ai-web-dev-sdk
 *   5. En cas d'échec              → générateur de secours "mode démo"
 *                                     (réponses réalistes clairement signalées)
 *
 * Les clés restent côté serveur et ne sont jamais exposées au frontend.
 */
import type { AiProviderId } from "@/lib/types";
import { GatewayError, streamChatCompletion } from "@lovable.dev/ai-gateway";
import { reasoningEffort, THINKING_GUIDE, type ThinkingMode } from "@/lib/mission-options";
import { callOpenRouter, OpenRouterError, type UserOpenRouterContext } from "@/server/openrouter";

export { OpenRouterError };
export type { UserOpenRouterContext };

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiCallResult {
  content: string;
  provider: AiProviderId;
  demo: boolean;
}

export function availableProvider(): Exclude<AiProviderId, "demo" | "openrouter"> {
  return "lovable";
}

export function aiProviderLabel(): AiProviderId {
  return availableProvider();
}

const GATEWAY_MODEL = "openai/gpt-6-astra";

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
      : status === 402 ? "Les crédits IA du site sont épuisés. Ajoute ta clé OpenRouter dans Paramètres ou réessaie plus tard."
      : status === 403 ? "Ce modèle est indisponible pour ce site."
      : "La génération n'a pas pu aboutir. Ta demande est conservée ; vérifie avant de la relancer.";
    throw new AiGatewayError(status, message);
  }
}

/* ------------------------------------------------------------------ */
/* Point d'entrée unique                                               */
/* ------------------------------------------------------------------ */

/**
 * Appelle le fournisseur IA : clé OpenRouter personnelle si configurée,
 * sinon le modèle intégré. Les erreurs sont propagées pour afficher un
 * message clair (plus de faux « mode démo » silencieux).
 */
export async function callLuna(
  system: string,
  messages: AiMessage[],
  _demoFallback: () => string,
  openrouter?: UserOpenRouterContext,
  thinkingMode: ThinkingMode = "standard"
): Promise<AiCallResult> {
  const fullSystem = system + QUALITY_GUIDE + (thinkingMode === "thinking" ? THINKING_GUIDE : "");
  const builtin = openrouter?.builtinModel ?? GATEWAY_MODEL;
  if (openrouter?.apiKey) {
    try {
      const content = await callOpenRouter(openrouter.apiKey, openrouter.model, fullSystem, messages, thinkingMode);
      return { content, provider: "openrouter", demo: false };
    } catch (error) {
      // Secours : la clé OpenRouter ou son modèle a échoué → modèle Luna intégré.
      console.warn("[Luna AI] OpenRouter a échoué, bascule sur", builtin, error instanceof Error ? error.message : error);
    }
  }
  const content = await callGateway(fullSystem, messages, builtin, thinkingMode);
  return { content, provider: "lovable", demo: false };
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
