/**
 * Source du plugin officiel Luna AI pour Roblox Studio.
 *
 * Le plugin est un simple fichier .lua à déposer dans le dossier Plugins de
 * Studio. Il ne fait AUCUN appel sortant compliqué : il sonde le serveur Luna
 * toutes les 2 secondes (HTTPS, comme un navigateur), exécute les commandes
 * reçues (playtest, arborescence…) et renvoie les résultats + la console.
 *
 * L'URL du site Luna est injectée au téléchargement (paramètre ?origin=).
 */
import { STUDIO_EXTRA_SOURCE } from "@/server/studio-extra-source";
export function buildStudioPluginSource(origin?: string): string {
  const url = origin && /^https?:\/\/[^\s"'<>]+$/i.test(origin) ? origin.replace(/\/+$/, "") : "https://LUNA-A-TU-REMPLIR.example";
  return `--[[
    Luna AI - Plugin officiel Roblox Studio
    =======================================
    INSTALLATION
      1. Ouvre ce fichier et Roblox Studio.
      2. Plugins > "Plugins Folder" : copie ce fichier dedans (ou place-le
         manuellement dans le dossier Plugins de ton système).
      3. Redemarre Studio : un bouton "Luna AI" apparait dans l'onglet Plugins.
    CONFIGURATION
      1. Sur le site Luna AI : Chat Luna > bouton "Roblox Studio".
      2. Copie l'URL du site et le code de jumelage (6 caracteres).
      3. Colle-les dans ce panneau puis clique "Connecter".
    SECURITE
      - Le plugin ne fait que repondre aux commandes de TON compte Luna.
      - Aucun port ouvert, aucune extension browser : simple polling HTTPS.
]]

local HttpService = game:GetService("HttpService")
local LogService = game:GetService("LogService")
local RunService = game:GetService("RunService")

local LUNA_URL = "${url}"
local POLL_INTERVAL = 1
local MAX_LOGS_BUFFER = 60

local config = { url = LUNA_URL, code = "" }
local logBuffer = {}
local running = false
local sessionId = 0
local lastStatus = "Non connecte"
local dock
local inFlight = {}
local commandResults = {}
local mutationBusy = false

local globalVersion = version
local function studioVersion()
        local ok, v = pcall(function() return globalVersion() end)
        return ok and tostring(v) or "?"
end

pcall(function()
        local savedUrl = plugin:GetSetting("LunaUrl")
        local savedCode = plugin:GetSetting("LunaCode")
        if type(savedUrl) == "string" and savedUrl ~= "" and LUNA_URL:find("LUNA%-A%-TU%-REMPLIR") then
                config.url = savedUrl
        end
        if type(savedCode) == "string" then
                config.code = savedCode
        end
end)

-- ============================================================
-- Journalisation : on capte la sortie de Studio (erreurs, prints)
-- ============================================================

LogService.MessageOut:Connect(function(message, messageType)
        local level = "Info"
        if messageType == Enum.MessageType.MessageWarning then
                level = "Warning"
        elseif messageType == Enum.MessageType.MessageError then
                level = "Error"
        end
        table.insert(logBuffer, { level = level, message = string.sub(tostring(message), 1, 1900) })
        while #logBuffer > MAX_LOGS_BUFFER do
                table.remove(logBuffer, 1)
        end
end)

-- ============================================================
-- Commandes executes pour Luna
-- ============================================================

local function buildHierarchy()
        local lines = {}
        local services = { "Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService" }
        local function walk(instance, depth)
                if depth > 4 or #lines > 420 then return end
                table.insert(lines, string.rep("  ", depth) .. instance.Name .. " [" .. instance.ClassName .. "]")
                for _, child in ipairs(instance:GetChildren()) do
                        walk(child, depth + 1)
                end
        end
        for _, name in ipairs(services) do
                local svc = game:FindFirstChild(name)
                if svc then
                        table.insert(lines, name .. " [" .. svc.ClassName .. "]")
                        for _, child in ipairs(svc:GetChildren()) do
                                walk(child, 1)
                        end
                        table.insert(lines, "")
                end
        end
        return table.concat(lines, "\\n")
end

local function insertScript(p)
        local chemin = tostring(p.chemin or "")
        local nom = tostring(p.nom or "")
        local classe = tostring(p.type or "Script")
        local code = tostring(p.code or "")
        if classe ~= "Script" and classe ~= "LocalScript" and classe ~= "ModuleScript" then classe = "Script" end
        if chemin == "" or nom == "" then
                return { succes = false, erreur = "Chemin ou nom manquant." }
        end
        local parts = string.split(chemin, "/")
        if #parts == 1 then parts = string.split(chemin, ".") end
        local okService, parent = pcall(function() return game:GetService(parts[1]) end)
        if not okService or not parent then parent = game:FindFirstChild(parts[1]) end
        if not parent then
                return { succes = false, erreur = "Service introuvable : " .. parts[1] }
        end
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
                        if recording then pcall(function() ChangeHistoryService:FinishRecording(recording, Enum.FinishRecordingOperation.Cancel) end) end
                        return { succes = false, erreur = "Ecriture du code refusee : " .. tostring(err) }
                end
        end
        target.Parent = parent
        if recording then pcall(function() ChangeHistoryService:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end) end
        pcall(function() game:GetService("Selection"):Set({ target }) end)
        print("[Luna AI] " .. classe .. " insere : " .. target:GetFullName())
        return { succes = true, message = classe .. " insere", chemin = target:GetFullName() }
end

${STUDIO_EXTRA_SOURCE}

local function handleCommand(cmd)
        local kind = cmd.type
        if kind == "playtest_start" then
                if RunService:IsRunning() then
                        return { succes = true, message = "Un test est deja en cours." }
                end
                -- ExecutePlayModeAsync bloque jusqu'a la fin du test : on le lance a part.
                local started = pcall(function()
                        local StudioTestService = game:GetService("StudioTestService")
                        task.spawn(function()
                                pcall(function() StudioTestService:ExecutePlayModeAsync({}) end)
                        end)
                end)
                if not started then
                        local ok, err = pcall(function() RunService:Run() end)
                        if not ok then
                                return { succes = false, erreur = "Impossible de lancer le test : " .. tostring(err) }
                        end
                end
                return { succes = true, message = "Playtest demarre dans Studio." }
        elseif kind == "playtest_stop" then
                local ok, err = pcall(function() RunService:Stop() end)
                if not ok then
                        return { succes = false, erreur = "Arrete le test avec le bouton Stop de Studio (" .. tostring(err) .. ")" }
                end
                return { succes = true, message = "Playtest arrete." }
        elseif kind == "get_info" then
                return { succes = true, lieu = game.Name, placeId = game.PlaceId }
        elseif kind == "get_hierarchy" then
                return { succes = true, lieu = game.Name, arbre = buildHierarchy() }
        elseif kind == "search_instances" then
                return searchInstances(cmd.payload or {})
        elseif kind == "inspect_instance" then
                return inspectInstance(cmd.payload or {})
        elseif kind == "audit_place" then
                return auditPlace()
        elseif kind == "insert_script" then
                return insertScript(cmd.payload or {})
        elseif kind == "insert_scripts" then
                return insertScripts(cmd.payload or {})
        elseif kind == "read_script" then
                return readScript(cmd.payload or {})
        elseif kind == "get_selection" then
                return readSelection()
        elseif kind == "multi_edit" then
                return multiEdit(cmd.payload or {})
        elseif kind == "create_objects" then
                return createObjects(cmd.payload or {})
        elseif kind == "execute_luau" then
                return executeLuau(cmd.payload or {}, cmd.id)
        end
        return { succes = false, erreur = "Commande inconnue : " .. tostring(kind) }
end

-- ============================================================
-- Statut (déclaré AVANT la boucle réseau : en Lua, une fonction
-- locale référencée avant sa déclaration compilerait en appel
-- global nil et ferait planter le plugin au premier poll)
-- ============================================================

local statusLabel

local function setStatus(text, ok)
        lastStatus = text
        if statusLabel then
                statusLabel.Text = (ok and "[OK] " or "") .. text
                statusLabel.TextColor3 = ok and Color3.fromRGB(80, 220, 130) or Color3.fromRGB(235, 90, 90)
        end
end

-- ============================================================
-- Reseau (polling HTTPS simple)
-- ============================================================

local function postJson(path, body)
        local okRequest, response = pcall(function()
                return HttpService:RequestAsync({
                        Url = config.url .. path,
                        Method = "POST",
                        Headers = { ["Content-Type"] = "application/json" },
                        Body = HttpService:JSONEncode(body),
                })
        end)
        if not okRequest then
                return nil, "Requete refusee : " .. tostring(response) .. " (autorise les requetes HTTP du plugin quand Studio le demande)"
        end
        if not response.Success then
                local err = "HTTP " .. tostring(response.StatusCode) .. " " .. tostring(response.ErrorMessage)
                if response.StatusCode == 404 then
                        err = err .. " - verifie l'URL du site Luna (copie-la a nouveau depuis le chat)"
                elseif response.StatusCode == 500 or response.StatusCode == 502 or response.StatusCode == 503 then
                        err = err .. " - le serveur Luna est temporairement indisponible : reessaie dans quelques minutes"
                elseif response.StatusCode == 0 then
                        err = err .. " - serveur injoignable : verifie ta connexion ou l'URL du site"
                end
                return nil, err
        end
        local ok, decoded = pcall(function() return HttpService:JSONDecode(response.Body) end)
        if not ok then return nil, "Reponse JSON invalide" end
        return decoded, nil
end

local function connectionLoop(mySession)
        while running and mySession == sessionId do
                local sending = logBuffer
                logBuffer = {}
                local body = {
                        pairingCode = config.code,
                        placeName = game.Name,
                        placeId = game.PlaceId,
                        studioVersion = studioVersion(),
                }
                if #sending > 0 then
                        body.logs = sending
                end
                local ok, err = pcall(function()
                        local data, requestError = postJson("/api/public/poll", body)
                        if not data then
                                -- On remet les logs non envoyes en tete pour ne rien perdre.
                                for i = #sending, 1, -1 do
                                        table.insert(logBuffer, 1, sending[i])
                                end
                                while #logBuffer > MAX_LOGS_BUFFER do
                                        table.remove(logBuffer, 1)
                                end
                                lastStatus = "Erreur reseau : " .. tostring(requestError)
                                setStatus(lastStatus, false)
                                return
                        end
                        if data.ok then
                                lastStatus = "Connecte - " .. game.Name
                                setStatus(lastStatus, true)
                                if data.commands then
                                        for _, cmd in ipairs(data.commands) do
                                                if not inFlight[cmd.id] then
                                                        inFlight[cmd.id] = true
                                                        local command = cmd
                                                        local commandCode = config.code
                                                        task.spawn(function()
                                                                local cached = commandResults[command.id]
                                                                if not cached then
                                                                        local mutating = command.type == "insert_script" or command.type == "insert_scripts" or command.type == "multi_edit" or command.type == "execute_luau"
                                                                        local cmdOk, result
                                                                        if command.payload and type(command.payload.expiresAt) == "number" and os.time() >= command.payload.expiresAt then
                                                                                cmdOk, result = true, { succes=false, erreur="Commande expiree : rien execute." }
                                                                        elseif mutating and mutationBusy then
                                                                                cmdOk, result = true, { succes=false, erreur="Une modification Studio est deja en cours." }
                                                                        else
                                                                                if mutating then mutationBusy = true end
                                                                                cmdOk, result = pcall(handleCommand, command)
                                                                                if mutating then mutationBusy = false end
                                                                        end
                                                                        cached = { ok=cmdOk, result=cmdOk and result or nil, erreur=not cmdOk and tostring(result) or nil }
                                                                        commandResults[command.id] = cached
                                                                end
                                                                pcall(function()
                                                                        postJson("/api/public/result", { pairingCode=commandCode, commandId=command.id, ok=cached.ok, result=cached.result, erreur=cached.erreur })
                                                                end)
                                                                inFlight[command.id] = nil
                                                        end)
                                                end
                                        end
                                end
                        else
                                lastStatus = "Refuse par le serveur : " .. tostring(data.error or "?")
                                setStatus(lastStatus, false)
                        end
                end)
                if not ok then
                        lastStatus = "Erreur plugin : " .. tostring(err)
                        setStatus(lastStatus, false)
                end
                task.wait(POLL_INTERVAL)
        end
end

-- ============================================================
-- Interface (bouton onglet Plugins + panneau)
-- ============================================================

local toolbar = plugin:CreateToolbar("Luna AI")
local toggleButton = toolbar:CreateButton("Luna AI", "Ouvrir le panneau de jumelage Luna AI", "rbxassetid://10723407389")

dock = plugin:CreateDockWidgetPluginGui(
        "LunaAIBridge",
        DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, true, false, 360, 300, 300, 220)
)
dock.Title = "Luna AI - Roblox Studio"

local function buildUi()
        local root = Instance.new("Frame")
        root.Size = UDim2.fromScale(1, 1)
        root.BackgroundColor3 = Color3.fromRGB(24, 24, 27)
        root.BorderSizePixel = 0
        root.Parent = dock

        local layout = Instance.new("UIListLayout")
        layout.Padding = UDim.new(0, 8)
        layout.SortOrder = Enum.SortOrder.LayoutOrder
        layout.Parent = root

        local padding = Instance.new("UIPadding")
        padding.PaddingTop = UDim.new(0, 12)
        padding.PaddingLeft = UDim.new(0, 12)
        padding.PaddingRight = UDim.new(0, 12)
        padding.Parent = root

        local title = Instance.new("TextLabel")
        title.Size = UDim2.new(1, 0, 0, 22)
        title.BackgroundTransparency = 1
        title.Font = Enum.Font.GothamBold
        title.TextSize = 16
        title.TextColor3 = Color3.fromRGB(220, 200, 255)
        title.TextXAlignment = Enum.TextXAlignment.Left
        title.Text = "Luna AI - Pont Roblox Studio"
        title.LayoutOrder = 1
        title.Parent = root

        local function makeLabel(text, order)
                local label = Instance.new("TextLabel")
                label.Size = UDim2.new(1, 0, 0, 16)
                label.BackgroundTransparency = 1
                label.Font = Enum.Font.Gotham
                label.TextSize = 12
                label.TextColor3 = Color3.fromRGB(180, 180, 190)
                label.TextXAlignment = Enum.TextXAlignment.Left
                label.Text = text
                label.LayoutOrder = order
                label.Parent = root
                return label
        end

        makeLabel("URL du site Luna AI :", 2)

        local urlBox = Instance.new("TextBox")
        urlBox.Size = UDim2.new(1, 0, 0, 26)
        urlBox.BackgroundColor3 = Color3.fromRGB(39, 39, 42)
        urlBox.TextColor3 = Color3.fromRGB(235, 235, 240)
        urlBox.Font = Enum.Font.Code
        urlBox.TextSize = 13
        urlBox.Text = config.url
        urlBox.ClearTextOnFocus = false
        urlBox.LayoutOrder = 3
        urlBox.Parent = root

        makeLabel("Code de jumelage (6 caracteres) :", 4)

        local codeBox = Instance.new("TextBox")
        codeBox.Size = UDim2.new(1, 0, 0, 26)
        codeBox.BackgroundColor3 = Color3.fromRGB(39, 39, 42)
        codeBox.TextColor3 = Color3.fromRGB(235, 235, 240)
        codeBox.Font = Enum.Font.Code
        codeBox.TextSize = 16
        codeBox.Text = config.code
        codeBox.PlaceholderText = "ex : K7R2QN"
        codeBox.LayoutOrder = 5
        codeBox.Parent = root

        local connectButton = Instance.new("TextButton")
        connectButton.Size = UDim2.new(1, 0, 0, 30)
        connectButton.BackgroundColor3 = Color3.fromRGB(124, 58, 237)
        connectButton.TextColor3 = Color3.fromRGB(255, 255, 255)
        connectButton.Font = Enum.Font.GothamSemibold
        connectButton.TextSize = 14
        connectButton.Text = "Connecter"
        connectButton.LayoutOrder = 6
        connectButton.Parent = root

        statusLabel = Instance.new("TextLabel")
        statusLabel.Size = UDim2.new(1, 0, 0, 34)
        statusLabel.BackgroundTransparency = 1
        statusLabel.Font = Enum.Font.Gotham
        statusLabel.TextSize = 12
        statusLabel.TextWrapped = true
        statusLabel.TextXAlignment = Enum.TextXAlignment.Left
        statusLabel.TextColor3 = Color3.fromRGB(180, 180, 190)
        statusLabel.Text = "Non connecte"
        statusLabel.LayoutOrder = 7
        statusLabel.Parent = root

        connectButton.MouseButton1Click:Connect(function()
                local url = urlBox.Text:gsub("%s+$", ""):gsub("^%s+", "")
                local code = codeBox.Text:gsub("%s+$", ""):gsub("^%s+", ""):upper()
                if running then
                        running = false
                        sessionId += 1
                        connectButton.Text = "Connecter"
                        setStatus("Deconnecte", false)
                        return
                end
                if url == "" or #code ~= 6 then
                        setStatus("URL et code a 6 caracteres obligatoires.", false)
                        return
                end
                config.url = url
                config.code = code
                config.url = url:gsub("/+$", "")
                pcall(function()
                        plugin:SetSetting("LunaUrl", config.url)
                        plugin:SetSetting("LunaCode", config.code)
                end)
                running = true
                sessionId += 1
                connectButton.Text = "Deconnecter"
                setStatus("Connexion en cours...", false)
                task.spawn(connectionLoop, sessionId)
        end)
end

buildUi()
-- Local execution review sits over the pairing panel; every request is reviewed.
reviewPanel = Instance.new("Frame")
reviewPanel.Size = UDim2.fromScale(1, 1)
reviewPanel.BackgroundColor3 = Color3.fromRGB(24, 24, 27)
reviewPanel.ZIndex = 20
reviewPanel.Visible = false
reviewPanel.Parent = dock
reviewTitle = Instance.new("TextLabel")
reviewTitle.Size = UDim2.new(1, -20, 0, 54)
reviewTitle.Position = UDim2.fromOffset(10, 8)
reviewTitle.BackgroundTransparency = 1
reviewTitle.TextColor3 = Color3.fromRGB(255, 210, 90)
reviewTitle.TextWrapped = true
reviewTitle.TextSize = 13
reviewTitle.Font = Enum.Font.GothamBold
reviewTitle.ZIndex = 21
reviewTitle.Parent = reviewPanel
local reviewScroll = Instance.new("ScrollingFrame")
reviewScroll.Size = UDim2.new(1, -20, 1, -112)
reviewScroll.Position = UDim2.fromOffset(10, 64)
reviewScroll.AutomaticCanvasSize = Enum.AutomaticSize.Y
reviewScroll.CanvasSize = UDim2.fromOffset(0, 0)
reviewScroll.BackgroundColor3 = Color3.fromRGB(12, 12, 14)
reviewScroll.ZIndex = 21
reviewScroll.Parent = reviewPanel
reviewCode = Instance.new("TextBox")
reviewCode.Size = UDim2.new(1, -12, 0, 0)
reviewCode.AutomaticSize = Enum.AutomaticSize.Y
reviewCode.BackgroundTransparency = 1
reviewCode.TextColor3 = Color3.fromRGB(230, 230, 235)
reviewCode.TextXAlignment = Enum.TextXAlignment.Left
reviewCode.TextYAlignment = Enum.TextYAlignment.Top
reviewCode.TextWrapped = true
reviewCode.MultiLine = true
reviewCode.ClearTextOnFocus = false
reviewCode.TextEditable = false
reviewCode.Font = Enum.Font.Code
reviewCode.TextSize = 12
reviewCode.ZIndex = 22
reviewCode.Parent = reviewScroll
for i, choice in ipairs({ {text="Autoriser et executer", approved=true}, {text="Refuser", approved=false} }) do
        local button = Instance.new("TextButton")
        button.Size = UDim2.new(0.5, -15, 0, 32)
        button.Position = UDim2.new((i - 1) * 0.5, 10, 1, -40)
        button.BackgroundColor3 = choice.approved and Color3.fromRGB(124, 58, 237) or Color3.fromRGB(55, 55, 60)
        button.TextColor3 = Color3.fromRGB(255, 255, 255)
        button.Text = choice.text
        button.Font = Enum.Font.GothamBold
        button.TextSize = 12
        button.ZIndex = 22
        button.Parent = reviewPanel
        local approved = choice.approved
        button.Activated:Connect(function() if executionReview then executionReview.approved = approved end end)
end
setStatus("Non connecte", false)

toggleButton.Click:Connect(function()
        dock.Enabled = not dock.Enabled
end)

plugin.Unloading:Connect(function()
        running = false
end)
`;
}
