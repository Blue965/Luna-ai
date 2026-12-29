/**
 * Règles partagées entre le serveur, le pont desktop et l'interface pour les
 * appels MCP Blender. L'exécution Python libre passe uniquement par
 * `blender_executer_python` (plan accepté + revue locale exacte + reçu) : les
 * outils MCP génériques ne doivent jamais court-circuiter cette protection.
 */
const FORBIDDEN_PREFIXES = ["execute_blender_code"] as const;

export function isForbiddenBlenderMcpTool(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return true;
  return FORBIDDEN_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}_`),
  );
}

export const BLENDER_INSTALL_HINT =
  "Installe uv puis exécute `uvx blender-mcp` (ou configure LUNA_BLENDER_MCP_COMMAND), ouvre Blender et active l'add-on MCP Blender sur le port 9876.";
