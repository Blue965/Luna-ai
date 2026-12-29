/**
 * Préférences utilisateur — analyse partagée (serveur).
 * Les champs inconnus (handoff OAuth desktop, futurs champs) ne sont jamais
 * exposés au client mais sont préservés lors des écritures via mergePreferences.
 */
import { DEFAULT_PREFERENCES, normalizeBuiltinModelId, type UserPreferences } from "@/lib/types";
import { normalizeDailyCredits } from "@/lib/credits";
import { normalizeLearning } from "@/server/luna-learning";

/** Copie brute du JSONB preferences (tous les champs, y compris réservés). */
export function readRawPreferences(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { ...(raw as Record<string, unknown>) };
  }
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      /* JSON invalide : on repart d'un objet vide. */
    }
  }
  return {};
}

/** Fusionne un patch validé dans le JSONB brut sans perdre les champs réservés. */
export function mergePreferences(
  raw: unknown,
  patch: Partial<UserPreferences>,
): Record<string, unknown> {
  return { ...readRawPreferences(raw), ...patch, lunaLearning: patch.lunaLearning ?? normalizeLearning(readRawPreferences(raw).lunaLearning) };
}

export function parsePreferences(raw: string | unknown): UserPreferences {
  const parsed = readRawPreferences(raw) as Partial<UserPreferences>;
  const prefs: UserPreferences = {
    ...DEFAULT_PREFERENCES,
    defaultLevel: parsed.defaultLevel ?? DEFAULT_PREFERENCES.defaultLevel,
    defaultScriptType: parsed.defaultScriptType ?? DEFAULT_PREFERENCES.defaultScriptType,
    defaultFocus: parsed.defaultFocus ?? DEFAULT_PREFERENCES.defaultFocus,
    detailLevel: parsed.detailLevel ?? DEFAULT_PREFERENCES.detailLevel,
    reduceMotion: typeof parsed.reduceMotion === "boolean" ? parsed.reduceMotion : DEFAULT_PREFERENCES.reduceMotion,
    lunaLearning: normalizeLearning(parsed.lunaLearning),
    credits: normalizeDailyCredits(parsed.credits),
  };
  const builtinModel = normalizeBuiltinModelId(parsed.builtinModel);
  if (builtinModel) prefs.builtinModel = builtinModel;
  return prefs;
}
