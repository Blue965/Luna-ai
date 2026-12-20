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

export const MUTATING_STUDIO_TOOLS = new Set(["studio_inserer_script", "studio_inserer_scripts", "studio_multi_edit", "studio_execute_luau"]);

/** Exact matches only: an outdated/ambiguous source must never be overwritten. */
export function exactReplacement(source: string, oldText: string, newText: string): string | null {
  const index = source.indexOf(oldText);
  if (!oldText || index < 0 || source.indexOf(oldText, index + 1) >= 0) return null;
  return source.slice(0, index) + newText + source.slice(index + oldText.length);
}