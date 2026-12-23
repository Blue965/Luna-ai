/**
 * Pont Luna Desktop â†’ serveur Luna â†’ Roblox Studio (MCP local).
 *
 * Le desktop charge le site Luna dans une WebView Tauri : ce module exÃ©cute
 * dans cette WebView, authentifiÃ© par la session Clerk de l'utilisateur. Il
 * joue le rÃ´le d'un Â« transport plugin Â» en rÃ©utilisant les endpoints publics
 * existants (`/api/public/poll`, `/api/public/result`) et les mÃªmes tables
 * (`studio_connections`, `studio_commands`, `studio_logs`) que le plugin Lua.
 *
 * - Aucun port rÃ©seau n'est ouvert : seul le client MCP local `StudioMCP.exe`
 *   est lancÃ© en `stdio` par le backend Rust.
 * - Les commandes mutantes et `execute_luau` ne s'exÃ©cutent qu'aprÃ¨s un plan
 *   acceptÃ© cÃ´tÃ© serveur ; `execute_luau` exige en plus une confirmation
 *   locale du code exact et un reÃ§u persistant anti-rejeu.
 */
import { apiFetch } from "@/lib/api-client";
import {
  callStudioTool,
  normalizeDesktopError,
  type DesktopStudioToolResult,
} from "@/lib/desktop-bridge";

const POLL_INTERVAL_MS = 1_500;
const CONNECTION_REFRESH_MS = 15_000;
const STUDIO_REFRESH_MS = 10_000;
const CONSOLE_INTERVAL_MS = 4_000;
const LUAU_REVIEW_MAX_MS = 60_000;
const DESKTOP_STUDIO_VERSION = "LunaDesktop 0.3.0 (MCP)";
const RECEIPT_KEY = "luna.desktop.luauReceipts.v1";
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
  | "inactive"
  | "starting"
  | "connecting"
  | "online"
  | "error"
  | "unauthorized";

export interface LuauReviewRequest {
  commandId: string;
  code: string;
  description: string;
  expiresAt: number;
  deadline: number;
}

export interface DesktopBridgeState {
  phase: BridgePhase;
  error: string | null;
  pairingCode: string | null;
  placeName: string | null;
  placeId: number | null;
  studioId: string | null;
  studioMode: string | null;
  lastHeartbeatAt: number | null;
  lastCommandAt: number | null;
  executedCount: number;
  logsSent: number;
  review: LuauReviewRequest | null;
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

interface ReviewEntry extends LuauReviewRequest {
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
    throw new Error(`RÃ©ponse Studio illisible : ${trimmed.slice(0, 180)}`);
  }
}

function stripScriptLineNumbers(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+â†’/, ""))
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

function readReceipts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(RECEIPT_KEY);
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

/** Enregistre le reÃ§u AVANT exÃ©cution. Renvoie false si dÃ©jÃ  tentÃ© ou non persistant. */
function recordLuauReceipt(commandId: string): boolean {
  const receipts = readReceipts();
  if (receipts[commandId]) return false;
  const now = Math.floor(Date.now() / 1_000);
  for (const [key, timestamp] of Object.entries(receipts)) {
    if (now - timestamp > 86_400) delete receipts[key];
  }
  receipts[commandId] = now;
  try {
    localStorage.setItem(RECEIPT_KEY, JSON.stringify(receipts));
  } catch {
    return false;
  }
  return readReceipts()[commandId] === now;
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
  private review: ReviewEntry | null = null;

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
        this.emit({ phase: "error", error: "Aucun code de jumelage actif. Ouvre Chat Luna > Roblox Studio pour en gÃ©nÃ©rer un." });
        this.scheduleNext(generation, 5_000);
        return;
      }
      const studio = await this.ensureStudio();
      if (!this.running || generation !== this.generation) return;
      if (!studio) {
        this.emit({
          phase: "connecting",
          error: "Roblox Studio n'est pas joignable via MCP. Ouvre un lieu et active Studio as MCP server.",
        });
        this.scheduleNext(generation, 3_000);
        return;
      }
      await this.poll(status.pairingCode, studio, generation);
    } catch (error) {
      if (!this.running || generation !== this.generation) return;
      if (error instanceof UnauthorizedError) {
        this.emit({ phase: "unauthorized", error: "Connecte-toi Ã  Luna pour relier Luna Desktop Ã  Studio." });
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
    if (response.status === 401) throw new UnauthorizedError("Session expirÃ©e.");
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
    const result = await callStudioTool("list_roblox_studios", {}, 10_000);
    if (result.isError) throw new Error(result.text || "Studio MCP a refusÃ© la liste des studios.");
    const parsed = parseJsonFromTool<{ studios?: Array<Record<string, unknown>> }>(result.text);
    const entries = Array.isArray(parsed.studios) ? parsed.studios : [];
    const chosen = entries.find((entry) => entry.mode === "Edit") ?? entries[0];
    if (!chosen || typeof chosen.id !== "string") {
      this.studio = null;
      return null;
    }
    const rawName = typeof chosen.name === "string" ? chosen.name : "";
    const placeName = rawName.replace(/\s*\(placeId:.*$/i, "").trim() || null;
    const placeId = typeof chosen.placeId === "number" ? chosen.placeId : null;
    const mode = typeof chosen.mode === "string" ? chosen.mode : null;
    this.studio = { id: chosen.id, mode, placeName, placeId };
    this.studioFetchedAt = Date.now();
    this.emit({ studioId: chosen.id, studioMode: mode });
    return this.studio;
  }

  private async poll(pairingCode: string, studio: StudioTarget, generation: number) {
    if (Date.now() - this.lastConsoleAt >= CONSOLE_INTERVAL_MS) {
      this.lastConsoleAt = Date.now();
      try {
        await this.captureConsoleLogs(studio.id);
      } catch {
        // La console est facultative : le heartbeat ne doit pas Ã©chouer.
      }
    }
    if (!this.running || generation !== this.generation) return;

    const logs = this.pendingLogs.slice(-MAX_LOGS_PER_POLL);
    const body: Record<string, unknown> = {
      pairingCode,
      placeName: studio.placeName,
      placeId: studio.placeId ?? undefined,
      studioVersion: DESKTOP_STUDIO_VERSION,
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
      this.emit({ phase: "connecting", error: "Code de jumelage obsolÃ¨te : actualisationâ€¦" });
      return;
    }
    if (response.status === 409) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new ConflictError(data?.error ?? "Conflit de contrÃ´leur Studio : le plugin Lua pilote dÃ©jÃ  ce code.");
    }
    if (!response.ok) throw new Error(`Polling Luna impossible (HTTP ${response.status}).`);
    const data = (await response.json()) as {
      ok?: boolean;
      error?: string;
      commands?: CommandPayload[];
    };
    if (!data.ok) throw new Error(data.error ?? "Le serveur Luna a refusÃ© le polling.");

    if (logs.length > 0) {
      this.pendingLogs.splice(0, logs.length);
      this.emit({ logsSent: this.state.logsSent + logs.length });
    }
    const onlinePatch: Partial<DesktopBridgeState> = {
      phase: "online",
      error: null,
      pairingCode,
      placeName: studio.placeName,
      placeId: studio.placeId,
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
      const level = /error|erreur|failed|Ã©chec|exception/.test(lower)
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
      // Commande ou connexion disparue cÃ´tÃ© serveur : rien Ã  rejouer.
      this.outcomes.delete(commandId);
      return;
    }
    if (!response.ok) {
      throw new Error(`Envoi du rÃ©sultat refusÃ© (HTTP ${response.status}).`);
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
    if (mutating && this.mutationBusy) {
      return this.toolFailure("Une modification Studio est deja en cours.");
    }
    if (mutating) this.mutationBusy = true;
    try {
      return await this.dispatch(command, payload);
    } finally {
      if (mutating) this.mutationBusy = false;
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
      default:
        return this.toolFailure(`Commande inconnue : ${command.type}`);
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
      // Repli sur les mÃ©tadonnÃ©es du studio listÃ©.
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

      const children = new Map<string, Array<{ name: string; className: string; fullPath: string }>>();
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
      // Le type exact n'est pas indispensable Ã  la lecture du code.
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
    if (result.isError) return this.toolFailure(result.text || "Lecture de la selection impossible.");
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
    const receipts = readReceipts();
    if (receipts[commandId]) {
      return this.toolFailure(
        "Commande deja tentee : aucun nouvel effet execute. Verifie le lieu avant de relancer.",
      );
    }
    if (this.review) {
      return this.toolFailure("Une confirmation Studio est deja ouverte.");
    }
    const deadline = Math.min(Date.now() + LUAU_REVIEW_MAX_MS, (expiresAt - 5) * 1_000);
    if (deadline <= Date.now()) return this.toolFailure("Commande expiree : rien execute.");
    const studio = await this.ensureStudio();
    if (!studio) return { ok: false, error: "Studio MCP indisponible." };

    const approved = await this.openReview({
      commandId,
      code,
      description:
        typeof payload.description === "string" && payload.description.trim()
          ? payload.description.trim()
          : "Execution Luau",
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
      return this.toolFailure("Protection anti-repetition indisponible ou commande deja tentee : rien execute.");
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

  private openReview(request: LuauReviewRequest): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.review?.commandId === request.commandId) {
          this.review = null;
          this.emit({ review: null });
          resolve(false);
        }
      }, Math.max(0, request.deadline - Date.now()));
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
