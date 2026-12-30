/**
 * Modèles ChatGPT inclus dans l'abonnement de l'utilisateur
 * (`chatgpt/<slug>`), chargés localement par Luna Desktop.
 *
 * Ce module est partagé client/serveur : aucun jeton ni secret n'y transite,
 * uniquement les identifiants et libellés des modèles.
 */
import { PROVIDER_MODEL_ID_PATTERN } from "./ai-providers";

export const CHATGPT_MODEL_PREFIX = "chatgpt/";

/** Identifiant de modèle Luna pour un modèle de l'abonnement ChatGPT. */
export type ChatGptModelId = `chatgpt/${string}`;

export interface ChatGptModelInfo {
  slug: string;
  label: string;
}

export const CHATGPT_MODEL_STORAGE_KEY = "luna.chatgpt.models.v1";

export function chatgptModelId(slug: string): ChatGptModelId {
  return `chatgpt/${slug}`;
}

export function parseChatGptModelId(
  value: string,
): { slug: string } | null {
  if (!value.startsWith(CHATGPT_MODEL_PREFIX)) return null;
  const slug = value.slice(CHATGPT_MODEL_PREFIX.length);
  if (!PROVIDER_MODEL_ID_PATTERN.test(slug)) return null;
  return { slug };
}

export function isChatGptModelId(value: string): value is ChatGptModelId {
  return parseChatGptModelId(value) !== null;
}

function normalizeCatalog(input: unknown): ChatGptModelInfo[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const models: ChatGptModelInfo[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const record = item as { slug?: unknown; label?: unknown };
    if (typeof record.slug !== "string") continue;
    if (!PROVIDER_MODEL_ID_PATTERN.test(record.slug)) continue;
    if (seen.has(record.slug)) continue;
    seen.add(record.slug);
    const label =
      typeof record.label === "string" && record.label.trim()
        ? record.label.trim()
        : record.slug;
    models.push({ slug: record.slug, label });
  }
  return models;
}

export function getCachedChatGptModels(): ChatGptModelInfo[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CHATGPT_MODEL_STORAGE_KEY);
    if (!raw) return [];
    return normalizeCatalog(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Mémorise le catalogue de l'abonnement (non secret) pour l'affichage. */
export function setCachedChatGptModels(models: unknown): ChatGptModelInfo[] {
  const normalized = normalizeCatalog(models);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        CHATGPT_MODEL_STORAGE_KEY,
        JSON.stringify(normalized),
      );
    } catch {
      /* Stockage indisponible : le cache mémoire reste utilisé par l'appelant. */
    }
  }
  return normalized;
}

/** Libellé lisible d'un modèle ChatGPT, ex. « ChatGPT · GPT-6 Astra ». */
export function chatgptModelLabel(
  modelId: string,
  models?: readonly ChatGptModelInfo[],
): string {
  const parsed = parseChatGptModelId(modelId);
  if (!parsed) return modelId;
  const catalog = models ?? getCachedChatGptModels();
  const match = catalog.find((model) => model.slug === parsed.slug);
  return `ChatGPT · ${match?.label ?? parsed.slug}`;
}

/** Slugs des modèles de l'abonnement (pour la palette). */
export function chatgptModelOptions(
  models: readonly ChatGptModelInfo[],
): Array<{ id: ChatGptModelId; slug: string; label: string }> {
  return models.map((model) => ({
    id: chatgptModelId(model.slug),
    slug: model.slug,
    label: model.label,
  }));
}
