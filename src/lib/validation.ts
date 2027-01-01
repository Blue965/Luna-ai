/**
 * Schémas de validation Zod — utilisés côté serveur (API) et côté client (formulaires).
 * Toutes les entrées utilisateur passent par ces schémas avant tout traitement.
 */
import { THINKING_MODES } from "./mission-options";
import { z } from "zod";
import { studioPathSchema } from "./studio-tool-validation";
import {
  MAX_ATTACHMENT_IMAGE_CHARS,
  MAX_ATTACHMENT_TEXT_CHARS,
  MAX_ATTACHMENT_TOTAL_CHARS,
  MAX_MISSION_ATTACHMENTS,
  sanitizeAttachmentName,
} from "./mission-attachments";
import {
  LUNA_LESSON_MAX_LENGTH,
  LUNA_MAX_LESSONS,
  normalizeUserModelId,
} from "./types";
import {
  PROVIDER_MODEL_ID_PATTERN,
  USER_PROVIDER_IDS,
} from "./ai-providers";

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
  focus: z
    .enum(["general", "securite", "performance", "pedagogique"])
    .default("general"),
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
/* Créations visuelles (miniatures & items UGC)                        */
/* ------------------------------------------------------------------ */

export const creationSchema = z.object({
  kind: z.enum(["thumbnail", "ugc"]),
  prompt: z
    .string()
    .trim()
    .min(4, "Décris ta création en quelques mots.")
    .max(1200, "La description ne peut pas dépasser 1200 caractères.")
    .regex(SAFE_TEXT),
  style: z
    .enum(["auto", "cartoon", "cinematic", "anime", "minimal"])
    .default("auto"),
});
export type CreationInput = z.infer<typeof creationSchema>;

/* ------------------------------------------------------------------ */
/* Chat Luna (Mission) — outils Roblox Studio + plan d'action          */
/* ------------------------------------------------------------------ */

export const missionAnswersSchema = z.object({
  questionnaireId: z.string().trim().min(1).max(80),
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1).max(16),
        selected: z.array(z.number().int().min(0).max(4)).max(5),
        other: z.string().trim().max(160).optional(),
      }),
    )
    .min(1)
    .max(4),
});

export const missionAttachmentSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nom de fichier manquant.")
      .max(160)
      .transform((name) => sanitizeAttachmentName(name)),
    mimeType: z.string().trim().min(1).max(120),
    size: z.number().int().min(0).max(3_000_000),
    kind: z.enum(["text", "image"]),
    content: z.string().min(1).max(MAX_ATTACHMENT_IMAGE_CHARS + 10_000),
  })
  .strict()
  .superRefine((attachment, ctx) => {
    if (attachment.kind === "image") {
      if (
        !/^image\/(png|jpe?g|webp|gif)$/i.test(attachment.mimeType) ||
        !/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/i.test(
          attachment.content,
        )
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Image jointe invalide (PNG, JPEG, WEBP ou GIF attendu).",
        });
      } else if (attachment.content.length > MAX_ATTACHMENT_IMAGE_CHARS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Chaque image jointe est limitée à 2 Mo.",
        });
      }
    } else if (attachment.content.length > MAX_ATTACHMENT_TEXT_CHARS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Chaque fichier texte joint est limité à 60 000 caractères.",
      });
    }
  });

export const missionAttachmentsSchema = z
  .array(missionAttachmentSchema)
  .max(MAX_MISSION_ATTACHMENTS, "4 pièces jointes maximum par message.")
  .refine(
    (attachments) =>
      attachments.reduce((sum, item) => sum + item.content.length, 0) <=
      MAX_ATTACHMENT_TOTAL_CHARS,
    "L'ensemble des pièces jointes dépasse la limite de taille.",
  );

export const missionSchema = z.object({
  thinkingMode: z.enum(THINKING_MODES).default("standard"),
  /** Mode Questions : Luna prépare un questionnaire à cocher avant d'agir. */
  questionMode: z.boolean().default(false),
  /** Réponses cochées à un questionnaire posé par Luna. */
  answers: missionAnswersSchema.optional(),
  /** Fichiers texte et images joints par l'utilisateur. */
  attachments: missionAttachmentsSchema.optional(),
  message: z
    .string()
    .trim()
    .max(4000, "Le message ne peut pas dépasser 4000 caractères.")
    .regex(SAFE_TEXT)
    .refine(
      (value) => value.length >= 2,
      "Ton message est trop court (2 caractères minimum).",
    ),
  conversationId: z.string().uuid().optional(),
});
export type MissionInput = z.infer<typeof missionSchema>;

/** Acceptation ou refus d'un plan proposé par Luna. */
export const missionPlanActionSchema = z.object({
  thinkingMode: z.enum(THINKING_MODES).default("standard"),
  conversationId: z.string().uuid(),
  planId: z.string().uuid(),
  action: z.enum(["accept", "refuse"]),
  feedback: z
    .string()
    .trim()
    .max(2000, "Le commentaire ne peut pas dépasser 2000 caractères.")
    .optional()
    .or(z.literal("")),
});
export type MissionPlanActionInput = z.infer<typeof missionPlanActionSchema>;

/**
 * Chat Luna local (Luna Desktop + abonnement ChatGPT) : le serveur prépare le
 * tour et exécute les outils, mais l'inférence est faite par le client desktop
 * avec les jetons ChatGPT stockés localement.
 */
export const missionLocalStartSchema = z.discriminatedUnion("kind", [
  missionSchema.extend({ kind: z.literal("message") }),
  missionPlanActionSchema.extend({ kind: z.literal("plan") }),
]);
export type MissionLocalStartInput = z.infer<typeof missionLocalStartSchema>;

export const missionLocalStepSchema = z.object({
  conversationId: z.string().uuid(),
  turnId: z.string().uuid(),
  content: z.string().max(400_000),
  servedModel: z.string().max(160).optional(),
});
export type MissionLocalStepInput = z.infer<typeof missionLocalStepSchema>;

/** Abandon côté client d'un tour local (inférence impossible, réseau coupé). */
export const missionLocalCancelSchema = z.object({
  conversationId: z.string().uuid(),
  turnId: z.string().uuid(),
});
export type MissionLocalCancelInput = z.infer<typeof missionLocalCancelSchema>;

export const studioConnectionActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["regenerate", "disconnect", "hierarchy"]) }),
  z.object({ action: z.literal("script"), chemin: studioPathSchema }),
]);
export type StudioConnectionActionInput = z.infer<
  typeof studioConnectionActionSchema
>;

export const preferencesSchema = z.object({
  defaultLevel: z.enum(["debutant", "intermediaire", "avance"]),
  defaultScriptType: z.enum(["Script", "LocalScript", "ModuleScript"]),
  defaultFocus: z.enum(["general", "securite", "performance", "pedagogique"]),
  detailLevel: z.enum(["concis", "detaille"]),
  reduceMotion: z.boolean(),
  // Les anciens identifiants sont acceptés puis migrés vers un modèle vérifié ;
  // les identifiants `byok/<fournisseur>/<modèle>` sont validés côté serveur.
  builtinModel: z
    .string()
    .max(140)
    .transform((id) => normalizeUserModelId(id))
    .refine((id): id is NonNullable<typeof id> => id !== undefined, {
      message: "Modèle inconnu.",
    })
    .optional(),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

/* ------------------------------------------------------------------ */
/* Fournisseurs IA personnels (BYOK)                                   */
/* ------------------------------------------------------------------ */

/** Clé API : caractères imprimables sans espace, longueur raisonnable. */
const API_KEY_PATTERN = /^[\x21-\x7E]{8,300}$/;

export const providerSaveSchema = z.object({
  provider: z.enum(USER_PROVIDER_IDS),
  model: z
    .string()
    .trim()
    .regex(
      PROVIDER_MODEL_ID_PATTERN,
      "Identifiant de modèle invalide (lettres, chiffres, . _ : / - uniquement).",
    ),
  /** Vide ou absent en modification : la clé déjà enregistrée est conservée. */
  apiKey: z
    .string()
    .trim()
    .max(300, "Clé API trop longue.")
    .optional()
    .or(z.literal(""))
    .refine((value) => !value || API_KEY_PATTERN.test(value), {
      message: "Clé API invalide (8 caractères minimum, sans espace).",
    }),
});
export type ProviderSaveInput = z.infer<typeof providerSaveSchema>;

export const providerDeleteSchema = z.object({
  provider: z.enum(USER_PROVIDER_IDS),
});

/** Apprentissage personnalisé : ajouter une consigne, la retirer ou noter une réponse. */
export const learningActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("teach"),
    text: z
      .string()
      .trim()
      .min(3, "Écris une consigne d'au moins 3 caractères.")
      .max(
        LUNA_LESSON_MAX_LENGTH,
        `La consigne ne peut pas dépasser ${LUNA_LESSON_MAX_LENGTH} caractères.`,
      ),
  }),
  z.object({
    action: z.literal("remove"),
    id: z.string().trim().min(1).max(64),
  }),
  z.object({
    action: z.literal("feedback"),
    useful: z.boolean(),
  }),
]);
export type LearningActionInput = z.infer<typeof learningActionSchema>;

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
    .regex(
      PSEUDO_REGEX,
      "Le pseudo accepte uniquement lettres, chiffres, tirets et _ .",
    ),
  password: z
    .string()
    .min(8, "Le mot de passe doit contenir au moins 8 caractères.")
    .max(200, "Mot de passe trop long."),
});
export type EmailRegisterInput = z.infer<typeof emailRegisterSchema>;

export const emailLoginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Adresse email invalide.")
    .max(200),
  password: z.string().min(1, "Mot de passe requis.").max(200),
});
export type EmailLoginInput = z.infer<typeof emailLoginSchema>;

export const AVATAR_COLORS = [
  "violet",
  "sky",
  "emerald",
  "amber",
  "rose",
  "cyan",
] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const profileUpdateSchema = z.object({
  pseudo: z
    .string()
    .trim()
    .min(3, "Le pseudo doit contenir au moins 3 caractères.")
    .max(24, "Le pseudo ne peut pas dépasser 24 caractères.")
    .regex(
      PSEUDO_REGEX,
      "Le pseudo accepte uniquement lettres, chiffres, tirets et _ .",
    )
    .optional(),
  bio: z
    .string()
    .trim()
    .max(160, "La bio ne peut pas dépasser 160 caractères.")
    .optional(),
  avatarColor: z.enum(AVATAR_COLORS).optional(),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
