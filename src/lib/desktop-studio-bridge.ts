/**
 * Pont Luna Desktop → serveur Luna → Roblox Studio (MCP local).
 *
 * Le desktop charge le site Luna dans une WebView Tauri : ce module exécute
 * dans cette WebView, authentifié par la session Clerk de l'utilisateur. Il
 * joue le rôle d'un transport local en réutilisant les endpoints publics
 * existants (`/api/public/poll`, `/api/public/result`) et les mêmes tables
 * (`studio_connections`, `studio_commands`, `studio_logs`).
 *
 * - Aucun port réseau n'est ouvert : seul le client MCP local `StudioMCP.exe`
 *   est lancé en `stdio` par le backend Rust.
 * - Les commandes mutantes et `execute_luau` ne s'exécutent qu'après un plan
 *   accepté côté serveur ; `execute_luau` exige en plus une confirmation
 *   locale du code exact et un reçu persistant anti-rejeu.
 */
import { apiFetch } from "@/lib/api-client";
import { BLENDER_INSTALL_HINT, isForbiddenBlenderMcpTool } from "@/lib/blender-rules";
import {
  callBlenderTool,
  callStudioTool,
  getDesktopInvoke,
  normalizeDesktopError,
  probeBlender,
  type BlenderSnapshot,
  type DesktopStudioToolResult,
} from "@/lib/desktop-bridge";

const POLL_INTERVAL_MS = 1_500;
const CONNECTION_REFRESH_MS = 15_000;
const STUDIO_REFRESH_MS = 10_000;
const STUDIO_FAILURE_REFRESH_MS = 4_000;
const BLENDER_REFRESH_MS = 15_000;
const BLENDER_FAILURE_REFRESH_MS = 8_000;
const CONSOLE_INTERVAL_MS = 4_000;
const REVIEW_MAX_MS = 60_000;
const DESKTOP_STUDIO_VERSION = "LunaDesktop 0.4.3 (MCP)";
const RECEIPT_KEY = "luna.desktop.luauReceipts.v1";
const BLENDER_RECEIPT_KEY = "luna.desktop.blenderReceipts.v1";
const BLENDER_RESULT_MARKER = "LUNA_BLENDER_RESULT:";
const MAX_LOGS_PER_POLL = 60;
const MAX_RESULT_CACHE = 400;
const SERVICES = [
  "Workspace",
  "ReplicatedStorage",
  "ServerScriptService",
  "ServerStorage",
  "StarterGui",
  "StarterPack",
  "StarterPlayer",
  "Lighting",
  "SoundService",
] as const;

export type BridgePhase =
  "inactive" | "starting" | "connecting" | "online" | "error" | "unauthorized";

export type ReviewLanguage = "luau" | "python";

export interface CommandReviewRequest {
  commandId: string;
  code: string;
  description: string;
  language: ReviewLanguage;
  expiresAt: number;
  deadline: number;
}

/** Ancien nom conservé pour les consommateurs du panneau Luau. */
export type LuauReviewRequest = CommandReviewRequest;

export interface DesktopBridgeState {
  phase: BridgePhase;
  error: string | null;
  pairingCode: string | null;
  placeName: string | null;
  placeId: number | null;
  studioId: string | null;
  studioMode: string | null;
  studioConnected: boolean;
  blenderConnected: boolean;
  blenderServerName: string | null;
  blenderServerVersion: string | null;
  blenderToolCount: number;
  blenderError: string | null;
  lastHeartbeatAt: number | null;
  lastCommandAt: number | null;
  executedCount: number;
  logsSent: number;
  review: CommandReviewRequest | null;
}

interface CommandOutcome {
  ok: boolean;
  result?: Record<string, unknown>;
  error?: string;
}

interface CommandPayload {
  id: string;
  type: string;
  payload?: Record<string, unknown>;
}

interface StudioTarget {
  id: string;
  mode: string | null;
  placeName: string | null;
  placeId: number | null;
}

interface ConnectionStatus {
  configured: boolean;
  pairingCode: string | null;
  connected: boolean;
  placeName: string | null;
  placeId: number | null;
  lastSeenAt: string | null;
}

interface ReviewEntry extends CommandReviewRequest {
  resolve: (approved: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

const INITIAL_STATE: DesktopBridgeState = {
  phase: "inactive",
  error: null,
  pairingCode: null,
  placeName: null,
  placeId: null,
  studioId: null,
  studioMode: null,
  studioConnected: false,
  blenderConnected: false,
  blenderServerName: null,
  blenderServerVersion: null,
  blenderToolCount: 0,
  blenderError: null,
  lastHeartbeatAt: null,
  lastCommandAt: null,
  executedCount: 0,
  logsSent: 0,
  review: null,
};

class UnauthorizedError extends Error {}
class ConflictError extends Error {}

function luauLongString(text: string): string {
  let level = 0;
  while (text.includes(`]${"=".repeat(level)}]`)) level += 1;
  const eq = "=".repeat(level);
  return `[${eq}[\n${text}]${eq}]`;
}

function luauJson(value: unknown): string {
  return `game:GetService("HttpService"):JSONDecode(${luauLongString(JSON.stringify(value))})`;
}

function parseJsonFromTool<T>(text: string): T {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const start = trimmed.indexOf("[");
    const end = trimmed.lastIndexOf("]");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1)) as T;
    throw new Error(`Réponse Studio illisible : ${trimmed.slice(0, 180)}`);
  }
}

function stripScriptLineNumbers(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+→/, ""))
    .join("\n");
}

function compareLines(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function findLineOverlap(previous: string[], next: string[]): number {
  const max = Math.min(previous.length, next.length);
  for (let size = max; size > 0; size -= 1) {
    let matches = true;
    for (let i = 0; i < size; i += 1) {
      if (previous[previous.length - size + i] !== next[i]) {
        matches = false;
        break;
      }
    }
    if (matches) return size;
  }
  return 0;
}

function readReceipts(storageKey: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value)) result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

/** Enregistre le reçu AVANT exécution. Renvoie false si déjà tenté ou non persistant. */
function recordReceipt(storageKey: string, commandId: string): boolean {
  const receipts = readReceipts(storageKey);
  if (receipts[commandId]) return false;
  const now = Math.floor(Date.now() / 1_000);
  for (const [key, timestamp] of Object.entries(receipts)) {
    if (now - timestamp > 86_400) delete receipts[key];
  }
  receipts[commandId] = now;
  try {
    localStorage.setItem(storageKey, JSON.stringify(receipts));
  } catch {
    return false;
  }
  return readReceipts(storageKey)[commandId] === now;
}

function recordLuauReceipt(commandId: string): boolean {
  return recordReceipt(RECEIPT_KEY, commandId);
}

function recordBlenderReceipt(commandId: string): boolean {
  return recordReceipt(BLENDER_RECEIPT_KEY, commandId);
}

/** Version annoncée au serveur : jetons lus par `desktopSupportsBlender`. */
export function formatDesktopVersion(studio: boolean, blender: boolean): string {
  const engines = [studio ? "Studio" : "", blender ? "Blender" : "", "Capture"].filter(Boolean);
  return [DESKTOP_STUDIO_VERSION, ...engines].join(" ");
}

export function findBlenderTool(
  snapshot: Pick<BlenderSnapshot, "tools"> | null,
  candidates: readonly string[],
): string | null {
  if (!snapshot) return null;
  const available = new Set(snapshot.tools.map((tool) => tool.name));
  return candidates.find((name) => available.has(name)) ?? null;
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

function extractBalancedObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return null;
}

interface BlenderInterpretation {
  ok: boolean;
  data?: Record<string, unknown>;
  text: string;
  error?: string;
}

function inspectBlenderValue(value: unknown, depth = 0): BlenderInterpretation | null {
  if (depth > 4 || value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{")) {
      try {
        return inspectBlenderValue(JSON.parse(trimmed), depth + 1);
      } catch {
        // Le texte peut contenir autre chose autour du JSON.
      }
    }
    const markerIndex = value.indexOf(BLENDER_RESULT_MARKER);
    if (markerIndex >= 0) {
      const after = value.slice(markerIndex + BLENDER_RESULT_MARKER.length);
      const jsonText = extractBalancedObject(after);
      if (jsonText) {
        try {
          const parsed = JSON.parse(jsonText);
          return {
            ...(inspectBlenderValue(parsed, depth + 1) ?? { ok: true, text: jsonText }),
            text: value,
          };
        } catch {
          // Retombe sur le texte brut ci-dessous.
        }
      }
    }
    return null;
  }
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.status === "error") {
    const message =
      typeof record.message === "string" && record.message
        ? record.message
        : typeof record.error === "string" && record.error
          ? record.error
          : "Erreur renvoyée par Blender.";
    const extra = [record.stdout, record.stderr]
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .join("\n");
    return {
      ok: false,
      error: extra ? `${message}\n${extra}` : message,
      text: extra,
      data: record,
    };
  }
  if (record.succes === false) {
    return {
      ok: false,
      data: record,
      error: typeof record.erreur === "string" ? record.erreur : "Échec de l'opération Blender.",
      text: "",
    };
  }
  if (record.succes === true) {
    return { ok: true, data: record, text: "" };
  }
  if (record.executed === false) {
    return {
      ok: false,
      data: record,
      error: "Blender a signalé que le code n'a pas été exécuté.",
      text: "",
    };
  }
  if ("result" in record) {
    const inner = record.result;
    if (typeof inner === "string") {
      const interpreted = inspectBlenderValue(inner, depth + 1);
      if (interpreted) return { ...interpreted, data: interpreted.data ?? record };
      return { ok: true, data: record, text: inner };
    }
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      const interpreted = inspectBlenderValue(inner, depth + 1);
      if (interpreted)
        return { ...interpreted, data: interpreted.data ?? (inner as Record<string, unknown>) };
      return { ok: true, data: inner as Record<string, unknown>, text: "" };
    }
  }
  if (record.executed === true) {
    return { ok: true, data: record, text: typeof record.stdout === "string" ? record.stdout : "" };
  }
  return null;
}

export function interpretBlenderExecution(result: DesktopStudioToolResult): BlenderInterpretation {
  const text = typeof result.text === "string" ? result.text : "";
  if (result.structured !== undefined && result.structured !== null) {
    const interpreted = inspectBlenderValue(result.structured);
    if (interpreted) {
      const resolvedText =
        interpreted.text ||
        (interpreted.data && typeof interpreted.data.result === "string"
          ? interpreted.data.result
          : "") ||
        text;
      return { ...interpreted, text: resolvedText || interpreted.text };
    }
  }
  const interpretedText = inspectBlenderValue(text);
  if (interpretedText) {
    return { ...interpretedText, text: interpretedText.text || text };
  }
  const trimmed = text.trim();
  if (
    result.isError ||
    /^(Error executing code|Error:|Rejected by safe mode|Error getting|Error searching|ConnectionError)/i.test(
      trimmed,
    )
  ) {
    return { ok: false, error: trimmed || "Erreur d'exécution Blender.", text: trimmed };
  }
  return { ok: true, text };
}

export function buildSelectionScript(): string {
  return `
local out = {}
for i, target in ipairs(game:GetService("Selection"):Get()) do
  if i > 30 then break end
  table.insert(out, {
    chemin = (target:GetFullName():gsub("%.", "/")),
    nom = target.Name,
    type = target.ClassName,
  })
end
return game:GetService("HttpService"):JSONEncode(out)
`.trim();
}

const LUAU_PRELUDE = `
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")
local roots = {
  Workspace = true, ReplicatedStorage = true, ServerScriptService = true, ServerStorage = true,
  StarterGui = true, StarterPack = true, StarterPlayer = true, Lighting = true, SoundService = true,
}
local function resolvePath(path)
  if type(path) ~= "string" or #path > 240 then return nil end
  local segments = string.split(path, "/")
  if not roots[segments[1]] then return nil end
  local target = game:FindFirstChild(segments[1])
  for i = 2, #segments do
    if segments[i] == "" or segments[i] == "." or segments[i] == ".." or not target then return nil end
    target = target:FindFirstChild(segments[i])
  end
  return target
end
local function scriptSource(target)
  if not target or not target:IsA("LuaSourceContainer") then error("Script introuvable.") end
  return game:GetService("ScriptEditorService"):GetEditorSource(target)
end
`.trim();

export function buildMultiEditScript(edits: unknown): string {
  return `
${LUAU_PRELUDE}
local data = ${luauJson({ edits })}
local edits = data.edits or {}
local function fail(result) return HttpService:JSONEncode(result) end
if RunService:IsRunning() then return fail({ succes = false, erreur = "Arrete le playtest avant le multi-edit." }) end
if type(edits) ~= "table" or #edits < 1 or #edits > 10 then return fail({ succes = false, erreur = "Lot de 1 a 10 scripts requis." }) end
local function replaceExact(source, old, new)
  if type(old) ~= "string" or old == "" or type(new) ~= "string" then error("Remplacement invalide.") end
  local first, last = string.find(source, old, 1, true)
  if not first or string.find(source, old, first + 1, true) then error("Ancien texte absent ou ambigu : relis le script.") end
  return string.sub(source, 1, first - 1) .. new .. string.sub(source, last + 1)
end
local staged, seen = {}, {}
local ok, err = pcall(function()
  for _, edit in ipairs(edits) do
    local target = resolvePath(edit.chemin)
    if not target then error("Chemin invalide ou script introuvable : " .. tostring(edit.chemin)) end
    if seen[target] then error("Script duplique dans le lot.") end
    local oldSource = scriptSource(target)
    local newSource = replaceExact(oldSource, edit.ancien, edit.nouveau)
    if #newSource > 150000 then error("Script resultant trop long.") end
    seen[target] = true
    table.insert(staged, { target = target, old = oldSource, new = newSource })
  end
end)
if not ok then return fail({ succes = false, erreur = tostring(err), modifies = 0 }) end
local history = game:GetService("ChangeHistoryService")
local recording = nil
pcall(function() recording = history:TryBeginRecording("Luna AI : multi-edit") end)
local editor = game:GetService("ScriptEditorService")
local changed = {}
ok, err = pcall(function()
  for _, item in ipairs(staged) do
    editor:UpdateSourceAsync(item.target, function(current)
      if current ~= item.old then error("Source modifiee depuis la lecture : lot interrompu.") end
      return item.new
    end)
    table.insert(changed, item)
  end
end)
if not ok then
  local rollbackErrors = {}
  for i = #changed, 1, -1 do
    local item = changed[i]
    local restored, rollbackErr = pcall(function()
      editor:UpdateSourceAsync(item.target, function(current)
        if current ~= item.new then error("Source changee pendant le retour arriere.") end
        return item.old
      end)
    end)
    if not restored then table.insert(rollbackErrors, tostring(rollbackErr)) end
  end
  if recording then
    pcall(function() history:FinishRecording(recording, #rollbackErrors == 0 and Enum.FinishRecordingOperation.Cancel or Enum.FinishRecordingOperation.Commit) end)
  else
    pcall(function() history:SetWaypoint("Luna AI : rollback multi-edit") end)
  end
  return fail({ succes = false, erreur = tostring(err), retourArriere = #rollbackErrors == 0, erreursRetour = rollbackErrors })
end
if recording then
  pcall(function() history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end)
else
  pcall(function() history:SetWaypoint("Luna AI : multi-edit") end)
end
local paths = {}
for _, item in ipairs(staged) do table.insert(paths, item.target:GetFullName()) end
return HttpService:JSONEncode({ succes = true, modifies = #staged, chemins = paths, message = "Multi-edit termine ; Ctrl+Z pour annuler le lot." })
`.trim();
}

export function buildInsertScriptScript(payload: Record<string, unknown>): string {
  return `
${LUAU_PRELUDE}
local data = ${luauJson(payload)}
local chemin = tostring(data.chemin or "")
local nom = tostring(data.nom or "")
local classe = tostring(data.type or "Script")
local code = tostring(data.code or "")
local function fail(message) return HttpService:JSONEncode({ succes = false, erreur = message }) end
if classe ~= "Script" and classe ~= "LocalScript" and classe ~= "ModuleScript" then classe = "Script" end
if chemin == "" or nom == "" then return fail("Chemin ou nom manquant.") end
local parts = string.split(chemin, "/")
if #parts == 1 then parts = string.split(chemin, ".") end
if not roots[parts[1]] then return fail("Service non autorise : " .. tostring(parts[1])) end
local okService, parent = pcall(function() return game:GetService(parts[1]) end)
if not okService or not parent then parent = game:FindFirstChild(parts[1]) end
if not parent then return fail("Service introuvable : " .. parts[1]) end
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local recording = nil
pcall(function() recording = ChangeHistoryService:TryBeginRecording("Luna AI : " .. nom) end)
for i = 2, #parts do
  local seg = parts[i]
  if seg ~= "" then
    local child = parent:FindFirstChild(seg)
    if not child then
      child = Instance.new("Folder")
      child.Name = seg
      child.Parent = parent
    end
    parent = child
  end
end
local existing = parent:FindFirstChild(nom)
local target
if existing and existing.ClassName == classe then
  target = existing
else
  if existing and existing:IsA("LuaSourceContainer") then existing:Destroy() end
  target = Instance.new(classe)
  target.Name = nom
end
local okSrc = pcall(function()
  game:GetService("ScriptEditorService"):UpdateSourceAsync(target, function() return code end)
end)
if not okSrc then
  local okDirect, err = pcall(function() target.Source = code end)
  if not okDirect then
    if recording then
      pcall(function() ChangeHistoryService:FinishRecording(recording, Enum.FinishRecordingOperation.Cancel) end)
    else
      pcall(function() ChangeHistoryService:SetWaypoint("Luna AI : rollback insertion") end)
    end
    return fail("Ecriture du code refusee : " .. tostring(err))
  end
end
target.Parent = parent
if recording then
  pcall(function() ChangeHistoryService:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end)
else
  pcall(function() ChangeHistoryService:SetWaypoint("Luna AI : insertion") end)
end
pcall(function() game:GetService("Selection"):Set({ target }) end)
print("[Luna AI] " .. classe .. " insere : " .. target:GetFullName())
return HttpService:JSONEncode({ succes = true, message = classe .. " insere", chemin = target:GetFullName() })
`.trim();
}

export function buildInsertScriptsScript(scripts: unknown): string {
  return `
${LUAU_PRELUDE}
local data = ${luauJson({ scripts })}
local scripts = data.scripts or {}
local function fail(result) return HttpService:JSONEncode(result) end
if RunService:IsRunning() then return fail({ succes = false, erreur = "Arrete le playtest avant l'insertion groupee." }) end
if type(scripts) ~= "table" or #scripts < 1 or #scripts > 8 then return fail({ succes = false, erreur = "Lot de 1 a 8 scripts requis." }) end
local staged, seen = {}, {}
local totalChars = 0
local ok, err = pcall(function()
  for _, item in ipairs(scripts) do
    if type(item.chemin) ~= "string" or type(item.nom) ~= "string" or type(item.code) ~= "string" then error("Script incomplet dans le lot.") end
    if item.nom == "" or #item.nom > 80 or #item.code < 1 or #item.code > 150000 then error("Nom ou code invalide dans le lot.") end
    if item.type ~= "Script" and item.type ~= "LocalScript" and item.type ~= "ModuleScript" then error("Type de script invalide.") end
    totalChars = totalChars + #item.code
    if totalChars > 400000 then error("Lot trop volumineux.") end
    local segments = string.split(item.chemin, "/")
    if not roots[segments[1]] then error("Service non autorise : " .. tostring(segments[1])) end
    local fullPath = item.chemin .. "/" .. item.nom
    if seen[fullPath] then error("Script duplique : " .. fullPath) end
    seen[fullPath] = true
    local service = game:FindFirstChild(segments[1])
    if not service then error("Service introuvable : " .. tostring(segments[1])) end
    local parent = service
    for i = 2, #segments do
      if segments[i] == "" or segments[i] == "." or segments[i] == ".." then error("Chemin invalide.") end
      if parent then parent = parent:FindFirstChild(segments[i]) end
    end
    local target = parent and parent:FindFirstChild(item.nom) or nil
    if target and not target:IsA("LuaSourceContainer") then error("Un objet non-script porte deja ce nom : " .. fullPath) end
    if target and target.ClassName ~= item.type then error("Type existant different : aucun script remplace.") end
    table.insert(staged, { item = item, service = service, segments = segments, target = target, old = target and scriptSource(target) or nil })
  end
end)
if not ok then return fail({ succes = false, erreur = tostring(err), inseres = 0 }) end
local history = game:GetService("ChangeHistoryService")
local recording = nil
pcall(function() recording = history:TryBeginRecording("Luna AI : insertion groupee") end)
local editor = game:GetService("ScriptEditorService")
local targets, created, changed = {}, {}, {}
ok, err = pcall(function()
  for _, entry in ipairs(staged) do
    local item = entry.item
    local parent = entry.service
    for i = 2, #entry.segments do
      local name = entry.segments[i]
      local child = parent:FindFirstChild(name)
      if not child then
        child = Instance.new("Folder")
        child.Name = name
        table.insert(created, child)
        child.Parent = parent
      end
      parent = child
    end
    local target = parent:FindFirstChild(item.nom)
    if target ~= entry.target then error("Cible modifiee pendant l'insertion : lot interrompu.") end
    if not target then
      target = Instance.new(item.type)
      target.Name = item.nom
      table.insert(created, target)
    end
    editor:UpdateSourceAsync(target, function(current)
      if entry.target and current ~= entry.old then error("Source modifiee pendant l'insertion : lot interrompu.") end
      return item.code
    end)
    if entry.target then table.insert(changed, entry) end
    target.Parent = parent
    table.insert(targets, target)
  end
end)
if not ok then
  local rollbackErrors = {}
  for i = #changed, 1, -1 do
    local entry = changed[i]
    local restored, restoreError = pcall(function()
      editor:UpdateSourceAsync(entry.target, function(current)
        if current ~= entry.item.code then error("Source changee pendant le retour arriere.") end
        return entry.old
      end)
    end)
    if not restored then table.insert(rollbackErrors, tostring(restoreError)) end
  end
  for i = #created, 1, -1 do
    local removed, removeError = pcall(function() created[i]:Destroy() end)
    if not removed then table.insert(rollbackErrors, tostring(removeError)) end
  end
  if recording then
    pcall(function() history:FinishRecording(recording, #rollbackErrors == 0 and Enum.FinishRecordingOperation.Cancel or Enum.FinishRecordingOperation.Commit) end)
  else
    pcall(function() history:SetWaypoint("Luna AI : rollback insertion groupee") end)
  end
  return fail({ succes = false, erreur = tostring(err), retourArriere = #rollbackErrors == 0, erreursRetour = rollbackErrors })
end
if recording then
  pcall(function() history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end)
else
  pcall(function() history:SetWaypoint("Luna AI : insertion groupee") end)
end
local paths = {}
for _, target in ipairs(targets) do table.insert(paths, target:GetFullName()) end
game:GetService("Selection"):Set(targets)
print("[Luna AI] " .. tostring(#targets) .. " scripts inseres en un lot")
return HttpService:JSONEncode({ succes = true, inseres = #targets, chemins = paths, message = "Insertion groupee terminee ; Ctrl+Z pour annuler le lot." })
`.trim();
}

export function buildCreateObjectsScript(payload: Record<string, unknown>): string {
  return `
${LUAU_PRELUDE}
local data = ${luauJson(payload)}
local objets = data.objets or {}
local function fail(result) return HttpService:JSONEncode(result) end
if RunService:IsRunning() then return fail({ succes = false, erreur = "Arrete le playtest avant la creation d'objets." }) end
if type(objets) ~= "table" or #objets < 1 or #objets > 200 then return fail({ succes = false, erreur = "Lot d'objets invalide." }) end
local dossier = type(data.dossier) == "string" and data.dossier or "Workspace/LunaBuild"
local function ensureFolderPath(path)
  local segments = string.split(path, "/")
  if not roots[segments[1]] then return nil end
  local target = game:FindFirstChild(segments[1])
  for i = 2, #segments do
    if segments[i] == "" or segments[i] == "." or segments[i] == ".." then return nil end
    local child = target and target:FindFirstChild(segments[i])
    if not child then
      child = Instance.new("Folder")
      child.Name = segments[i]
      child.Parent = target
    end
    target = child
  end
  return target
end
local history = game:GetService("ChangeHistoryService")
local recording = nil
pcall(function() recording = history:TryBeginRecording("Luna AI : creation d'objets") end)
local created, rollbackErrors = {}, {}
local ok, err = pcall(function()
  local root = ensureFolderPath(dossier)
  if not root then error("Dossier Luna invalide.") end
  local models = {}
  for _, spec in ipairs(objets) do
    local parent = spec.parent and resolvePath(spec.parent) or root
    if spec.modele and spec.modele ~= "" then
      local model = models[spec.modele] or parent:FindFirstChild(spec.modele)
      if not model then
        model = Instance.new("Model")
        model.Name = spec.modele
        model.Parent = parent
        table.insert(created, model)
      end
      models[spec.modele] = model
      parent = model
    end
    local object = Instance.new(spec.classe)
    object.Name = spec.nom
    local position = spec.position or { 0, 0, 0 }
    local rotation = spec.rotation or { 0, 0, 0 }
    local color = spec.couleur or { 180, 180, 180 }
    local rad = math.pi / 180
    if object:IsA("BasePart") then
      local size = spec.taille or { 4, 4, 4 }
      object.Size = Vector3.new(size[1], size[2], size[3])
      object.CFrame = CFrame.new(position[1], position[2], position[3]) * CFrame.fromEulerAnglesXYZ(rotation[1] * rad, rotation[2] * rad, rotation[3] * rad)
      object.Color = Color3.fromRGB(color[1], color[2], color[3])
      object.Anchored = spec.ancre ~= false
      object.CanCollide = spec.canCollide ~= false
      object.Transparency = spec.transparence or 0
      object.Material = Enum.Material[spec.materiau or "Plastic"]
      if object:IsA("Part") then
        local shape = spec.forme or "Block"
        object.Shape = shape == "Ball" and Enum.PartType.Ball or shape == "Cylinder" and Enum.PartType.Cylinder or Enum.PartType.Block
      end
    elseif object:IsA("ParticleEmitter") then
      object.Rate = spec.rate or 25
      object.Lifetime = NumberRange.new(spec.lifetime or 0.8)
      object.Speed = NumberRange.new(spec.speed or 8)
      object.SpreadAngle = Vector2.new(spec.spreadAngle or 25, spec.spreadAngle or 25)
      object.Color = ColorSequence.new(Color3.fromRGB(color[1], color[2], color[3]))
      object.LightEmission = 0.35
    elseif object:IsA("PointLight") then
      object.Brightness = spec.brightness or 2
      object.Range = spec.range or 16
      object.Color = Color3.fromRGB(color[1], color[2], color[3])
    elseif object:IsA("Sound") then
      object.SoundId = spec.soundId or ""
      object.Volume = spec.volume or 0.5
      object.PlaybackSpeed = spec.playbackSpeed or 1
      object.Looped = false
    end
    object.Parent = parent
    table.insert(created, object)
  end
end)
if not ok then
  for _, object in ipairs(created) do pcall(function() object:Destroy() end) end
  if recording then
    pcall(function() history:FinishRecording(recording, Enum.FinishRecordingOperation.Cancel) end)
  else
    pcall(function() history:SetWaypoint("Luna AI : rollback creation") end)
  end
  return fail({ succes = false, erreur = tostring(err), retourArriere = #rollbackErrors == 0, erreursRetour = rollbackErrors })
end
if recording then
  pcall(function() history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end)
else
  pcall(function() history:SetWaypoint("Luna AI : creation d'objets") end)
end
local paths = {}
for _, object in ipairs(created) do table.insert(paths, (object:GetFullName():gsub("%.", "/"))) end
return HttpService:JSONEncode({ succes = true, crees = #created, chemins = paths, message = "Objets crees en un lot ; Ctrl+Z pour annuler." })
`.trim();
}

function pythonData(value: unknown): string {
  return JSON.stringify(JSON.stringify(value));
}

const BLENDER_SCRIPT_FOOTER = `
print(${JSON.stringify(BLENDER_RESULT_MARKER)} + json.dumps(result, ensure_ascii=False, default=str))
result
`.trim();

const BLENDER_OBJECT_MODE = `    if bpy.context.object is not None and bpy.context.object.mode != "OBJECT":
        try:
            bpy.ops.object.mode_set(mode="OBJECT")
        except Exception:
            pass`;

/**
 * Script Blender généré à partir d'un schéma Zod validé. Aucune donnée libre
 * n'est concaténée dans le code : le JSON est relu via `json.loads` dans un
 * littéral de chaîne échappé.
 */
export function buildBlenderObjectsScript(payload: Record<string, unknown>): string {
  return `
import bpy, json, math
data = json.loads(${pythonData(payload)})
result = {}
try:
${BLENDER_OBJECT_MODE}
    scene = bpy.context.scene
    coll_name = data.get("collection") or "LunaBuild"
    collection = bpy.data.collections.get(coll_name)
    if collection is None:
        collection = bpy.data.collections.new(coll_name)
        scene.collection.children.link(collection)
    def srgb(channel):
        return max(0.0, min(1.0, float(channel) / 255.0)) ** 2.2
    def apply_material(obj, spec, rgb):
        mat_name = spec.get("materiau") or (obj.name + "_Matiere")
        mat = bpy.data.materials.get(mat_name)
        if mat is None:
            mat = bpy.data.materials.new(mat_name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.node_tree else None
        color = (srgb(rgb[0]), srgb(rgb[1]), srgb(rgb[2]), 1.0)
        if bsdf is not None:
            if "Base Color" in bsdf.inputs:
                bsdf.inputs["Base Color"].default_value = color
            if spec.get("metallic") is not None and "Metallic" in bsdf.inputs:
                bsdf.inputs["Metallic"].default_value = float(spec["metallic"])
            if spec.get("roughness") is not None and "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = float(spec["roughness"])
            emission = spec.get("emission")
            if emission is not None and float(emission) > 0:
                for key in ("Emission Color", "Emission"):
                    if key in bsdf.inputs:
                        bsdf.inputs[key].default_value = color
                        break
                if "Emission Strength" in bsdf.inputs:
                    bsdf.inputs["Emission Strength"].default_value = float(emission)
        mat.diffuse_color = color
        if obj.data is not None and hasattr(obj.data, "materials"):
            obj.data.materials.append(mat)
    def link_object(obj):
        for coll in list(obj.users_collection):
            coll.objects.unlink(obj)
        collection.objects.link(obj)
    created = []
    for spec in data.get("objets", []):
        name = str(spec.get("nom") or "Objet")
        kind = str(spec.get("type") or "cube")
        pos = spec.get("position") or [0.0, 0.0, 0.0]
        rot = spec.get("rotation") or [0.0, 0.0, 0.0]
        dims = spec.get("dimensions")
        rgb = spec.get("couleur") or [180, 180, 180]
        segments = int(spec.get("segments") or 32)
        radians = [math.radians(float(value)) for value in rot]
        obj = None
        if kind == "cube":
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=pos)
            obj = bpy.context.active_object
        elif kind == "sphere":
            bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=max(4, min(64, segments // 2)), radius=0.5, location=pos)
            obj = bpy.context.active_object
        elif kind == "ico_sphere":
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.5, location=pos)
            obj = bpy.context.active_object
        elif kind == "cylinder":
            bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=0.5, depth=1.0, location=pos)
            obj = bpy.context.active_object
        elif kind == "cone":
            bpy.ops.mesh.primitive_cone_add(vertices=segments, radius1=0.5, radius2=0.0, depth=1.0, location=pos)
            obj = bpy.context.active_object
        elif kind == "torus":
            bpy.ops.mesh.primitive_torus_add(major_radius=0.5, minor_radius=0.18, major_segments=segments, minor_segments=max(8, min(32, segments // 2)), location=pos)
            obj = bpy.context.active_object
        elif kind == "plane":
            bpy.ops.mesh.primitive_plane_add(size=1.0, location=pos)
            obj = bpy.context.active_object
        elif kind == "monkey":
            bpy.ops.mesh.primitive_monkey_add(size=1.0, location=pos)
            obj = bpy.context.active_object
        elif kind == "empty":
            obj = bpy.data.objects.new(name, None)
        elif kind in ("point_light", "sun_light", "area_light"):
            light_type = {"point_light": "POINT", "sun_light": "SUN", "area_light": "AREA"}[kind]
            light = bpy.data.lights.new(name, light_type)
            light.energy = float(spec.get("energie") or (3.0 if light_type == "SUN" else 1000.0))
            light.color = (srgb(rgb[0]), srgb(rgb[1]), srgb(rgb[2]))
            if light_type == "AREA" and hasattr(light, "size"):
                light.size = 2.0
            obj = bpy.data.objects.new(name, light)
        elif kind == "camera":
            camera = bpy.data.cameras.new(name)
            camera.lens = float(spec.get("focale") or 50.0)
            obj = bpy.data.objects.new(name, camera)
        else:
            raise ValueError("Type d'objet Blender inconnu : " + kind)
        if obj is None:
            raise RuntimeError("Creation impossible pour " + name)
        obj.name = name
        link_object(obj)
        obj.location = pos
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = radians
        if dims is not None and kind not in ("empty", "point_light", "sun_light", "area_light", "camera") and hasattr(obj, "dimensions"):
            obj.dimensions = dims
        if kind not in ("empty", "point_light", "sun_light", "area_light", "camera"):
            apply_material(obj, spec, rgb)
        created.append(obj.name)
    bpy.context.view_layer.update()
    result = {"succes": True, "crees": created, "collection": collection.name, "nombre": len(created)}
except Exception as exc:
    result = {"succes": False, "erreur": str(exc)}
${BLENDER_SCRIPT_FOOTER}
`.trim();
}

export function buildBlenderInspectScript(name: string): string {
  return `
import bpy, json, math
nom = json.loads(${pythonData(name)})
result = {}
try:
    obj = bpy.data.objects.get(nom)
    if obj is None:
        result = {"succes": False, "erreur": "Objet Blender introuvable : " + str(nom)}
    else:
        def visible():
            try:
                return bool(obj.visible_get())
            except Exception:
                return not obj.hide_get()
        details = {
            "nom": obj.name,
            "type": obj.type,
            "position": [round(float(v), 4) for v in obj.matrix_world.translation],
            "rotation_deg": [round(math.degrees(float(v)), 2) for v in obj.rotation_euler],
            "echelle": [round(float(v), 4) for v in obj.scale],
            "dimensions": [round(float(v), 4) for v in obj.dimensions],
            "parent": obj.parent.name if obj.parent else None,
            "enfants": [child.name for child in obj.children][:50],
            "collections": [coll.name for coll in obj.users_collection],
            "visible": visible(),
            "cache_render": bool(obj.hide_render),
            "materiaux": [mat.name for mat in obj.data.materials if mat] if getattr(obj.data, "materials", None) else [],
            "modificateurs": [{"nom": mod.name, "type": mod.type, "actif": bool(mod.show_viewport)} for mod in obj.modifiers][:30],
            "contraintes": [{"nom": item.name, "type": item.type} for item in obj.constraints][:30],
        }
        if obj.type == "LIGHT" and obj.data is not None:
            details["lumiere"] = {
                "type": obj.data.type,
                "energie": round(float(obj.data.energy), 3),
                "couleur": [round(float(v), 3) for v in obj.data.color],
            }
        if obj.type == "CAMERA" and obj.data is not None:
            details["camera"] = {"focale": round(float(obj.data.lens), 2), "capteur": obj.data.sensor_fit}
        if obj.type == "MESH" and obj.data is not None:
            details["maillage"] = {"sommets": len(obj.data.vertices), "faces": len(obj.data.polygons)}
        result = {"succes": True, "objet": details}
except Exception as exc:
    result = {"succes": False, "erreur": str(exc)}
${BLENDER_SCRIPT_FOOTER}
`.trim();
}

export function buildBlenderSceneScript(
  options: { requete?: string; limite?: number } = {},
): string {
  return `
import bpy, json
options = json.loads(${pythonData(options)})
result = {}
try:
    query = str(options.get("requete") or "").lower()
    limit = max(1, min(200, int(options.get("limite") or 60)))
    scene = bpy.context.scene
    objects = []
    for obj in bpy.data.objects:
        if query and query not in obj.name.lower():
            continue
        objects.append({
            "nom": obj.name,
            "type": obj.type,
            "position": [round(float(v), 3) for v in obj.matrix_world.translation],
            "dimensions": [round(float(v), 3) for v in obj.dimensions],
            "collections": [coll.name for coll in obj.users_collection],
        })
        if len(objects) >= limit:
            break
    result = {
        "succes": True,
        "scene": scene.name,
        "total": len(bpy.data.objects),
        "affiches": len(objects),
        "objets": objects,
    }
except Exception as exc:
    result = {"succes": False, "erreur": str(exc)}
${BLENDER_SCRIPT_FOOTER}
`.trim();
}

export class DesktopStudioBridge {
  private state: DesktopBridgeState = INITIAL_STATE;
  private listeners = new Set<(state: DesktopBridgeState) => void>();
  private running = false;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pairingCode: string | null = null;
  private connectionFetchedAt = 0;
  private studio: StudioTarget | null = null;
  private studioFetchedAt = 0;
  private pendingLogs: Array<{ level: string; message: string }> = [];
  private lastConsoleLines: string[] = [];
  private lastConsoleAt = 0;
  private inFlight = new Set<string>();
  private outcomes = new Map<string, CommandOutcome>();
  private mutationBusy = false;
  private blenderMutationBusy = false;
  private review: ReviewEntry | null = null;
  private blender: BlenderSnapshot | null = null;
  private blenderFetchedAt = 0;
  private blenderFailureAt = 0;
  private studioFailureAt = 0;

  getState(): DesktopBridgeState {
    return this.state;
  }

  subscribe(listener: (state: DesktopBridgeState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<DesktopBridgeState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const generation = ++this.generation;
    this.emit({ phase: "starting", error: null });
    void this.tick(generation);
  }

  stop() {
    if (!this.running && this.state.phase === "inactive") return;
    this.running = false;
    this.generation += 1;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.review) {
      const current = this.review;
      this.review = null;
      clearTimeout(current.timer);
      current.resolve(false);
    }
    this.emit({ phase: "inactive", review: null });
  }

  approveReview(commandId: string) {
    const current = this.review;
    if (!current || current.commandId !== commandId) return;
    clearTimeout(current.timer);
    this.review = null;
    this.emit({ review: null });
    current.resolve(true);
  }

  refuseReview(commandId: string) {
    const current = this.review;
    if (!current || current.commandId !== commandId) return;
    clearTimeout(current.timer);
    this.review = null;
    this.emit({ review: null });
    current.resolve(false);
  }

  private scheduleNext(generation: number, delay: number) {
    if (!this.running || generation !== this.generation) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick(generation);
    }, delay);
  }

  private async tick(generation: number) {
    if (!this.running || generation !== this.generation) return;
    let delay = POLL_INTERVAL_MS;
    try {
      const status = await this.ensureConnection();
      if (!this.running || generation !== this.generation) return;
      if (!status.pairingCode) {
        this.emit({
          phase: "error",
          error:
            "Aucun code de jumelage actif. Ouvre Chat Luna > Roblox Studio pour en générer un.",
        });
        this.scheduleNext(generation, 5_000);
        return;
      }
      const [studio, blender] = await Promise.all([this.ensureStudio(), this.ensureBlender()]);
      if (!this.running || generation !== this.generation) return;
      if (!studio && !blender) {
        this.emit({
          phase: "connecting",
          error:
            "Ni Roblox Studio ni Blender ne sont joignables via MCP. Ouvre un lieu avec Studio as MCP server ou active l'add-on Blender MCP.",
        });
        this.scheduleNext(generation, 3_000);
        return;
      }
      await this.poll(status.pairingCode, studio, blender, generation);
    } catch (error) {
      if (!this.running || generation !== this.generation) return;
      if (error instanceof UnauthorizedError) {
        this.emit({
          phase: "unauthorized",
          error: "Connecte-toi à Luna pour relier Luna Desktop à Studio.",
        });
        delay = 8_000;
      } else if (error instanceof ConflictError) {
        this.emit({ phase: "error", error: error.message });
        delay = 5_000;
      } else {
        this.emit({
          phase: this.state.phase === "online" ? "connecting" : "error",
          error: normalizeDesktopError(error),
        });
        delay = 3_000;
      }
    }
    this.scheduleNext(generation, delay);
  }

  private async ensureConnection(): Promise<ConnectionStatus> {
    const now = Date.now();
    if (this.pairingCode && now - this.connectionFetchedAt < CONNECTION_REFRESH_MS) {
      return {
        configured: true,
        pairingCode: this.pairingCode,
        connected: this.state.phase === "online",
        placeName: this.state.placeName,
        placeId: this.state.placeId,
        lastSeenAt: null,
      };
    }
    const response = await apiFetch("/api/studio/connection");
    if (response.status === 401) throw new UnauthorizedError("Session expirée.");
    if (!response.ok) throw new Error(`Serveur Luna indisponible (HTTP ${response.status}).`);
    const status = (await response.json()) as ConnectionStatus;
    this.pairingCode = status.pairingCode;
    this.connectionFetchedAt = Date.now();
    this.emit({ pairingCode: status.pairingCode });
    return status;
  }

  private async ensureStudio(force = false): Promise<StudioTarget | null> {
    const now = Date.now();
    if (!force && this.studio && now - this.studioFetchedAt < STUDIO_REFRESH_MS) {
      return this.studio;
    }
    try {
      const result = await callStudioTool("list_roblox_studios", {}, 10_000);
      if (result.isError)
        throw new Error(result.text || "Studio MCP a refusé la liste des studios.");
      const parsed = parseJsonFromTool<{ studios?: Array<Record<string, unknown>> }>(result.text);
      const entries = Array.isArray(parsed.studios) ? parsed.studios : [];
      const chosen = entries.find((entry) => entry.mode === "Edit") ?? entries[0];
      if (!chosen || typeof chosen.id !== "string") {
        this.studio = null;
        this.studioFailureAt = Date.now();
        if (this.state.studioConnected) this.emit({ studioConnected: false });
        return null;
      }
      const rawName = typeof chosen.name === "string" ? chosen.name : "";
      const placeName = rawName.replace(/\s*\(placeId:.*$/i, "").trim() || null;
      const placeId = typeof chosen.placeId === "number" ? chosen.placeId : null;
      const mode = typeof chosen.mode === "string" ? chosen.mode : null;
      this.studio = { id: chosen.id, mode, placeName, placeId };
      this.studioFetchedAt = Date.now();
      this.studioFailureAt = 0;
      this.emit({ studioId: chosen.id, studioMode: mode, studioConnected: true });
      return this.studio;
    } catch {
      this.studio = null;
      this.studioFailureAt = Date.now();
      if (this.state.studioConnected) this.emit({ studioConnected: false });
      return null;
    }
  }

  private async ensureBlender(force = false): Promise<BlenderSnapshot | null> {
    const now = Date.now();
    if (!force && this.blender && now - this.blenderFetchedAt < BLENDER_REFRESH_MS) {
      return this.blender;
    }
    if (
      !force &&
      !this.blender &&
      this.blenderFailureAt > 0 &&
      now - this.blenderFailureAt < BLENDER_FAILURE_REFRESH_MS
    ) {
      return null;
    }
    try {
      const snapshot = await probeBlender();
      if (!snapshot.connected)
        throw new Error("Le serveur MCP Blender n'a pas répondu comme prévu.");
      this.blender = snapshot;
      this.blenderFetchedAt = Date.now();
      this.blenderFailureAt = 0;
      this.emit({
        blenderConnected: true,
        blenderServerName: snapshot.serverName,
        blenderServerVersion: snapshot.serverVersion,
        blenderToolCount: snapshot.tools.length,
        blenderError: null,
      });
      return snapshot;
    } catch (error) {
      this.blender = null;
      this.blenderFailureAt = Date.now();
      this.emit({
        blenderConnected: false,
        blenderServerName: null,
        blenderServerVersion: null,
        blenderToolCount: 0,
        blenderError: normalizeDesktopError(error),
      });
      return null;
    }
  }

  private async poll(
    pairingCode: string,
    studio: StudioTarget | null,
    blender: BlenderSnapshot | null,
    generation: number,
  ) {
    if (studio && Date.now() - this.lastConsoleAt >= CONSOLE_INTERVAL_MS) {
      this.lastConsoleAt = Date.now();
      try {
        await this.captureConsoleLogs(studio.id);
      } catch {
        // La console est facultative : le heartbeat ne doit pas échouer.
      }
    }
    if (!this.running || generation !== this.generation) return;

    const logs = this.pendingLogs.slice(-MAX_LOGS_PER_POLL);
    const body: Record<string, unknown> = {
      pairingCode,
      placeName: studio?.placeName ?? (blender ? `Blender (${blender.serverName})` : null),
      placeId: studio?.placeId ?? undefined,
      studioVersion: formatDesktopVersion(Boolean(studio), Boolean(blender)),
    };
    if (logs.length > 0) body.logs = logs;

    const response = await fetch("/api/public/poll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 404) {
      this.pairingCode = null;
      this.connectionFetchedAt = 0;
      this.emit({ phase: "connecting", error: "Code de jumelage obsolète : actualisation…" });
      return;
    }
    if (response.status === 409) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new ConflictError(
        data?.error ?? "Conflit de contrôleur Studio : un autre pont pilote déjà ce code.",
      );
    }
    if (!response.ok) throw new Error(`Polling Luna impossible (HTTP ${response.status}).`);
    const data = (await response.json()) as {
      ok?: boolean;
      error?: string;
      commands?: CommandPayload[];
    };
    if (!data.ok) throw new Error(data.error ?? "Le serveur Luna a refusé le polling.");

    if (logs.length > 0) {
      this.pendingLogs.splice(0, logs.length);
      this.emit({ logsSent: this.state.logsSent + logs.length });
    }
    const onlinePatch: Partial<DesktopBridgeState> = {
      phase: "online",
      error: null,
      pairingCode,
      placeName: studio?.placeName ?? null,
      placeId: studio?.placeId ?? null,
      lastHeartbeatAt: Date.now(),
    };
    this.emit(onlinePatch);

    const commands = Array.isArray(data.commands) ? data.commands : [];
    for (const command of commands) {
      if (!command || typeof command.id !== "string" || typeof command.type !== "string") continue;
      if (this.inFlight.has(command.id)) continue;
      this.inFlight.add(command.id);
      void this.processCommand(pairingCode, command);
    }
  }

  private async captureConsoleLogs(studioId: string) {
    const result = await callStudioTool("get_console_output", { studio_id: studioId }, 8_000);
    if (result.isError) return;
    const lines = result.text
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0);
    if (lines.length === 0) return;
    const previous = this.lastConsoleLines;
    let fresh: string[];
    if (previous.length === 0) {
      fresh = lines.slice(-25);
    } else if (compareLines(previous, lines)) {
      fresh = [];
    } else {
      const overlap = findLineOverlap(previous, lines);
      fresh = overlap > 0 ? lines.slice(overlap) : lines.slice(-25);
    }
    this.lastConsoleLines = lines.slice(-500);
    if (fresh.length === 0) return;
    for (const line of fresh) {
      const message = line.trim();
      if (!message) continue;
      const lower = message.toLowerCase();
      const level = /error|erreur|failed|échec|exception/.test(lower)
        ? "Error"
        : /warn/.test(lower)
          ? "Warning"
          : "Info";
      this.pendingLogs.push({ level, message: message.slice(0, 1900) });
    }
    if (this.pendingLogs.length > 240) this.pendingLogs = this.pendingLogs.slice(-240);
  }

  private async processCommand(pairingCode: string, command: CommandPayload) {
    try {
      const existing = this.outcomes.get(command.id);
      const outcome = existing ?? (await this.runCommand(command));
      if (!existing) {
        this.outcomes.set(command.id, outcome);
        while (this.outcomes.size > MAX_RESULT_CACHE) {
          const oldest = this.outcomes.keys().next().value;
          if (typeof oldest !== "string") break;
          this.outcomes.delete(oldest);
        }
        this.emit({
          executedCount: this.state.executedCount + 1,
          lastCommandAt: Date.now(),
        });
      }
      await this.postResult(pairingCode, command.id, outcome);
    } catch (error) {
      const outcome: CommandOutcome = {
        ok: false,
        error: normalizeDesktopError(error),
      };
      this.outcomes.set(command.id, outcome);
      await this.postResult(pairingCode, command.id, outcome).catch(() => undefined);
    } finally {
      this.inFlight.delete(command.id);
    }
  }

  private async postResult(pairingCode: string, commandId: string, outcome: CommandOutcome) {
    const response = await fetch("/api/public/result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pairingCode,
        commandId,
        ok: outcome.ok,
        result: outcome.result,
        erreur: outcome.error,
      }),
    });
    if (response.status === 404) {
      // Commande ou connexion disparue côté serveur : rien à rejouer.
      this.outcomes.delete(commandId);
      return;
    }
    if (!response.ok) {
      throw new Error(`Envoi du résultat refusé (HTTP ${response.status}).`);
    }
  }

  private toolFailure(message: string): CommandOutcome {
    return { ok: true, result: { succes: false, erreur: message } };
  }

  private async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<DesktopStudioToolResult> {
    return callStudioTool(name, { datamodel_type: "Edit", ...args }, timeoutMs);
  }

  private async runCommand(command: CommandPayload): Promise<CommandOutcome> {
    const payload = command.payload ?? {};
    const expiresAt = typeof payload.expiresAt === "number" ? payload.expiresAt : null;
    if (expiresAt !== null && Date.now() / 1_000 >= expiresAt) {
      return this.toolFailure("Commande expiree : rien execute.");
    }
    const mutating =
      command.type === "insert_script" ||
      command.type === "insert_scripts" ||
      command.type === "multi_edit" ||
      command.type === "execute_luau" ||
      command.type === "create_objects";
    const blenderMutating =
      command.type === "blender_creer_objets" ||
      command.type === "blender_outil" ||
      command.type === "blender_executer_python";
    if (mutating && this.mutationBusy) {
      return this.toolFailure("Une modification Studio est deja en cours.");
    }
    if (blenderMutating && this.blenderMutationBusy) {
      return this.toolFailure("Une modification Blender est deja en cours.");
    }
    if (mutating) this.mutationBusy = true;
    if (blenderMutating) this.blenderMutationBusy = true;
    try {
      return await this.dispatch(command, payload);
    } finally {
      if (mutating) this.mutationBusy = false;
      if (blenderMutating) this.blenderMutationBusy = false;
    }
  }

  private async dispatch(
    command: CommandPayload,
    payload: Record<string, unknown>,
  ): Promise<CommandOutcome> {
    switch (command.type) {
      case "playtest_start":
      case "playtest_stop":
        return this.runPlaytest(command.type === "playtest_start");
      case "get_info":
        return this.runGetInfo();
      case "get_hierarchy":
        return this.runHierarchy();
      case "read_script":
        return this.runReadScript(payload);
      case "get_selection":
        return this.runSelection();
      case "multi_edit":
        return this.runInternalLuau(buildMultiEditScript(payload.edits), "multi-edit");
      case "insert_script":
        return this.runInternalLuau(buildInsertScriptScript(payload), "insertion");
      case "insert_scripts":
        return this.runInternalLuau(buildInsertScriptsScript(payload.scripts), "insertion groupee");
      case "create_objects":
        return this.runInternalLuau(buildCreateObjectsScript(payload), "creation d'objets");
      case "execute_luau":
        return this.runUserLuau(command.id, payload);
      case "blender_statut":
        return this.runBlenderStatus();
      case "blender_scene":
        return this.runBlenderScene(payload);
      case "blender_inspecter":
        return this.runBlenderInspect(payload);
      case "blender_lister_outils":
        return this.runBlenderTools();
      case "blender_creer_objets":
        return this.runBlenderCreateObjects(payload);
      case "blender_outil":
        return this.runBlenderGenericTool(payload);
      case "blender_executer_python":
        return this.runBlenderPython(command.id, payload);
      case "screen_capture":
        return this.runScreenCapture(payload);
      default:
        return this.toolFailure(`Commande inconnue : ${command.type}`);
    }
  }

  private async runScreenCapture(payload: Record<string, unknown>): Promise<CommandOutcome> {
    const cible =
      payload.cible === "studio" ? "studio" : payload.cible === "ecran" ? "ecran" : "jeu";
    const invoke = getDesktopInvoke();
    if (!invoke) return { ok: false, error: "API Luna Desktop indisponible." };
    try {
      const shot = await invoke<{
        mimeType?: string;
        dataUrl?: string;
        width?: number;
        height?: number;
        source?: string;
      }>("screen_capture", { cible });
      if (!shot || typeof shot.dataUrl !== "string" || !shot.dataUrl) {
        return this.toolFailure("Capture d'écran vide.");
      }
      return {
        ok: true,
        result: {
          succes: true,
          mimeType: typeof shot.mimeType === "string" ? shot.mimeType : "image/png",
          dataUrl: shot.dataUrl,
          width: typeof shot.width === "number" ? shot.width : 0,
          height: typeof shot.height === "number" ? shot.height : 0,
          source:
            typeof shot.source === "string" && shot.source
              ? shot.source
              : cible === "studio"
                ? "Fenêtre Roblox Studio"
                : cible === "ecran"
                  ? "Écran principal"
                  : "Fenêtre de jeu Roblox",
        },
      };
    } catch (error) {
      return this.toolFailure(
        normalizeDesktopError(error) || "Capture d'écran impossible.",
      );
    }
  }

  private async runPlaytest(start: boolean): Promise<CommandOutcome> {
    const studio = await this.ensureStudio(true);
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    const result = await callStudioTool(
      "start_stop_play",
      { is_start: start, studio_id: studio.id },
      25_000,
    );
    if (result.isError) return this.toolFailure(result.text || "Playtest refuse.");
    return {
      ok: true,
      result: {
        succes: true,
        message: start ? "Playtest demarre dans Studio." : "Playtest arrete.",
      },
    };
  }

  private async runGetInfo(): Promise<CommandOutcome> {
    const studio = await this.ensureStudio(true);
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    try {
      const result = await callStudioTool(
        "execute_luau",
        {
          datamodel_type: "Edit",
          studio_id: studio.id,
          timeout: 8,
          code: 'return game:GetService("HttpService"):JSONEncode({ name = game.Name, placeId = game.PlaceId })',
        },
        15_000,
      );
      if (!result.isError) {
        const info = parseJsonFromTool<{ name?: string; placeId?: number }>(result.text);
        return {
          ok: true,
          result: {
            succes: true,
            lieu: info.name ?? studio.placeName ?? "Place",
            placeId: typeof info.placeId === "number" ? info.placeId : studio.placeId,
          },
        };
      }
    } catch {
      // Repli sur les métadonnées du studio listé.
    }
    return {
      ok: true,
      result: { succes: true, lieu: studio.placeName ?? "Place", placeId: studio.placeId },
    };
  }

  private async runHierarchy(): Promise<CommandOutcome> {
    const studio = await this.ensureStudio();
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    const lines: string[] = [];
    const MAX_LINES = 420;

    for (const service of SERVICES) {
      if (lines.length >= MAX_LINES) break;
      let nodes: Array<{ name?: string; className?: string; fullPath?: string }> = [];
      try {
        const result = await this.callTool(
          "search_game_tree",
          { studio_id: studio.id, path: service, max_depth: 4, head_limit: 500 },
          15_000,
        );
        if (result.isError) continue;
        nodes = parseJsonFromTool(result.text);
      } catch {
        continue;
      }
      if (!Array.isArray(nodes) || nodes.length === 0) continue;
      const root = nodes.find((node) => node.fullPath === service) ?? nodes[0];
      const serviceName = typeof root?.name === "string" ? root.name : service;
      const serviceClass = typeof root?.className === "string" ? root.className : service;
      lines.push(`${serviceName} [${serviceClass}]`);

      const children = new Map<
        string,
        Array<{ name: string; className: string; fullPath: string }>
      >();
      for (const node of nodes) {
        if (!node || typeof node.fullPath !== "string" || typeof node.name !== "string") continue;
        if (node.fullPath === service) continue;
        const className = typeof node.className === "string" ? node.className : "Instance";
        const suffix = `.${node.name}`;
        const parentPath = node.fullPath.endsWith(suffix)
          ? node.fullPath.slice(0, -suffix.length)
          : node.fullPath.slice(0, Math.max(0, node.fullPath.lastIndexOf(".")));
        const entry = { name: node.name, className, fullPath: node.fullPath };
        const list = children.get(parentPath) ?? [];
        list.push(entry);
        children.set(parentPath, list);
      }

      const walk = (parentPath: string, depth: number) => {
        if (depth > 4 || lines.length >= MAX_LINES) return;
        for (const child of children.get(parentPath) ?? []) {
          if (lines.length >= MAX_LINES) return;
          lines.push(`${"  ".repeat(depth)}${child.name} [${child.className}]`);
          walk(child.fullPath, depth + 1);
        }
      };
      walk(service, 1);
      lines.push("");
    }

    return {
      ok: true,
      result: {
        succes: true,
        lieu: studio.placeName ?? "Place",
        arbre: lines.join("\n"),
      },
    };
  }

  private async runReadScript(payload: Record<string, unknown>): Promise<CommandOutcome> {
    const chemin = typeof payload.chemin === "string" ? payload.chemin.trim() : "";
    if (!chemin) return this.toolFailure("Chemin manquant.");
    const studio = await this.ensureStudio();
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    const targetFile = `game.${chemin.replaceAll("/", ".")}`;
    const result = await this.callTool(
      "script_read",
      {
        studio_id: studio.id,
        target_file: targetFile,
        should_read_entire_file: true,
      },
      20_000,
    );
    if (result.isError) return this.toolFailure(result.text || "Lecture impossible.");
    const code = stripScriptLineNumbers(result.text);
    if (code.length > 30_000) {
      return this.toolFailure("Script trop long : limite de lecture 30000 caracteres.");
    }
    let type = "Script";
    try {
      const inspected = await this.callTool(
        "inspect_instance",
        { studio_id: studio.id, path: targetFile },
        10_000,
      );
      if (!inspected.isError) {
        const info = parseJsonFromTool<{ className?: string }>(inspected.text);
        if (typeof info.className === "string" && info.className) type = info.className;
      }
    } catch {
      // Le type exact n'est pas indispensable à la lecture du code.
    }
    return {
      ok: true,
      result: { succes: true, chemin, type, code },
    };
  }

  private async runSelection(): Promise<CommandOutcome> {
    const studio = await this.ensureStudio();
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    const result = await callStudioTool(
      "execute_luau",
      {
        datamodel_type: "Edit",
        studio_id: studio.id,
        timeout: 8,
        code: buildSelectionScript(),
      },
      20_000,
    );
    if (result.isError)
      return this.toolFailure(result.text || "Lecture de la selection impossible.");
    const selection = parseJsonFromTool<Array<{ chemin: string; nom: string; type: string }>>(
      result.text,
    );
    return {
      ok: true,
      result: { succes: true, selection },
    };
  }

  private async runInternalLuau(script: string, label: string): Promise<CommandOutcome> {
    const studio = await this.ensureStudio();
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    const result = await callStudioTool(
      "execute_luau",
      {
        datamodel_type: "Edit",
        studio_id: studio.id,
        timeout: 20,
        code: script,
      },
      35_000,
    );
    if (result.isError) {
      return this.toolFailure(result.text || `Echec ${label} dans Studio.`);
    }
    try {
      const parsed = parseJsonFromTool<Record<string, unknown>>(result.text);
      return { ok: true, result: parsed };
    } catch {
      return this.toolFailure(result.text || `Reponse Studio invalide (${label}).`);
    }
  }

  private async runUserLuau(
    commandId: string,
    payload: Record<string, unknown>,
  ): Promise<CommandOutcome> {
    const code = typeof payload.code === "string" ? payload.code : "";
    if (!code || code.length > 20_000) return this.toolFailure("Code Luau invalide.");
    const expiresAt =
      typeof payload.expiresAt === "number" && Number.isFinite(payload.expiresAt)
        ? payload.expiresAt
        : 0;
    if (!expiresAt || Date.now() / 1_000 >= expiresAt - 5) {
      return this.toolFailure("Commande expiree : rien execute.");
    }
    const receipts = readReceipts(RECEIPT_KEY);
    if (receipts[commandId]) {
      return this.toolFailure(
        "Commande deja tentee : aucun nouvel effet execute. Verifie le lieu avant de relancer.",
      );
    }
    if (this.review) {
      return this.toolFailure("Une confirmation Studio est deja ouverte.");
    }
    const deadline = Math.min(Date.now() + REVIEW_MAX_MS, (expiresAt - 5) * 1_000);
    if (deadline <= Date.now()) return this.toolFailure("Commande expiree : rien execute.");
    const studio = await this.ensureStudio();
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };
    if (this.review) {
      return this.toolFailure("Une confirmation est déjà ouverte dans Luna Desktop.");
    }

    const approved = await this.openReview({
      commandId,
      code,
      description:
        typeof payload.description === "string" && payload.description.trim()
          ? payload.description.trim()
          : "Execution Luau",
      language: "luau",
      expiresAt: expiresAt * 1_000,
      deadline,
    });
    if (!approved) {
      return this.toolFailure("Execution refusee ou confirmation expiree ; rien execute.");
    }
    if (Date.now() / 1_000 >= expiresAt - 2) {
      return this.toolFailure("Commande expiree pendant la confirmation : rien execute.");
    }
    if (!recordLuauReceipt(commandId)) {
      return this.toolFailure(
        "Protection anti-repetition indisponible ou commande deja tentee : rien execute.",
      );
    }
    if (!this.running) {
      return this.toolFailure("Pont Luna Desktop arrete pendant la confirmation : rien execute.");
    }
    try {
      const result = await callStudioTool(
        "execute_luau",
        {
          datamodel_type: "Edit",
          studio_id: studio.id,
          timeout: 15,
          code,
        },
        25_000,
      );
      if (result.isError) {
        return {
          ok: true,
          result: {
            succes: false,
            erreur: result.text || "Erreur d'execution Luau.",
            changementsPartielsPossibles: true,
          },
        };
      }
      return {
        ok: true,
        result: {
          succes: true,
          resultat: (result.text || "nil").slice(0, 4000),
          message:
            "Luau execute dans l'editeur ; Ctrl+Z pour les changements d'instances enregistrables.",
        },
      };
    } catch (error) {
      return {
        ok: true,
        result: {
          succes: false,
          erreur: normalizeDesktopError(error),
          changementsPartielsPossibles: true,
        },
      };
    }
  }

  private blenderUnavailable(): CommandOutcome {
    return this.toolFailure(this.state.blenderError ?? BLENDER_INSTALL_HINT);
  }

  private async callBlenderOutcome(
    tool: string,
    args: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<CommandOutcome> {
    try {
      const result = await callBlenderTool(tool, args, timeoutMs);
      const interpreted = interpretBlenderExecution(result);
      if (!interpreted.ok || result.isError) {
        return this.toolFailure(
          interpreted.error ?? result.text ?? "Blender a refuse l'operation.",
        );
      }
      const data = interpreted.data;
      if (data && typeof data === "object" && !Array.isArray(data)) {
        return { ok: true, result: { ...data, succes: true, outil: tool } };
      }
      return {
        ok: true,
        result: {
          succes: true,
          outil: tool,
          resultat: truncateText(interpreted.text ?? result.text ?? "", 12_000),
        },
      };
    } catch (error) {
      return { ok: false, error: normalizeDesktopError(error) };
    }
  }

  private async runBlenderGenerated(code: string, timeoutMs: number): Promise<CommandOutcome> {
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    const tool = findBlenderTool(snapshot, ["execute_blender_code"]);
    if (!tool)
      return this.toolFailure("execute_blender_code est introuvable dans le serveur MCP Blender.");
    try {
      const result = await callBlenderTool(tool, { code }, timeoutMs);
      const interpreted = interpretBlenderExecution(result);
      if (!interpreted.ok || result.isError) {
        return this.toolFailure(interpreted.error ?? result.text ?? "Erreur d'execution Blender.");
      }
      const data = interpreted.data;
      if (data && typeof data === "object" && !Array.isArray(data)) {
        return { ok: true, result: data };
      }
      return {
        ok: true,
        result: {
          succes: true,
          resultat: truncateText(interpreted.text ?? result.text ?? "", 12_000),
        },
      };
    } catch (error) {
      return { ok: false, error: normalizeDesktopError(error) };
    }
  }

  private async runBlenderStatus(): Promise<CommandOutcome> {
    const snapshot = await this.ensureBlender();
    if (!snapshot) {
      return {
        ok: true,
        result: {
          succes: true,
          pont: false,
          connecte: false,
          erreur: this.state.blenderError ?? BLENDER_INSTALL_HINT,
        },
      };
    }
    const base = {
      succes: true,
      pont: true,
      serveur: snapshot.serverName,
      versionServeur: snapshot.serverVersion,
      outils: snapshot.tools.length,
    };
    const probeTool = findBlenderTool(snapshot, [
      "get_addon_status",
      "get_blendfile_summary_path_info",
      "get_objects_summary",
      "get_scene_info",
    ]);
    if (!probeTool) {
      return {
        ok: true,
        result: { ...base, connecte: false, erreur: "Aucun outil de lecture Blender disponible." },
      };
    }
    try {
      const args = probeTool === "get_scene_info" ? { limit: 1 } : {};
      const result = await callBlenderTool(probeTool, args, 15_000);
      const interpreted = interpretBlenderExecution(result);
      if (!interpreted.ok || result.isError) {
        return {
          ok: true,
          result: {
            ...base,
            connecte: false,
            test: probeTool,
            erreur: interpreted.error ?? result.text ?? "Blender ne repond pas.",
          },
        };
      }
      return {
        ok: true,
        result: {
          ...base,
          connecte: true,
          test: probeTool,
          outilsNoms: snapshot.tools.map((tool) => tool.name),
        },
      };
    } catch (error) {
      return {
        ok: true,
        result: { ...base, connecte: false, test: probeTool, erreur: normalizeDesktopError(error) },
      };
    }
  }

  private async runBlenderScene(payload: Record<string, unknown>): Promise<CommandOutcome> {
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    const requete = typeof payload.requete === "string" ? payload.requete.trim() : "";
    const limite =
      typeof payload.limite === "number" && Number.isFinite(payload.limite)
        ? Math.max(1, Math.min(200, Math.floor(payload.limite)))
        : undefined;
    const sceneTool = findBlenderTool(snapshot, ["get_scene_info"]);
    if (sceneTool) {
      const args: Record<string, unknown> = {};
      if (requete) args.query = requete;
      if (limite) args.limit = limite;
      return this.callBlenderOutcome(sceneTool, args, 25_000);
    }
    if (!requete && !limite) {
      const summaryTool = findBlenderTool(snapshot, ["get_objects_summary"]);
      if (summaryTool) return this.callBlenderOutcome(summaryTool, {}, 25_000);
    }
    const executeTool = findBlenderTool(snapshot, ["execute_blender_code"]);
    if (!executeTool)
      return this.toolFailure("Aucun outil de lecture de scene Blender disponible.");
    return this.runBlenderGenerated(
      buildBlenderSceneScript({ requete: requete || undefined, limite }),
      25_000,
    );
  }

  private async runBlenderInspect(payload: Record<string, unknown>): Promise<CommandOutcome> {
    const nom = typeof payload.nom === "string" ? payload.nom.trim() : "";
    if (!nom) return this.toolFailure("Nom d'objet Blender manquant.");
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    const detailTool = findBlenderTool(snapshot, ["get_object_detail_summary"]);
    if (detailTool) return this.callBlenderOutcome(detailTool, { name: nom }, 20_000);
    const executeTool = findBlenderTool(snapshot, ["execute_blender_code"]);
    if (!executeTool) return this.toolFailure("Outil d'inspection Blender indisponible.");
    return this.runBlenderGenerated(buildBlenderInspectScript(nom), 20_000);
  }

  private async runBlenderTools(): Promise<CommandOutcome> {
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    return {
      ok: true,
      result: {
        succes: true,
        serveur: snapshot.serverName,
        version: snapshot.serverVersion,
        nombre: snapshot.tools.length,
        outils: snapshot.tools.slice(0, 80).map((tool) => ({
          nom: tool.name,
          titre: tool.title ?? undefined,
          description: truncateText(tool.description ?? "", 220),
          lectureSeule: tool.readOnly,
          destructif: tool.destructive,
          parametres: tool.parameters,
        })),
      },
    };
  }

  private async runBlenderCreateObjects(payload: Record<string, unknown>): Promise<CommandOutcome> {
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    const tool = findBlenderTool(snapshot, ["execute_blender_code"]);
    if (!tool)
      return this.toolFailure("execute_blender_code est introuvable dans le serveur MCP Blender.");
    return this.runBlenderGenerated(buildBlenderObjectsScript(payload), 35_000);
  }

  private async runBlenderGenericTool(payload: Record<string, unknown>): Promise<CommandOutcome> {
    const outil = typeof payload.outil === "string" ? payload.outil.trim() : "";
    if (!outil) return this.toolFailure("Nom d'outil Blender manquant.");
    if (isForbiddenBlenderMcpTool(outil)) {
      return this.toolFailure(
        "execute_blender_code est interdit via blender_outil : utilise blender_executer_python (confirmation locale du code exact).",
      );
    }
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    if (!snapshot.tools.some((tool) => tool.name === outil)) {
      return this.toolFailure(`Outil MCP Blender inconnu : ${outil}.`);
    }
    const rawArgs = payload.arguments;
    const args =
      rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {};
    return this.callBlenderOutcome(outil, args, 45_000);
  }

  private async runBlenderPython(
    commandId: string,
    payload: Record<string, unknown>,
  ): Promise<CommandOutcome> {
    const code = typeof payload.code === "string" ? payload.code : "";
    if (!code.trim() || code.length > 20_000) return this.toolFailure("Code Python invalide.");
    const expiresAt =
      typeof payload.expiresAt === "number" && Number.isFinite(payload.expiresAt)
        ? payload.expiresAt
        : 0;
    if (!expiresAt || Date.now() / 1_000 >= expiresAt - 5) {
      return this.toolFailure("Commande expiree : rien execute.");
    }
    const receipts = readReceipts(BLENDER_RECEIPT_KEY);
    if (receipts[commandId]) {
      return this.toolFailure(
        "Commande deja tentee : aucun nouvel effet execute. Verifie la scene Blender avant de relancer.",
      );
    }
    if (this.review) {
      return this.toolFailure("Une confirmation locale est deja ouverte.");
    }
    const deadline = Math.min(Date.now() + REVIEW_MAX_MS, (expiresAt - 5) * 1_000);
    if (deadline <= Date.now()) return this.toolFailure("Commande expiree : rien execute.");
    const snapshot = await this.ensureBlender();
    if (!snapshot) return this.blenderUnavailable();
    const executeTool = findBlenderTool(snapshot, ["execute_blender_code"]);
    if (!executeTool)
      return this.toolFailure("execute_blender_code est introuvable dans le serveur MCP Blender.");
    if (this.review) {
      return this.toolFailure("Une confirmation est déjà ouverte dans Luna Desktop.");
    }

    const approved = await this.openReview({
      commandId,
      code,
      description:
        typeof payload.description === "string" && payload.description.trim()
          ? payload.description.trim()
          : "Execution Python dans Blender",
      language: "python",
      expiresAt: expiresAt * 1_000,
      deadline,
    });
    if (!approved) {
      return this.toolFailure("Execution refusee ou confirmation expiree ; rien execute.");
    }
    if (Date.now() / 1_000 >= expiresAt - 2) {
      return this.toolFailure("Commande expiree pendant la confirmation : rien execute.");
    }
    if (!recordBlenderReceipt(commandId)) {
      return this.toolFailure(
        "Protection anti-repetition indisponible ou commande deja tentee : rien execute.",
      );
    }
    if (!this.running) {
      return this.toolFailure("Pont Luna Desktop arrete pendant la confirmation : rien execute.");
    }
    try {
      const result = await callBlenderTool(executeTool, { code }, 45_000);
      const interpreted = interpretBlenderExecution(result);
      if (!interpreted.ok || result.isError) {
        return {
          ok: true,
          result: {
            succes: false,
            erreur: interpreted.error ?? result.text ?? "Erreur d'execution Python dans Blender.",
            changementsPartielsPossibles: true,
          },
        };
      }
      const data =
        interpreted.data && typeof interpreted.data === "object" && !Array.isArray(interpreted.data)
          ? interpreted.data
          : null;
      return {
        ok: true,
        result: {
          succes: true,
          resultat: truncateText(interpreted.text ?? "", 8000),
          ...(data ? { donnees: data } : {}),
          message: "Python execute dans Blender ; verifie la scene avant de continuer.",
        },
      };
    } catch (error) {
      return {
        ok: true,
        result: {
          succes: false,
          erreur: normalizeDesktopError(error),
          changementsPartielsPossibles: true,
        },
      };
    }
  }

  private openReview(request: CommandReviewRequest): Promise<boolean> {
    return new Promise((resolve) => {
      if (this.review) {
        resolve(false);
        return;
      }
      const timer = setTimeout(
        () => {
          if (this.review?.commandId === request.commandId) {
            this.review = null;
            this.emit({ review: null });
            resolve(false);
          }
        },
        Math.max(0, request.deadline - Date.now()),
      );
      this.review = { ...request, resolve, timer };
      this.emit({ review: { ...request } });
    });
  }
}

let singleton: DesktopStudioBridge | null = null;

export function getDesktopStudioBridge(): DesktopStudioBridge {
  if (!singleton) singleton = new DesktopStudioBridge();
  return singleton;
}
