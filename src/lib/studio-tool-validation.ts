import { z } from "zod";

const roots = ["Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService"];
export const studioPathSchema = z.string().trim().min(1).max(240).refine((path) => {
  const segments = path.split("/");
  return roots.includes(segments[0] ?? "") && segments.every((part) => part.length > 0 && part !== "." && part !== ".." && !/[\x00-\x1f\\]/.test(part));
}, "Utilise un chemin Studio exact, séparé par /, depuis un service autorisé.");

export const readScriptSchema = z.object({ chemin: studioPathSchema }).strict();
export const multiEditSchema = z.object({
  edits: z.array(z.object({
    chemin: studioPathSchema,
    ancien: z.string().min(1).max(30000),
    nouveau: z.string().max(30000),
  }).strict()).min(1).max(10),
}).strict().refine(({ edits }) => new Set(edits.map((edit) => edit.chemin)).size === edits.length, "Un seul remplacement par script dans chaque lot.");

export const executeLuauSchema = z.object({
  code: z.string().trim().min(1).max(20000),
  description: z.string().trim().min(3).max(200),
}).strict();

const vectorSchema = z.tuple([
  z.number().finite().min(-10000).max(10000),
  z.number().finite().min(-10000).max(10000),
  z.number().finite().min(-10000).max(10000),
]);
const colorSchema = z.tuple([
  z.number().int().min(0).max(255),
  z.number().int().min(0).max(255),
  z.number().int().min(0).max(255),
]);

export const createObjectsSchema = z.object({
  dossier: studioPathSchema.default("Workspace/LunaBuild"),
  objets: z.array(z.object({
    nom: z.string().trim().min(1).max(80).refine((name) => !/[/\\\x00-\x1f]/.test(name) && name !== "." && name !== "..", "Nom d'objet invalide."),
    modele: z.string().trim().min(1).max(80).optional(),
    parent: studioPathSchema.optional(),
    classe: z.enum(["Part", "WedgePart", "CornerWedgePart", "TrussPart", "ParticleEmitter", "PointLight", "Sound"]),
    position: vectorSchema.optional(),
    taille: vectorSchema.optional(),
    rotation: vectorSchema.optional(),
    couleur: colorSchema.optional(),
    forme: z.enum(["Block", "Ball", "Cylinder"]).optional(),
    materiau: z.enum(["Plastic", "SmoothPlastic", "Wood", "WoodPlanks", "Slate", "Concrete", "Metal", "DiamondPlate", "Foil", "CorrodedMetal", "Grass", "Sand", "Fabric", "Marble", "Granite", "Brick", "Pebble", "Cobblestone", "Rock", "Basalt", "CrackedLava", "Glacier", "Limestone", "Pavement", "Salt", "Snow", "Mud", "Ground", "Asphalt", "LeafyGrass"]).optional(),
    ancre: z.boolean().optional(),
    canCollide: z.boolean().optional(),
    transparence: z.number().finite().min(0).max(1).optional(),
    soundId: z.string().trim().max(200).optional(),
    volume: z.number().finite().min(0).max(10).optional(),
    playbackSpeed: z.number().finite().min(0.25).max(4).optional(),
    rate: z.number().finite().min(0).max(1000).optional(),
    lifetime: z.number().finite().min(0.05).max(30).optional(),
    speed: z.number().finite().min(0).max(500).optional(),
    spreadAngle: z.number().finite().min(0).max(180).optional(),
    brightness: z.number().finite().min(0).max(10).optional(),
    range: z.number().finite().min(0).max(1000).optional(),
  }).strict()).min(1).max(200),
}).strict().refine(
  ({ objets }) => new Set(objets.map((objet) => `${objet.modele ?? ""}/${objet.nom}`)).size === objets.length,
  "Chaque objet doit avoir un nom unique dans son modèle.",
);

export const insertScriptItemSchema = z.object({
  chemin: studioPathSchema,
  nom: z.string().trim().min(1).max(80).refine((name) => !/[/\\\x00-\x1f]/.test(name) && name !== "." && name !== "..", "Nom de script invalide."),
  type: z.enum(["Script", "LocalScript", "ModuleScript"]),
  code: z.string().min(1).max(150000),
}).strict();

export const insertScriptsSchema = z.object({
  scripts: z.array(insertScriptItemSchema).min(1).max(8),
}).strict().refine(
  ({ scripts }) => new Set(scripts.map((script) => `${script.chemin}/${script.nom}`)).size === scripts.length,
  "Chaque script du lot doit avoir un chemin complet différent.",
).refine(
  ({ scripts }) => scripts.reduce((total, script) => total + script.code.length, 0) <= 400000,
  "Le lot ne peut pas dépasser 400 000 caractères de code.",
);

export const MUTATING_STUDIO_TOOLS = new Set(["studio_inserer_script", "studio_inserer_scripts", "studio_multi_edit", "studio_execute_luau", "studio_creer_objets"]);

const STUDIO_SERVICES = ["Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService"] as const;

export const searchInstancesSchema = z.object({
  requete: z.string().trim().max(120).optional(),
  classe: z.string().trim().max(60).optional(),
  service: z.enum(STUDIO_SERVICES).optional(),
  racine: studioPathSchema.optional(),
  scriptsSeulement: z.boolean().optional(),
  max: z.number().int().min(1).max(80).optional(),
}).strict();

export const inspectInstanceSchema = z.object({
  chemin: studioPathSchema,
}).strict();

export const auditPlaceSchema = z.object({}).strict();

/** Capture d'écran locale (fenêtre de jeu Roblox, Studio ou écran principal). */
export const screenCaptureSchema = z
  .object({
    cible: z.enum(["jeu", "studio", "ecran"]).default("jeu"),
  })
  .strict();
export type ScreenCaptureInput = z.infer<typeof screenCaptureSchema>;

/** Exact matches only: an outdated/ambiguous source must never be overwritten. */
export function exactReplacement(source: string, oldText: string, newText: string): string | null {
  const index = source.indexOf(oldText);
  if (!oldText || index < 0 || source.indexOf(oldText, index + 1) >= 0) return null;
  return source.slice(0, index) + newText + source.slice(index + oldText.length);
}