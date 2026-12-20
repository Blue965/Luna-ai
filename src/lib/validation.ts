/**
 * Schémas de validation Zod — utilisés côté serveur (API) et côté client (formulaires).
 * Toutes les entrées utilisateur passent par ces schémas avant tout traitement.
 */
import { z } from "zod";

const SAFE_TEXT = /^[\s\S]*$/; // Autorise les retours à la ligne, validé par longueur.

export const generateSchema = z.object({
  description: z
    .string()
    .trim()
    .min(10, "Décris ton besoin en au moins 10 caractères.")
    .max(4000, "La description ne peut pas dépasser 4000 caractères.")
    .regex(SAFE_TEXT),
  scriptType: z.enum(["Script", "LocalScript", "ModuleScript"]),
  level: z.enum(["debutant", "intermediaire", "avance"]),
  focus: z.enum(["general", "securite", "performance", "pedagogique"]).default("general"),
});
export type GenerateInput = z.infer<typeof generateSchema>;

export const debugSchema = z.object({
  code: z
    .string()
    .min(1, "Le code source est requis.")
    .max(20000, "Le code ne peut pas dépasser 20 000 caractères.")
    .regex(SAFE_TEXT),
  errorMessage: z
    .string()
    .trim()
    .min(3, "Le message d'erreur est requis (3 caractères minimum).")
    .max(3000, "Le message d'erreur ne peut pas dépasser 3000 caractères.")
    .regex(SAFE_TEXT),
  context: z
    .string()
    .trim()
    .max(3000, "Le contexte ne peut pas dépasser 3000 caractères.")
    .optional()
    .or(z.literal("")),
});
export type DebugInput = z.infer<typeof debugSchema>;

export const gameplaySchema = z.object({
  message: z
    .string()
    .trim()
    .min(2, "Ton message est trop court.")
    .max(4000, "Le message ne peut pas dépasser 4000 caractères.")
    .regex(SAFE_TEXT),
  conversationId: z.string().uuid().optional(),
});
export type GameplayInput = z.infer<typeof gameplaySchema>;

/* ------------------------------------------------------------------ */
/* Chat Luna (Mission) — outils Roblox Studio + plan d'action          */
/* ------------------------------------------------------------------ */

export const missionSchema = z.object({
  thinkingMode: z.enum(["standard", "thinking"]).default("standard"),
  message: z
    .string()
    .trim()
    .min(2, "Ton message est trop court.")
    .max(4000, "Le message ne peut pas dépasser 4000 caractères.")
    .regex(SAFE_TEXT),
  conversationId: z.string().uuid().optional(),
});
export type MissionInput = z.infer<typeof missionSchema>;

/** Acceptation ou refus d'un plan proposé par Luna. */
export const missionPlanActionSchema = z.object({
  thinkingMode: z.enum(["standard", "thinking"]).default("standard"),
  conversationId: z.string().uuid(),
  planId: z.string().uuid(),
  action: z.enum(["accept", "refuse"]),
  feedback: z.string().trim().max(2000, "Le commentaire ne peut pas dépasser 2000 caractères.").optional().or(z.literal("")),
});
export type MissionPlanActionInput = z.infer<typeof missionPlanActionSchema>;

/** Action sur le jumelage du plugin Roblox Studio. */
export const studioConnectionActionSchema = z.object({
  action: z.enum(["regenerate", "disconnect"]),
});
export type StudioConnectionActionInput = z.infer<typeof studioConnectionActionSchema>;

export const preferencesSchema = z.object({
  defaultLevel: z.enum(["debutant", "intermediaire", "avance"]),
  defaultScriptType: z.enum(["Script", "LocalScript", "ModuleScript"]),
  defaultFocus: z.enum(["general", "securite", "performance", "pedagogique"]),
  detailLevel: z.enum(["concis", "detaille"]),
  reduceMotion: z.boolean(),
  builtinModel: z.enum(["openai/gpt-6-astra", "google/gemini-4-argon", "openai/gpt-6-sol", "google/gemini-3.8-flash"]).optional(),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

/** Extrait le premier message d'erreur lisible d'un résultat Zod. */
export function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue?.message ?? "Données invalides.";
}

/* ------------------------------------------------------------------ */
/* Comptes email (connexion personnalisée)                             */
/* ------------------------------------------------------------------ */

/** Pseudo : lettres, chiffres, tirets et underscore — 3 à 24 caractères. */
export const PSEUDO_REGEX = /^[A-Za-z0-9_-]+$/;

export const emailRegisterSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Adresse email invalide.")
    .max(200, "Adresse email trop longue."),
  pseudo: z
    .string()
    .trim()
    .min(3, "Le pseudo doit contenir au moins 3 caractères.")
    .max(24, "Le pseudo ne peut pas dépasser 24 caractères.")
    .regex(PSEUDO_REGEX, "Le pseudo accepte uniquement lettres, chiffres, tirets et _ ."),
  password: z
    .string()
    .min(8, "Le mot de passe doit contenir au moins 8 caractères.")
    .max(200, "Mot de passe trop long."),
});
export type EmailRegisterInput = z.infer<typeof emailRegisterSchema>;

export const emailLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Adresse email invalide.").max(200),
  password: z.string().min(1, "Mot de passe requis.").max(200),
});
export type EmailLoginInput = z.infer<typeof emailLoginSchema>;

export const AVATAR_COLORS = ["violet", "sky", "emerald", "amber", "rose", "cyan"] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const profileUpdateSchema = z.object({
  pseudo: z
    .string()
    .trim()
    .min(3, "Le pseudo doit contenir au moins 3 caractères.")
    .max(24, "Le pseudo ne peut pas dépasser 24 caractères.")
    .regex(PSEUDO_REGEX, "Le pseudo accepte uniquement lettres, chiffres, tirets et _ .")
    .optional(),
  bio: z
    .string()
    .trim()
    .max(160, "La bio ne peut pas dépasser 160 caractères.")
    .optional(),
  avatarColor: z.enum(AVATAR_COLORS).optional(),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

/* ------------------------------------------------------------------ */
/* OpenRouter (BYOK)                                                   */
/* ------------------------------------------------------------------ */

export const openrouterKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(30, "Cette clé est trop courte pour être une clé OpenRouter.")
    .max(200, "Cette clé est trop longue.")
    .regex(/^sk-or-/, "Une clé OpenRouter commence par « sk-or- »."),
});
export type OpenRouterKeyInput = z.infer<typeof openrouterKeySchema>;

export const openrouterModelSchema = z.object({
  model: z
    .string()
    .trim()
    .min(2, "Identifiant de modèle requis.")
    .max(160, "Identifiant de modèle trop long.")
    .regex(/^[A-Za-z0-9._\-/]+(:[A-Za-z0-9._-]+)?$/, "Identifiant de modèle invalide."),
});
export type OpenRouterModelInput = z.infer<typeof openrouterModelSchema>;
