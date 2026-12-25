/** Additional plugin commands. No arbitrary code runs without local review. */
export const STUDIO_EXTRA_SOURCE = `
local executionReview = nil
local reviewPanel = nil
local reviewCode = nil
local reviewTitle = nil

local function resolvePath(path)
        if type(path) ~= "string" or #path > 240 then return nil end
        local segments = string.split(path, "/")
        local allowed = { Workspace=true, ReplicatedStorage=true, ServerScriptService=true, ServerStorage=true, StarterGui=true, StarterPack=true, StarterPlayer=true, Lighting=true, SoundService=true }
        if not allowed[segments[1]] then return nil end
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

local function readScript(p)
        local target = resolvePath(p.chemin)
        local ok, source = pcall(scriptSource, target)
        if not ok then return { succes=false, erreur=tostring(source) } end
        if #source > 30000 then return { succes=false, erreur="Script trop long : limite de lecture 30000 caracteres." } end
        return { succes=true, chemin=p.chemin, type=target.ClassName, code=source }
end

local function readSelection()
        local items = {}
        for i, target in ipairs(game:GetService("Selection"):Get()) do
                if i > 30 then break end
                table.insert(items, { chemin=target:GetFullName():gsub("%.", "/"), nom=target.Name, type=target.ClassName })
        end
        return { succes=true, selection=items }
end

local function replaceExact(source, old, new)
        if type(old) ~= "string" or old == "" or type(new) ~= "string" then error("Remplacement invalide.") end
        local first, last = string.find(source, old, 1, true)
        if not first or string.find(source, old, first + 1, true) then error("Ancien texte absent ou ambigu : relis le script.") end
        return string.sub(source, 1, first - 1) .. new .. string.sub(source, last + 1)
end

local function multiEdit(p)
        if RunService:IsRunning() then return { succes=false, erreur="Arrete le playtest avant le multi-edit." } end
        if type(p.edits) ~= "table" or #p.edits < 1 or #p.edits > 10 then return { succes=false, erreur="Lot de 1 a 10 scripts requis." } end
        local staged, seen = {}, {}
        local ok, err = pcall(function()
                for _, edit in ipairs(p.edits) do
                        local target = resolvePath(edit.chemin)
                        if seen[target] then error("Script duplique dans le lot.") end
                        local oldSource = scriptSource(target)
                        local newSource = replaceExact(oldSource, edit.ancien, edit.nouveau)
                        if #newSource > 150000 then error("Script resultant trop long.") end
                        seen[target] = true
                        table.insert(staged, { target=target, old=oldSource, new=newSource })
                end
        end)
        if not ok then return { succes=false, erreur=tostring(err), modifies=0 } end
        local history = game:GetService("ChangeHistoryService")
        local recording = history:TryBeginRecording("Luna AI : multi-edit")
        if not recording then return { succes=false, erreur="Enregistrement Undo indisponible : aucune modification." } end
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
                history:FinishRecording(recording, #rollbackErrors == 0 and Enum.FinishRecordingOperation.Cancel or Enum.FinishRecordingOperation.Commit)
                return { succes=false, erreur=tostring(err), retourArriere=#rollbackErrors == 0, erreursRetour=rollbackErrors }
        end
        history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit)
        local paths = {}
        for _, item in ipairs(staged) do table.insert(paths, item.target:GetFullName()) end
        return { succes=true, modifies=#staged, chemins=paths, message="Multi-edit termine ; Ctrl+Z pour annuler le lot." }
end

local function insertScripts(p)
        if RunService:IsRunning() then return { succes=false, erreur="Arrete le playtest avant l'insertion groupee." } end
        if type(p.scripts) ~= "table" or #p.scripts < 1 or #p.scripts > 8 then return { succes=false, erreur="Lot de 1 a 8 scripts requis." } end
        local allowed = { Workspace=true, ReplicatedStorage=true, ServerScriptService=true, ServerStorage=true, StarterGui=true, StarterPack=true, StarterPlayer=true, Lighting=true, SoundService=true }
        local staged, seen = {}, {}
        local totalChars = 0
        local ok, err = pcall(function()
                for _, item in ipairs(p.scripts) do
                        if type(item.chemin) ~= "string" or type(item.nom) ~= "string" or type(item.code) ~= "string" then error("Script incomplet dans le lot.") end
                        if item.nom == "" or #item.nom > 80 or #item.code < 1 or #item.code > 150000 then error("Nom ou code invalide dans le lot.") end
                        if item.type ~= "Script" and item.type ~= "LocalScript" and item.type ~= "ModuleScript" then error("Type de script invalide.") end
                        totalChars += #item.code
                        if totalChars > 400000 then error("Lot trop volumineux.") end
                        local segments = string.split(item.chemin, "/")
                        if not allowed[segments[1]] then error("Service non autorise : " .. tostring(segments[1])) end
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
                        table.insert(staged, { item=item, service=service, segments=segments, target=target, old=target and scriptSource(target) or nil })
                end
        end)
        if not ok then return { succes=false, erreur=tostring(err), inseres=0 } end
        local history = game:GetService("ChangeHistoryService")
        local recording = history:TryBeginRecording("Luna AI : insertion groupee")
        if not recording then return { succes=false, erreur="Enregistrement Undo indisponible : aucun script insere." } end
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
                history:FinishRecording(recording, #rollbackErrors == 0 and Enum.FinishRecordingOperation.Cancel or Enum.FinishRecordingOperation.Commit)
                return { succes=false, erreur=tostring(err), retourArriere=#rollbackErrors == 0, erreursRetour=rollbackErrors }
        end
        history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit)
        local paths = {}
        for _, target in ipairs(targets) do table.insert(paths, target:GetFullName()) end
        game:GetService("Selection"):Set(targets)
        print("[Luna AI] " .. tostring(#targets) .. " scripts inseres en un lot")
        return { succes=true, inseres=#targets, chemins=paths, message="Insertion groupee terminee ; Ctrl+Z pour annuler le lot." }
end

local function ensureFolderPath(path)
        local segments = string.split(path, "/")
        local allowed = { Workspace=true, ReplicatedStorage=true, ServerScriptService=true, ServerStorage=true, StarterGui=true, StarterPack=true, StarterPlayer=true, Lighting=true, SoundService=true }
        if not allowed[segments[1]] then return nil end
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

local function createObjects(p)
        if RunService:IsRunning() then return { succes=false, erreur="Arrete le playtest avant la creation d'objets." } end
        if type(p.objets) ~= "table" or #p.objets < 1 or #p.objets > 200 then return { succes=false, erreur="Lot d'objets invalide." } end
        local dossier = type(p.dossier) == "string" and p.dossier or "Workspace/LunaBuild"
        local history = game:GetService("ChangeHistoryService")
        local recording = history:TryBeginRecording("Luna AI : creation d'objets")
        if not recording then return { succes=false, erreur="Undo indisponible : rien cree." } end
        local created, rollbackErrors = {}, {}
        local ok, err = pcall(function()
                local root = ensureFolderPath(dossier)
                if not root then error("Dossier Luna invalide.") end
                local models = {}
                for _, spec in ipairs(p.objets) do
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
                        local position = spec.position or {0, 0, 0}
                        local rotation = spec.rotation or {0, 0, 0}
                        local color = spec.couleur or {180, 180, 180}
                        local rad = math.pi / 180
                        if object:IsA("BasePart") then
                                local size = spec.taille or {4, 4, 4}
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
                local cancelOk, cancelErr = pcall(function() history:FinishRecording(recording, Enum.FinishRecordingOperation.Cancel) end)
                if not cancelOk then table.insert(rollbackErrors, tostring(cancelErr)) end
                return { succes=false, erreur=tostring(err), retourArriere=#rollbackErrors == 0, erreursRetour=rollbackErrors }
        end
        history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit)
        local paths = {}
        for _, object in ipairs(created) do table.insert(paths, object:GetFullName():gsub("%.", "/")) end
        return { succes=true, crees=#created, chemins=paths, message="Objets crees en un lot ; Ctrl+Z pour annuler." }
end

-- ============================================================
-- Lecture avancee du lieu (sans modification) : recherche, inspection, audit
-- ============================================================

local AUDIT_SERVICES = { "Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService" }
local AUDIT_ALLOWED = { Workspace=true, ReplicatedStorage=true, ServerScriptService=true, ServerStorage=true, StarterGui=true, StarterPack=true, StarterPlayer=true, Lighting=true, SoundService=true }

local function fullPathOf(instance)
        return instance:GetFullName():gsub("%.", "/")
end

local function safeEnumName(value)
        if type(value) == "string" or type(value) == "number" or type(value) == "boolean" then return value end
        local ok, name = pcall(function() return value.Name end)
        if ok and type(name) == "string" then return name end
        return tostring(value)
end

local function formatVector3(v)
        return { math.floor(v.X * 100 + 0.5) / 100, math.floor(v.Y * 100 + 0.5) / 100, math.floor(v.Z * 100 + 0.5) / 100 }
end

local function formatColor3(c)
        return { math.floor(c.R * 255 + 0.5), math.floor(c.G * 255 + 0.5), math.floor(c.B * 255 + 0.5) }
end

local function searchInstances(p)
        local query = type(p.requete) == "string" and string.lower(p.requete) or ""
        local classFilter = type(p.classe) == "string" and p.classe or ""
        local classLower = classFilter ~= "" and string.lower(classFilter) or ""
        local scriptsOnly = p.scriptsSeulement == true
        local maxResults = tonumber(p.max) or 40
        if maxResults < 1 then maxResults = 1 elseif maxResults > 80 then maxResults = 80 end
        local root = nil
        if type(p.racine) == "string" and p.racine ~= "" then
                root = resolvePath(p.racine)
                if not root then return { succes=false, erreur="Racine introuvable ou non autorisee : " .. tostring(p.racine) } end
        elseif type(p.service) == "string" and p.service ~= "" then
                if not AUDIT_ALLOWED[p.service] then return { succes=false, erreur="Service non autorise : " .. tostring(p.service) } end
                root = game:FindFirstChild(p.service)
                if not root then return { succes=false, erreur="Service introuvable : " .. tostring(p.service) } end
        end
        local matches, scanned, truncated = {}, 0, false
        local function visit(instance, depth, includeSelf)
                if scanned >= 20000 or #matches >= maxResults then truncated = true; return end
                if depth > 15 then return end
                scanned = scanned + 1
                if includeSelf then
                        local full = fullPathOf(instance)
                        local okName = query == ""
                        if not okName then
                                okName = string.find(string.lower(instance.Name), query, 1, true) ~= nil
                                        or string.find(string.lower(instance.ClassName), query, 1, true) ~= nil
                                        or string.find(string.lower(full), query, 1, true) ~= nil
                        end
                        local okClass = true
                        if classFilter ~= "" then
                                okClass = instance.ClassName == classFilter
                                if not okClass then okClass = string.find(string.lower(instance.ClassName), classLower, 1, true) ~= nil end
                                if not okClass then
                                        local okIsA, isA = pcall(function() return instance:IsA(classFilter) end)
                                        okClass = okIsA and isA == true
                                end
                        end
                        local okScript = true
                        if scriptsOnly then
                                local okCheck, isSource = pcall(function() return instance:IsA("LuaSourceContainer") end)
                                okScript = okCheck and isSource == true
                        end
                        if okName and okClass and okScript then
                                local parent = nil
                                if instance.Parent then parent = fullPathOf(instance.Parent) end
                                table.insert(matches, {
                                        chemin = full,
                                        nom = instance.Name,
                                        classe = instance.ClassName,
                                        parent = parent,
                                        enfants = #instance:GetChildren(),
                                })
                                if #matches >= maxResults then truncated = true; return end
                        end
                end
                for _, child in ipairs(instance:GetChildren()) do
                        visit(child, depth + 1, true)
                        if scanned >= 20000 or #matches >= maxResults then truncated = true; return end
                end
        end
        if root then
                visit(root, 0, true)
        else
                for _, name in ipairs(AUDIT_SERVICES) do
                        local service = game:FindFirstChild(name)
                        if service then
                                visit(service, 1, false)
                                if scanned >= 20000 or #matches >= maxResults then truncated = true; break end
                        end
                end
        end
        return { succes=true, resultats=matches, total=#matches, analyses=scanned, tronque=truncated }
end

local function inspectInstance(p)
        if type(p.chemin) ~= "string" or p.chemin == "" then return { succes=false, erreur="Chemin manquant." } end
        local target = resolvePath(p.chemin)
        if not target then return { succes=false, erreur="Instance introuvable (chemin exact requis) : " .. tostring(p.chemin) } end
        local props = {}
        local function setProp(key, reader, kind)
                local ok, value = pcall(reader)
                if not ok or value == nil then return end
                if kind == "vector" then
                        local okFmt, formatted = pcall(formatVector3, value)
                        if okFmt then props[key] = formatted end
                elseif kind == "color" then
                        local okFmt, formatted = pcall(formatColor3, value)
                        if okFmt then props[key] = formatted end
                elseif kind == "enum" then
                        props[key] = safeEnumName(value)
                elseif type(value) == "boolean" or type(value) == "number" then
                        props[key] = value
                elseif type(value) == "string" then
                        props[key] = string.sub(value, 1, 300)
                else
                        props[key] = string.sub(tostring(value), 1, 200)
                end
        end
        local children = {}
        local childList = target:GetChildren()
        for i = 1, math.min(#childList, 60) do
                table.insert(children, childList[i].Name .. " [" .. childList[i].ClassName .. "]")
        end
        local tags = {}
        pcall(function()
                local okTags, list = pcall(function() return game:GetService("CollectionService"):GetTags(target) end)
                if okTags and type(list) == "table" then
                        for i = 1, math.min(#list, 20) do table.insert(tags, tostring(list[i])) end
                end
        end)
        local attributes = {}
        pcall(function()
                local okAttrs, attrs = pcall(function() return target:GetAttributes() end)
                if okAttrs and type(attrs) == "table" then
                        local count = 0
                        for key, value in pairs(attrs) do
                                count = count + 1
                                if count > 30 then break end
                                if type(value) == "string" then attributes[key] = string.sub(value, 1, 160)
                                elseif type(value) == "number" or type(value) == "boolean" then attributes[key] = value
                                else attributes[key] = string.sub(tostring(value), 1, 120) end
                        end
                end
        end)
        if target:IsA("BasePart") then
                setProp("position", function() return target.Position end, "vector")
                setProp("taille", function() return target.Size end, "vector")
                setProp("orientation", function() return target.Orientation end, "vector")
                setProp("ancre", function() return target.Anchored end)
                setProp("collision", function() return target.CanCollide end)
                setProp("toucher", function() return target.CanTouch end)
                setProp("requetable", function() return target.CanQuery end)
                setProp("transparence", function() return target.Transparency end)
                setProp("reflet", function() return target.Reflectance end)
                setProp("materiau", function() return target.Material end, "enum")
                setProp("couleur", function() return target.Color end, "color")
                setProp("masseNulle", function() return target.Massless end)
                if target.ClassName == "Part" then
                        setProp("forme", function() return target.Shape end, "enum")
                end
        end
        if target:IsA("Model") then
                setProp("primaryPart", function() return target.PrimaryPart and target.PrimaryPart.Name or "(aucun)" end)
                setProp("pivotPosition", function() return target:GetPivot().Position end, "vector")
        end
        if target:IsA("LuaSourceContainer") then
                local okSource, source = pcall(scriptSource, target)
                if okSource and type(source) == "string" then
                        local _, lineCount = string.gsub(source, "\\n", "\\n")
                        props["lignesSource"] = lineCount + 1
                        props["caracteresSource"] = #source
                end
        end
        if target:IsA("GuiObject") then
                setProp("visible", function() return target.Visible end)
                setProp("tailleEcran", function() return tostring(target.AbsoluteSize) end)
                setProp("positionGui", function() return tostring(target.Position) end)
                setProp("fondTransparent", function() return target.BackgroundTransparency end)
                setProp("texte", function() return target.Text end)
                setProp("texteEchelle", function() return target.TextScaled end)
                setProp("image", function() return target.Image end)
        end
        if target:IsA("Light") then
                setProp("luminosite", function() return target.Brightness end)
                setProp("portee", function() return target.Range end)
                setProp("couleur", function() return target.Color end, "color")
                setProp("active", function() return target.Enabled end)
                setProp("ombres", function() return target.Shadows end)
        end
        if target:IsA("ParticleEmitter") then
                setProp("frequence", function() return target.Rate end)
                setProp("dureeVie", function() return tostring(target.Lifetime) end)
                setProp("actif", function() return target.Enabled end)
                setProp("texture", function() return target.Texture end)
        end
        if target:IsA("Sound") then
                setProp("soundId", function() return target.SoundId end)
                setProp("volume", function() return target.Volume end)
                setProp("boucle", function() return target.Looped end)
                setProp("joue", function() return target.Playing end)
        end
        if target:IsA("ValueBase") then
                setProp("valeur", function() return target.Value end)
        end
        if target:IsA("Humanoid") then
                setProp("sante", function() return target.Health end)
                setProp("santeMax", function() return target.MaxHealth end)
                setProp("vitesseMarche", function() return target.WalkSpeed end)
                setProp("forceSaut", function() return target.JumpPower end)
        end
        if target:IsA("Tool") then
                setProp("toolTip", function() return target.ToolTip end)
                setProp("requiresHandle", function() return target.RequiresHandle end)
                setProp("canBeDropped", function() return target.CanBeDropped end)
        end
        if target:IsA("Attachment") then
                setProp("positionLocale", function() return target.Position end, "vector")
                setProp("positionMonde", function() return target.WorldPosition end, "vector")
        end
        if target:IsA("ProximityPrompt") then
                setProp("actionText", function() return target.ActionText end)
                setProp("objectText", function() return target.ObjectText end)
                setProp("duree", function() return target.HoldDuration end)
                setProp("active", function() return target.Enabled end)
        end
        return {
                succes = true,
                instance = {
                        chemin = fullPathOf(target),
                        nom = target.Name,
                        classe = target.ClassName,
                        parent = target.Parent and fullPathOf(target.Parent) or "game",
                        nbEnfants = #childList,
                        enfants = children,
                        tags = tags,
                        attributs = attributes,
                        proprietes = props,
                },
        }
end

local function auditPlace()
        local scanned = 0
        local classCounts = {}
        local scripts, remotes, warnings = {}, {}, {}
        local stats = {
                instances = 0, parties = 0, partiesAncrees = 0, partiesNonAncrees = 0,
                modeles = 0, scripts = 0, scriptsServeur = 0, scriptsClient = 0, modules = 0,
                lignesCode = 0, lumieres = 0, particules = 0, sons = 0, sonsSansId = 0,
                interfaces = 0, spawns = 0, remotes = 0, prompts = 0, terrain = false,
        }
        local function auditInstance(instance, depth)
                if scanned >= 30000 or depth > 14 then return end
                scanned = scanned + 1
                local class = instance.ClassName
                classCounts[class] = (classCounts[class] or 0) + 1
                stats.instances = stats.instances + 1
                if instance:IsA("BasePart") then
                        stats.parties = stats.parties + 1
                        if instance.Anchored then stats.partiesAncrees = stats.partiesAncrees + 1 else stats.partiesNonAncrees = stats.partiesNonAncrees + 1 end
                end
                if instance:IsA("Model") then stats.modeles = stats.modeles + 1 end
                if instance:IsA("Terrain") then stats.terrain = true end
                if class == "Script" or class == "LocalScript" or class == "ModuleScript" then
                        stats.scripts = stats.scripts + 1
                        if class == "Script" then stats.scriptsServeur = stats.scriptsServeur + 1
                        elseif class == "LocalScript" then stats.scriptsClient = stats.scriptsClient + 1
                        else stats.modules = stats.modules + 1 end
                        local lines = nil
                        if #scripts < 80 then
                                local okSource, source = pcall(scriptSource, instance)
                                if okSource and type(source) == "string" then
                                        local _, count = string.gsub(source, "\\n", "\\n")
                                        lines = count + 1
                                        stats.lignesCode = stats.lignesCode + lines
                                end
                                table.insert(scripts, { chemin = fullPathOf(instance), type = class, lignes = lines })
                        end
                end
                if instance:IsA("Light") then stats.lumieres = stats.lumieres + 1 end
                if instance:IsA("ParticleEmitter") then stats.particules = stats.particules + 1 end
                if instance:IsA("Sound") then
                        stats.sons = stats.sons + 1
                        if instance.SoundId == nil or instance.SoundId == "" then stats.sonsSansId = stats.sonsSansId + 1 end
                end
                if instance:IsA("ScreenGui") then stats.interfaces = stats.interfaces + 1 end
                if instance:IsA("SpawnLocation") then stats.spawns = stats.spawns + 1 end
                if instance:IsA("ProximityPrompt") then stats.prompts = stats.prompts + 1 end
                if instance:IsA("RemoteEvent") or instance:IsA("RemoteFunction") then
                        stats.remotes = stats.remotes + 1
                        if #remotes < 40 then table.insert(remotes, fullPathOf(instance)) end
                end
                for _, child in ipairs(instance:GetChildren()) do
                        auditInstance(child, depth + 1)
                        if scanned >= 30000 then return end
                end
        end
        for _, name in ipairs(AUDIT_SERVICES) do
                local service = game:FindFirstChild(name)
                if service then auditInstance(service, 1) end
                if scanned >= 30000 then break end
        end
        local classes = {}
        for class, count in pairs(classCounts) do table.insert(classes, { classe = class, nombre = count }) end
        table.sort(classes, function(a, b)
                if a.nombre == b.nombre then return a.classe < b.classe end
                return a.nombre > b.nombre
        end)
        while #classes > 25 do table.remove(classes) end
        if stats.spawns == 0 then table.insert(warnings, "Aucun SpawnLocation : les joueurs peuvent apparaitre au point par defaut.") end
        if stats.scripts == 0 then table.insert(warnings, "Aucun script dans le lieu.") end
        if stats.sonsSansId > 0 then table.insert(warnings, stats.sonsSansId .. " Sound sans SoundId.") end
        if stats.partiesNonAncrees > 0 then table.insert(warnings, stats.partiesNonAncrees .. " BasePart non ancree(s) dans le lieu (souvent involontaire pour un decor fixe).") end
        return {
                succes = true,
                lieu = game.Name,
                placeId = game.PlaceId,
                analyses = scanned,
                stats = stats,
                classes = classes,
                scripts = scripts,
                remotes = remotes,
                avertissements = warnings,
        }
end

local function executeLuau(p, commandId)
        if RunService:IsRunning() then return { succes=false, erreur="Arrete le test : cette commande s'execute dans l'editeur." } end
        if type(p.code) ~= "string" or #p.code < 1 or #p.code > 20000 then return { succes=false, erreur="Code Luau invalide." } end
        if type(p.expiresAt) ~= "number" or os.time() >= p.expiresAt - 15 then return { succes=false, erreur="Commande expiree : rien execute." } end
        if not reviewPanel or executionReview then return { succes=false, erreur="Une confirmation Studio est deja ouverte." } end
        local previous = plugin:GetSetting("LunaExecutedCommands") or {}
        if type(previous) ~= "table" then return { succes=false, erreur="Protection anti-repetition invalide : rien execute." } end
        if previous[commandId] then return { succes=false, erreur="Commande deja tentee : aucun nouvel effet execute. Verifie le lieu avant de relancer." } end
        dock.Enabled = true
        executionReview = { approved=nil }
        reviewTitle.Text = tostring(p.description or "Execution Luau") .. " — code puissant, relis-le avant d'autoriser."
        reviewCode.Text = p.code
        reviewPanel.Visible = true
        local deadline = os.clock() + 60
        while executionReview and executionReview.approved == nil and running and os.clock() < deadline and os.time() < p.expiresAt - 15 do task.wait(0.1) end
        local approved = executionReview and executionReview.approved == true
        executionReview = nil
        reviewPanel.Visible = false
        if not approved then return { succes=false, erreur="Execution refusee ou confirmation expiree ; rien execute." } end
        if os.time() >= p.expiresAt - 15 then return { succes=false, erreur="Commande expiree pendant la confirmation : rien execute." } end
        if RunService:IsRunning() then return { succes=false, erreur="Un test a commence pendant la confirmation ; rien execute." } end
        -- Persist before execution: losing the network reply must not replay side effects.
        previous[commandId] = os.time()
        for id, timestamp in pairs(previous) do if type(timestamp) == "number" and os.time() - timestamp > 86400 then previous[id] = nil end end
        local saved, saveError = pcall(function() plugin:SetSetting("LunaExecutedCommands", previous) end)
        if not saved then return { succes=false, erreur="Protection anti-repetition indisponible : " .. tostring(saveError) } end
        local module = Instance.new("ModuleScript")
        module.Name = "LunaExecution_" .. commandId
        local editor = game:GetService("ScriptEditorService")
        local ok, err = pcall(function() editor:UpdateSourceAsync(module, function() return "return function()\\n" .. p.code .. "\\nend" end) end)
        if not ok then module:Destroy(); return { succes=false, erreur="Compilation refusee : " .. tostring(err) } end
        module.Parent = game:GetService("ServerStorage")
        local history = game:GetService("ChangeHistoryService")
        local recording = history:TryBeginRecording("Luna AI : execution Luau")
        if not recording then module:Destroy(); return { succes=false, erreur="Undo indisponible : rien execute." } end
        local finished, outcome, executionError = false, nil, nil
        local worker = task.spawn(function()
                local success, result = pcall(function() return require(module)() end)
                if success then outcome = tostring(result) else executionError = tostring(result) end
                finished = true
        end)
        local executionDeadline = os.clock() + 15
        while not finished and os.clock() < executionDeadline and running do task.wait(0.1) end
        if not finished then pcall(task.cancel, worker); executionError = "Execution interrompue apres 15 secondes ; des changements partiels peuvent exister." end
        module:Destroy()
        history:FinishRecording(recording, Enum.FinishRecordingOperation.Commit)
        if executionError then return { succes=false, erreur=executionError, changementsPartielsPossibles=true } end
        return { succes=true, resultat=string.sub(outcome or "nil", 1, 4000), message="Luau execute dans l'editeur ; Ctrl+Z pour les changements d'instances enregistrables." }
end
`;