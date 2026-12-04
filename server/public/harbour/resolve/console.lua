-- Harbour Edit (Console version) — for the Mac App Store build of DaVinci Resolve.
-- 1) Drag your OBS replay files into the Media Pool.  2) Workspace > Console > Lua.  3) Paste all of this, press Enter.
local SECONDS  = 12      -- seconds kept from the end of each replay
local VERTICAL = false   -- true = 1080x1920 (TikTok / Shorts)
local RENDER   = true    -- export an MP4 next to the replays when done
local MINSTARS = 3       -- only used with a clip list
-- Optional clip list from Harbour Desk > Clips > Copy for Resolve (file|stars|tag|map|note per line):
local LIST = [[
]]

local R = resolve or Resolve()
local project = R:GetProjectManager():GetCurrentProject()
local mp = project:GetMediaPool()
local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
local function base(p) return (p:gsub("^.*[/\\]", "")) end

-- every clip in the media pool whose name starts with "Replay"
local clips = {}
local function walk(folder)
  for _, c in ipairs(folder:GetClipList() or {}) do
    local n = c:GetName() or ""
    if n:match("^Replay") then clips[#clips + 1] = { item = c, name = n } end
  end
  for _, sub in ipairs(folder:GetSubFolderList() or {}) do walk(sub) end
end
walk(mp:GetRootFolder())
table.sort(clips, function(a, b) return a.name < b.name end) -- OBS names contain the date and time

-- apply the pasted list (order, stars filter, notes)
if trim(LIST) ~= "" then
  local byName, out = {}, {}
  for _, c in ipairs(clips) do byName[c.name] = c end
  for line in (LIST .. "\n"):gmatch("([^\n]*)\n") do
    local f, st, tag, map, note = line:match("^([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$")
    local c = f and byName[base(trim(f))]
    if c and (tonumber(st) or 3) >= MINSTARS then c.stars, c.tag, c.map, c.note = tonumber(st) or 3, trim(tag), trim(map), trim(note); out[#out + 1] = c end
  end
  if #out > 0 then clips = out else print("Harbour Edit: list didn't match any Media Pool clip names, using all replays") end
end
if #clips == 0 then print("Harbour Edit: no clips named Replay... in the Media Pool. Drag your OBS replays in first.") return end

-- new timeline with a free name
local name, i = "Harbour highlights", 1
local tl = mp:CreateEmptyTimeline(name)
while not tl and i < 50 do i = i + 1; tl = mp:CreateEmptyTimeline(name .. " " .. i) end
if not tl then print("Harbour Edit: couldn't create a timeline") return end
name = tl:GetName(); project:SetCurrentTimeline(tl)
pcall(function()
  tl:SetSetting("useCustomSettings", "1")
  tl:SetSetting("timelineResolutionWidth", VERTICAL and "1080" or "1920")
  tl:SetSetting("timelineResolutionHeight", VERTICAL and "1920" or "1080")
  tl:SetSetting("timelineInputResMismatchBehavior", "scaleToCrop")
end)

local COLORS = { [5] = "Orange", [4] = "Yellow", [3] = "Teal", [2] = "Blue", [1] = "Blue" }
local tlFps = tonumber(tl:GetSetting("timelineFrameRate")) or 60
local at, placed, folder = 0, 0, nil
for _, c in ipairs(clips) do
  local fps = tonumber(c.item:GetClipProperty("FPS")) or tlFps
  local frames = tonumber(c.item:GetClipProperty("Frames")) or 0
  local s = math.max(0, frames - math.floor(SECONDS * fps))
  local e = math.max(s + 1, frames - 1)
  local r = mp:AppendToTimeline({ { mediaPoolItem = c.item, startFrame = s, endFrame = e } })
  if r and r[1] then
    placed = placed + 1
    pcall(function() r[1]:SetClipColor(COLORS[c.stars or 3]) end)
    local label = (c.tag and c.tag ~= "" and c.tag or ("Clip " .. placed)) .. (c.stars and (" " .. string.rep("*", c.stars)) or "")
    local note = ((c.map or "") .. ((c.map and c.map ~= "" and c.note and c.note ~= "") and " - " or "") .. (c.note or ""))
    pcall(function() tl:AddMarker(at, "Orange", label, note ~= "" and note or c.name, 1) end)
    at = at + math.floor((e - s + 1) * tlFps / fps)
    folder = folder or (c.item:GetClipProperty("File Path") or ""):match("^(.*)[/\\]")
    print("  + " .. c.name)
  end
end
print(string.format("Harbour Edit: %d clip(s), about %d seconds, timeline \"%s\"", placed, math.floor(at / tlFps), name))

if RENDER and placed > 0 then
  local ok = pcall(function()
    project:SetCurrentRenderFormatAndCodec("mp4", "H264")
    local st = { SelectAllFrames = true, CustomName = name }
    if folder then st.TargetDir = folder end
    project:SetRenderSettings(st)
    project:AddRenderJob()
    project:StartRendering()
  end)
  print(ok and ("Harbour Edit: exporting " .. name .. ".mp4" .. (folder and (" to " .. folder) or "")) or "Harbour Edit: timeline ready - export it from the Deliver page")
end
