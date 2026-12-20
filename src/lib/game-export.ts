import { z } from "zod";
import { insertScriptItemSchema, studioPathSchema } from "@/lib/studio-tool-validation";

const vectorSchema = z.tuple([
  z.number().finite().min(-10000).max(10000),
  z.number().finite().min(-10000).max(10000),
  z.number().finite().min(-10000).max(10000),
]);
const sizeSchema = z.tuple([
  z.number().finite().min(0.1).max(2048),
  z.number().finite().min(0.1).max(2048),
  z.number().finite().min(0.1).max(2048),
]);

export const gameExportSpecSchema = z.object({
  titre: z.string().trim().min(3).max(80),
  description: z.string().trim().min(10).max(500),
  baseplate: z.boolean().default(true),
  spawn: z.boolean().default(true),
  scripts: z.array(insertScriptItemSchema).min(1).max(12),
  parts: z.array(z.object({
    chemin: studioPathSchema.default("Workspace"),
    nom: z.string().trim().min(1).max(80),
    modele: z.string().trim().min(1).max(80).optional(),
    classe: z.enum(["Part", "SpawnLocation", "WedgePart", "CornerWedgePart"]).default("Part"),
    position: vectorSchema,
    taille: sizeSchema,
    rotation: vectorSchema.default([0, 0, 0]),
    couleur: z.tuple([z.number().int().min(0).max(255), z.number().int().min(0).max(255), z.number().int().min(0).max(255)]),
    forme: z.enum(["Block", "Ball", "Cylinder"]).default("Block"),
    materiau: z.enum(["Plastic", "SmoothPlastic", "Wood", "WoodPlanks", "Slate", "Concrete", "Metal", "DiamondPlate", "Foil", "CorrodedMetal", "Grass", "Sand", "Fabric", "Marble", "Granite", "Brick", "Pebble", "Cobblestone", "Rock", "Basalt", "CrackedLava", "Glacier", "Limestone", "Pavement", "Salt", "Snow", "Mud", "Ground", "Asphalt", "LeafyGrass"]).default("Plastic"),
    ancre: z.boolean().default(true),
    canCollide: z.boolean().default(true),
    transparence: z.number().finite().min(0).max(1).default(0),
    castShadow: z.boolean().default(true),
  }).strict()).max(300).default([]),
}).strict().refine(
  ({ scripts }) => new Set(scripts.map((script) => `${script.chemin}/${script.nom}`)).size === scripts.length,
  "Chaque script doit avoir un chemin complet différent.",
).refine(
  ({ scripts }) => scripts.reduce((total, script) => total + script.code.length, 0) <= 600000,
  "Le jeu ne peut pas dépasser 600 000 caractères de code.",
).refine(
  ({ parts }) => new Set(parts.map((part) => `${part.chemin}/${part.modele ?? ""}/${part.nom}`)).size === parts.length,
  "Chaque partie doit avoir un chemin complet différent.",
);

export type GameExportSpec = z.infer<typeof gameExportSpecSchema>;

interface XmlNode {
  className: string;
  name: string;
  properties?: string[];
  children: XmlNode[];
}

function xml(text: string): string {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function number(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(5)));
}

function partProperties(part: GameExportSpec["parts"][number]): string[] {
  const [x, y, z] = part.position;
  const [sx, sy, sz] = part.taille;
  const [r, g, b] = part.couleur;
  const [rx, ry, rz] = part.rotation;
  const rad = Math.PI / 180;
  const ax = rx * rad;
  const ay = ry * rad;
  const az = rz * rad;
  const cx = Math.cos(ax), sinx = Math.sin(ax);
  const cy = Math.cos(ay), siny = Math.sin(ay);
  const cz = Math.cos(az), sinz = Math.sin(az);
  const r00 = cy * cz;
  const r01 = -cy * sinz;
  const r02 = siny;
  const r10 = sinx * siny * cz + cx * sinz;
  const r11 = -sinx * siny * sinz + cx * cz;
  const r12 = -sinx * cy;
  const r20 = -cx * siny * cz + sinx * sinz;
  const r21 = cx * siny * sinz + sinx * cz;
  const r22 = cx * cy;
  const shape = { Ball: 0, Block: 1, Cylinder: 2 }[part.forme];
  const material = { Plastic: 256, SmoothPlastic: 272, Wood: 512, WoodPlanks: 528, Slate: 800, Concrete: 816, Metal: 1088, DiamondPlate: 1104, Foil: 1120, CorrodedMetal: 1136, Grass: 1280, Sand: 1296, Fabric: 1312, Marble: 1328, Granite: 1344, Brick: 1360, Pebble: 1376, Cobblestone: 1392, Rock: 1408, Basalt: 1424, CrackedLava: 1440, Glacier: 1456, Limestone: 1472, Pavement: 1488, Salt: 1504, Snow: 1520, Mud: 1536, Ground: 1552, Asphalt: 1568, LeafyGrass: 1584 }[part.materiau];
  return [
    `<bool name="Anchored">${part.ancre}</bool>`,
    `<bool name="CanCollide">${part.canCollide}</bool>`,
    `<bool name="CastShadow">${part.castShadow}</bool>`,
    `<Color3 name="Color"><R>${number(r / 255)}</R><G>${number(g / 255)}</G><B>${number(b / 255)}</B></Color3>`,
    `<CoordinateFrame name="CFrame"><X>${number(x)}</X><Y>${number(y)}</Y><Z>${number(z)}</Z><R00>${number(r00)}</R00><R01>${number(r01)}</R01><R02>${number(r02)}</R02><R10>${number(r10)}</R10><R11>${number(r11)}</R11><R12>${number(r12)}</R12><R20>${number(r20)}</R20><R21>${number(r21)}</R21><R22>${number(r22)}</R22></CoordinateFrame>`,
    `<token name="Material">${material}</token>`,
    `<float name="Transparency">${number(part.transparence)}</float>`,
    ...(part.classe === "Part" ? [`<token name="Shape">${shape}</token>`] : []),
    `<Vector3 name="size"><X>${number(sx)}</X><Y>${number(sy)}</Y><Z>${number(sz)}</Z></Vector3>`,
  ];
}

function findOrCreate(parent: XmlNode, className: string, name: string): XmlNode {
  let child = parent.children.find((item) => item.className === className && item.name === name);
  if (!child) {
    child = { className, name, children: [] };
    parent.children.push(child);
  }
  return child;
}

function nodeAtPath(root: XmlNode, path: string): XmlNode {
  const segments = path.split("/");
  let node = findOrCreate(root, segments[0] ?? "Workspace", segments[0] ?? "Workspace");
  for (const name of segments.slice(1)) {
    const className = name === "StarterPlayerScripts" || name === "StarterCharacterScripts" ? name : "Folder";
    node = findOrCreate(node, className, name);
  }
  return node;
}

function renderNode(node: XmlNode, referent: () => string): string {
  const properties = [`<string name="Name">${xml(node.name)}</string>`, ...(node.properties ?? [])].join("");
  const children = node.children.map((child) => renderNode(child, referent)).join("");
  return `<Item class="${xml(node.className)}" referent="${referent()}"><Properties>${properties}</Properties>${children}</Item>`;
}

/** Produit un lieu Roblox XML texte, sans faux identifiants d'assets externes. */
export function buildRbxlx(specInput: GameExportSpec): string {
  const spec = gameExportSpecSchema.parse(specInput);
  const root: XmlNode = { className: "DataModel", name: spec.titre, children: [] };
  if (spec.baseplate || spec.spawn || spec.parts.length > 0) nodeAtPath(root, "Workspace");
  if (spec.baseplate) {
    nodeAtPath(root, "Workspace").children.push({
      className: "Part", name: "Baseplate", children: [],
      properties: partProperties({ chemin: "Workspace", nom: "Baseplate", classe: "Part", position: [0, -4, 0], taille: [512, 8, 512], rotation: [0, 0, 0], couleur: [91, 110, 92], forme: "Block", materiau: "Plastic", ancre: true, canCollide: true, transparence: 0, castShadow: true }),
    });
  }
  if (spec.spawn) {
    nodeAtPath(root, "Workspace").children.push({
      className: "SpawnLocation", name: "SpawnLocation", children: [],
      properties: [...partProperties({ chemin: "Workspace", nom: "SpawnLocation", classe: "SpawnLocation", position: [0, 0.5, 0], taille: [12, 1, 12], rotation: [0, 0, 0], couleur: [160, 120, 220], forme: "Block", materiau: "Plastic", ancre: true, canCollide: true, transparence: 0, castShadow: true }), `<bool name="Neutral">true</bool>`, `<int name="Duration">0</int>`],
    });
  }
  for (const part of spec.parts) {
    const parent = nodeAtPath(root, part.chemin);
    const target = part.modele ? findOrCreate(parent, "Model", part.modele) : parent;
    target.children.push({ className: part.classe, name: part.nom, properties: partProperties(part), children: [] });
  }
  for (const script of spec.scripts) {
    nodeAtPath(root, script.chemin).children.push({
      className: script.type,
      name: script.nom,
      properties: [`<ProtectedString name="Source">${xml(script.code)}</ProtectedString>`],
      children: [],
    });
  }
  let nextReferent = 0;
  const referent = () => `RBX${nextReferent++}`;
  return `<?xml version="1.0" encoding="utf-8"?>\n<roblox version="4"><External>null</External><External>nil</External>${root.children.map((node) => renderNode(node, referent)).join("")}</roblox>\n`;
}

export function gameFileName(title: string): string {
  const safe = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${safe || "Jeu-Luna"}.rbxlx`;
}
