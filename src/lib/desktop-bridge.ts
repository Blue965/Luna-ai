/** Pont client entre le site Luna (chargé dans Tauri) et le backend Rust local. */

export interface DesktopToolParameter {
  name: string;
  required: boolean;
}

export interface DesktopToolInfo {
  name: string;
  title: string | null;
  description: string | null;
  readOnly: boolean;
  destructive: boolean;
  parameters: DesktopToolParameter[];
}

export interface StudioSnapshot {
  connected: boolean;
  readOnly: boolean;
  serverName: string;
  serverVersion: string | null;
  protocolVersion: string;
  launcherPath: string;
  tools: DesktopToolInfo[];
}

/** Le serveur MCP Blender renvoie exactement la même forme de sonde. */
export type BlenderSnapshot = StudioSnapshot;

type DesktopInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

interface TauriWindow {
  __TAURI__?: { core?: { invoke?: DesktopInvoke } };
  __TAURI_INTERNALS__?: { invoke?: DesktopInvoke };
}

function getTauriWindow(): TauriWindow | null {
  if (typeof window === "undefined") return null;
  return window as unknown as TauriWindow;
}

export function getDesktopInvoke(): DesktopInvoke | null {
  const tauri = getTauriWindow();
  if (!tauri) return null;
  const invoke = tauri.__TAURI__?.core?.invoke ?? tauri.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === "function" ? invoke : null;
}

/** Vrai uniquement quand l'interface tourne dans Luna Desktop (Tauri). */
export function isLunaDesktop(): boolean {
  return getDesktopInvoke() !== null;
}

/** Interroge le pont MCP local de Roblox Studio (lecture seule). */
export async function probeStudio(): Promise<StudioSnapshot> {
  const invoke = getDesktopInvoke();
  if (!invoke) {
    throw new Error("L'API Luna Desktop est indisponible dans ce navigateur.");
  }
  return invoke<StudioSnapshot>("studio_probe");
}

export interface DesktopStudioToolResult {
  text: string;
  isError: boolean;
  structured?: unknown;
}

/** Exécute un outil MCP local de Roblox Studio via le pont desktop. */
export async function callStudioTool(
  name: string,
  args: Record<string, unknown> = {},
  timeoutMs?: number,
): Promise<DesktopStudioToolResult> {
  const invoke = getDesktopInvoke();
  if (!invoke) {
    throw new Error("L'API Luna Desktop est indisponible dans ce navigateur.");
  }
  return invoke<DesktopStudioToolResult>("studio_call_tool", {
    name,
    arguments: args,
    timeoutMs: timeoutMs ?? null,
  });
}

/** Interroge le serveur MCP local de Blender (lecture seule, aucun outil exécuté). */
export async function probeBlender(): Promise<BlenderSnapshot> {
  const invoke = getDesktopInvoke();
  if (!invoke) {
    throw new Error("L'API Luna Desktop est indisponible dans ce navigateur.");
  }
  return invoke<BlenderSnapshot>("blender_probe");
}

/** Exécute un outil MCP local de Blender via le pont desktop. */
export async function callBlenderTool(
  name: string,
  args: Record<string, unknown> = {},
  timeoutMs?: number,
): Promise<DesktopStudioToolResult> {
  const invoke = getDesktopInvoke();
  if (!invoke) {
    throw new Error("L'API Luna Desktop est indisponible dans ce navigateur.");
  }
  return invoke<DesktopStudioToolResult>("blender_call_tool", {
    name,
    arguments: args,
    timeoutMs: timeoutMs ?? null,
  });
}

/** Ouvre une URL http(s) dans le navigateur système (hors WebView Tauri). */
export async function openExternalUrl(url: string): Promise<void> {
  const invoke = getDesktopInvoke();
  if (!invoke) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await invoke<void>("open_external_url", { url });
}

export function normalizeDesktopError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
