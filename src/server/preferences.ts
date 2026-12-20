/**
 * Préférences utilisateur — analyse partagée (serveur).
 */
import { BUILTIN_MODELS, DEFAULT_PREFERENCES, type UserPreferences } from "@/lib/types";

export function parsePreferences(raw: string): UserPreferences {
  try {
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const prefs = { ...DEFAULT_PREFERENCES, ...parsed };
    if (!BUILTIN_MODELS.some((model) => model.id === prefs.builtinModel)) {
      delete prefs.builtinModel;
    }
    return prefs;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
