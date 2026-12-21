import { toast } from "sonner";

export interface StudioObject {
  name: string;
  kind: string;
  path: string;
  id: string;
  depth: number;
  parents: string[];
  folder: boolean;
}

export function parseHierarchy(text: string) {
  const nodes: StudioObject[] = [];
  const stack: StudioObject[] = [];
  const counts = new Map<string, number>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^( *)(.+) \[([\w]+)\]$/.exec(line);
    if (!match) continue;
    const [, indent, name, kind] = match;
    const depth = indent.length / 2;
    if (!Number.isInteger(depth) || depth > stack.length || depth > 4) continue;
    stack.length = depth;
    const parent = stack.at(-1);
    if (parent) parent.folder = true;
    const path = parent ? parent.path + "/" + name : name;
    const index = counts.get(path) ?? 0;
    counts.set(path, index + 1);
    const node = {
      name,
      kind,
      path,
      id: path + ":" + index,
      depth,
      parents: stack.map((n) => n.id),
      folder: false,
    };
    stack.push(node);
    nodes.push(node);
  }
  return nodes;
}
export const isScript = (node: StudioObject) =>
  ["Script", "LocalScript", "ModuleScript"].includes(node.kind);

export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copié dans le presse-papiers.");
  } catch {
    toast.error("Copie indisponible dans ce navigateur.");
  }
}
