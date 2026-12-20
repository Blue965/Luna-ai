-- The behavior test injects the plugin functions at LUNA_TOOLS below.
local scripts = {}
local function script(name, source)
    return { Name=name, ClassName="Script", source=source,
        IsA=function(_, class) return class == "LuaSourceContainer" end,
        GetFullName=function() return "ServerScriptService." .. name end }
end
scripts.A = script("A", "local price = 10")
scripts.B = script("B", "local reward = 5")
local run = false
local failTarget = nil
local commits, cancels = 0, 0
RunService = { IsRunning=function() return run end }
Enum = { FinishRecordingOperation={Commit="Commit", Cancel="Cancel"} }
local editor = {
    GetEditorSource=function(_, target) return target.source end,
    UpdateSourceAsync=function(_, target, callback)
        if target == failTarget then error("write refused") end
        target.source = callback(target.source)
    end,
}
local history = {
    TryBeginRecording=function() return "recording" end,
    FinishRecording=function(_, _, operation)
        if operation == "Commit" then commits=commits+1 else cancels=cancels+1 end
    end,
}
local root = { FindFirstChild=function(_, name) return scripts[name] end }
game = {
    FindFirstChild=function(_, name) if name == "ServerScriptService" then return root end end,
    GetService=function(_, name)
        if name == "ScriptEditorService" then return editor end
        if name == "ChangeHistoryService" then return history end
        if name == "Selection" then return {Get=function() return {scripts.A} end, Set=function() end} end
        error("unexpected service " .. name)
    end,
}
-- LUNA_TOOLS
assert(tools.read({chemin="ServerScriptService/A"}).code == "local price = 10")
assert(tools.selection().selection[1].chemin == "ServerScriptService/A")
local result = tools.multi({edits={
    {chemin="ServerScriptService/A", ancien="price = 10", nouveau="price = 20"},
    {chemin="ServerScriptService/B", ancien="reward = 5", nouveau="reward = 6"},
}})
assert(result.succes and result.modifies == 2 and commits == 1)
assert(scripts.A.source == "local price = 20" and scripts.B.source == "local reward = 6")
result = tools.multi({edits={
    {chemin="ServerScriptService/A", ancien="price = 20", nouveau="price = 30"},
    {chemin="ServerScriptService/B", ancien="not present", nouveau="reward = 7"},
}})
assert(not result.succes and scripts.A.source == "local price = 20")
failTarget = scripts.B
result = tools.multi({edits={
    {chemin="ServerScriptService/A", ancien="price = 20", nouveau="price = 30"},
    {chemin="ServerScriptService/B", ancien="reward = 6", nouveau="reward = 7"},
}})
assert(not result.succes and result.retourArriere and scripts.A.source == "local price = 20" and cancels == 1)
failTarget = nil
local inserted = tools.insertBatch({scripts={
    {chemin="ServerScriptService", nom="A", type="Script", code="local price = 40"},
    {chemin="ServerScriptService", nom="B", type="Script", code="local reward = 8"},
}})
assert(inserted.succes and inserted.inseres == 2 and commits == 2)
assert(scripts.A.source == "local price = 40" and scripts.B.source == "local reward = 8")
failTarget = scripts.B
inserted = tools.insertBatch({scripts={
    {chemin="ServerScriptService", nom="A", type="Script", code="local price = 99"},
    {chemin="ServerScriptService", nom="B", type="Script", code="local reward = 99"},
}})
assert(not inserted.succes and inserted.retourArriere and scripts.A.source == "local price = 40" and cancels == 2)
failTarget = nil
inserted = tools.insertBatch({scripts={
    {chemin="ServerScriptService", nom="A", type="LocalScript", code="return 1"},
}})
assert(not inserted.succes and scripts.A.ClassName == "Script")
run = true
assert(not tools.multi({edits={{chemin="ServerScriptService/A", ancien="price = 20", nouveau="price = 99"}}}).succes)
run = false
assert(not tools.execute({code="return 4", description="test", expiresAt=os.time()+120}, "test-command").succes)
assert(not tools.execute({code="return 4", description="test", expiresAt=os.time()-1}, "expired-command").succes)
print("Plugin behavior: read, selection, batch commit, preflight, rollback, playtest guard and no unapproved execution passed")