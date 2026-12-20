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