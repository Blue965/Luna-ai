import { z } from "zod";
import { isForbiddenBlenderMcpTool } from "@/lib/blender-rules";

/** Outils Blender qui modifient la scène ou exécutent du code : plan obligatoire. */
export const MUTATING_BLENDER_TOOLS = new Set([
  "blender_creer_objets",
  "blender_outil",
  "blender_executer_python",
]);

function hasNoControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

const safeName = (label: string, max = 80) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (name) => name !== "." && name !== ".." && !/[/\\]/.test(name) && hasNoControlChars(name),
      `${label} invalide.`,
    );

export const blenderExecutePythonSchema = z
  .object({
    code: z.string().trim().min(1).max(20000),
    description: z.string().trim().min(3).max(200),
  })
  .strict();

export const blenderSceneSchema = z
  .object({
    requete: z.string().trim().min(1).max(120).optional(),
    limite: z.number().int().min(1).max(200).optional(),
  })
  .strict();

export const blenderToolsListSchema = z.object({}).strict();

export const blenderInspectSchema = z
  .object({
    nom: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine(hasNoControlChars, "Nom d'objet Blender invalide."),
  })
  .strict();

const coordinateSchema = z.number().finite().min(-10000).max(10000);
const vectorSchema = z.tuple([coordinateSchema, coordinateSchema, coordinateSchema]);
const dimensionsSchema = z.tuple([
  z.number().finite().min(0.001).max(10000),
  z.number().finite().min(0.001).max(10000),
  z.number().finite().min(0.001).max(10000),
]);
const colorSchema = z.tuple([
  z.number().int().min(0).max(255),
  z.number().int().min(0).max(255),
  z.number().int().min(0).max(255),
]);

export const BLENDER_OBJECT_TYPES = [
  "cube",
  "sphere",
  "ico_sphere",
  "cylinder",
  "cone",
  "torus",
  "plane",
  "monkey",
  "empty",
  "point_light",
  "sun_light",
  "area_light",
  "camera",
] as const;

export const blenderCreateObjectsSchema = z
  .object({
    collection: safeName("Nom de collection", 64).default("LunaBuild"),
    objets: z
      .array(
        z
          .object({
            nom: safeName("Nom d'objet", 80),
            type: z.enum(BLENDER_OBJECT_TYPES),
            position: vectorSchema.optional(),
            rotation: vectorSchema.optional(),
            dimensions: dimensionsSchema.optional(),
            couleur: colorSchema.optional(),
            segments: z.number().int().min(8).max(128).optional(),
            materiau: safeName("Nom de matériau", 60).optional(),
            metallic: z.number().finite().min(0).max(1).optional(),
            roughness: z.number().finite().min(0).max(1).optional(),
            emission: z.number().finite().min(0).max(20).optional(),
            energie: z.number().finite().min(0).max(100000).optional(),
            focale: z.number().finite().min(10).max(300).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(80),
  })
  .strict()
  .refine(
    ({ objets }) => new Set(objets.map((objet) => objet.nom.toLowerCase())).size === objets.length,
    "Chaque objet Blender doit avoir un nom unique.",
  );

export const blenderToolSchema = z
  .object({
    outil: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine(
        (name) => !isForbiddenBlenderMcpTool(name),
        "execute_blender_code est interdit via blender_outil : utilise blender_executer_python (confirmation locale du code exact).",
      ),
    arguments: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .refine((value) => {
    try {
      return JSON.stringify(value.arguments ?? {}).length <= 20000;
    } catch {
      return false;
    }
  }, "Arguments Blender trop volumineux (20 000 caractères maximum).");

export type BlenderCreateObjectsInput = z.infer<typeof blenderCreateObjectsSchema>;
