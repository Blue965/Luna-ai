/**
 * Préférences utilisateur — analyse partagée (serveur).
 */
import { BUILTIN_MODELS, DEFAULT_PREFERENCES, type UserPreferences } from "@/lib/types";
import { normalizeLearning } from "@/server/luna-learning";

export function parsePreferences(raw: string): UserPreferences {
  try {
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const prefs: UserPreferences = {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      lunaLearning: normalizeLearning(parsed.lunaLearning),
    };
    if (!BUILTIN_MODELS.some((model) => model.id === prefs.builtinModel)) {
      delete prefs.builtinModel;
    }
    return prefs;
  } catch {
    return { ...DEFAULT_PREFERENCES, lunaLearning: normalizeLearning(null) };
  }
}
