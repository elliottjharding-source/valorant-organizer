-- Harbour Edit (Console version) — for the Mac App Store build of DaVinci Resolve.
-- 1) Drag your OBS replay files into the Media Pool.  2) Workspace > Console > Lua.  3) Paste all of this, press Enter.
-- Cuts match the live round replay: kills less than GAP seconds apart play straight through,
-- longer gaps skip to PRE seconds before the next kill. Replays saved during one round are joined.
local SECONDS  = 12      -- replays without kill times: seconds kept from the end
local VERTICAL = false   -- true = 1080x1920 (TikTok / Shorts)
local RENDER   = true    -- export an MP4 next to the replays when done
local MINSTARS = 3       -- only used with a clip list
local PRE      = 3       -- seconds kept before a kill
local POST     = 2       -- seconds kept after a kill
local GAP      = 10      -- kills further apart than this: skip ahead to PRE seconds before the next one
local SETUP    = 8       -- include utility used up to this many seconds before a kill
local ZOOM     = 1.18    -- zoom punch on each kill (1 = off)
local FLASH    = true    -- white flash on each kill
-- Clip list from Harbour Desk (file|stars|tag|map|note|kill times|util name@time;...|saved at|round).
-- Times are seconds from the start, or negative = seconds before the end of the replay.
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

-- apply the pasted list (order, stars filter, notes, kill times, rounds)
if trim(LIST) ~= "" then
  local byName, out = {}, {}
  for _, c in ipairs(clips) do byName[c.name] = c end
  for line in (LIST .. "\n"):gmatch("([^\n]*)\n") do
    local fld = {}
    for x in (line .. "|"):gmatch("([^|]*)|") do fld[#fld + 1] = x end
    local c = #fld >= 2 and byName[base(trim(fld[1]))]
    if c then
      c.stars, c.tag, c.map, c.note = tonumber(fld[2]) or 3, trim(fld[3] or ""), trim(fld[4] or ""), trim(fld[5] or "")
      for k in (fld[6] or ""):gmatch("%-?[%d%.]+") do c.kills = c.kills or {}; c.kills[#c.kills + 1] = tonumber(k) end
      for name, k in (fld[7] or ""):gmatch("([^@;]+)@(%-?[%d%.]+)") do c.utils = c.utils or {}; c.utils[#c.utils + 1] = { name = trim(name), t = tonumber(k) } end
      c.saved, c.round = tonumber(fld[8] or ""), trim(fld[9] or "")
      if c.round == "" then c.round = nil end
      out[#out + 1] = c
    end
  end
  if #out > 0 then clips = out else print("Harbour Edit: list didn't match any Media Pool clip names, using all replays") end
end
if #clips == 0 then print("Harbour Edit: no clips named Replay... in the Media Pool. Drag your OBS replays in first.") return end

-- clip length and absolute times
for _, c in ipairs(clips) do
  c.fps = tonumber(c.item:GetClipProperty("FPS")) or 60
  c.frames = tonumber(c.item:GetClipProperty("Frames")) or 0
  c.dur = c.frames / c.fps
  local function abs(t) return t < 0 and c.dur + t or t end
  if c.kills then for n, k in ipairs(c.kills) do c.kills[n] = abs(k) end; table.sort(c.kills) end
  for _, u in ipairs(c.utils or {}) do u.t = abs(u.t) end
end

-- group into jobs: replays of one round are joined; anything else stands alone
local jobs, byRound = {}, {}
for _, c in ipairs(clips) do
  if c.round and c.saved then
    local j = byRound[c.round]
    if not j then j = { files = {}, stars = 0 }; byRound[c.round] = j; jobs[#jobs + 1] = j end
    j.files[#j.files + 1] = c
    j.stars = math.max(j.stars, c.stars or 3)
  else
    jobs[#jobs + 1] = { files = { c }, stars = c.stars or 3, single = true }
  end
end
-- stars filter (only with a list)
if trim(LIST) ~= "" then
  local keep = {}
  for _, j in ipairs(jobs) do if j.stars >= MINSTARS then keep[#keep + 1] = j end end
  jobs = keep
end
if #jobs == 0 then print("Harbour Edit: nothing rated " .. MINSTARS .. " stars or more") return end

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

-- zoom punch + white flash at each kill, as a Fusion comp on the clip (frames from the clip's first frame)
fxWarned = false
function effects(item, hits)
  local comp = item:AddFusionComp()
  if not comp then error("no comp") end
  comp:Lock()
  local mi, mo = comp:FindTool("MediaIn1"), comp:FindTool("MediaOut1")
  local a = comp:GetAttrs() or {}
  local base = a.COMPN_RenderStart or 0
  local last = mi
  if ZOOM > 1 then
    local xf = comp:AddTool("Transform")
    xf:ConnectInput("Input", last); last = xf
    xf:AddModifier("Size", "BezierSpline")
    xf:SetInput("Size", 1, base)
    for _, h in ipairs(hits) do
      local k = base + h
      xf:SetInput("Size", 1, k - 1)
      xf:SetInput("Size", ZOOM, k + 3)
      xf:SetInput("Size", 1 + (ZOOM - 1) * 0.35, k + 12)
      xf:SetInput("Size", 1, k + 22)
    end
  end
  if FLASH then
    local bc = comp:AddTool("BrightnessContrast")
    bc:ConnectInput("Input", last); last = bc
    bc:AddModifier("Gain", "BezierSpline"); bc:AddModifier("Brightness", "BezierSpline")
    bc:SetInput("Gain", 1, base); bc:SetInput("Brightness", 0, base)
    for _, h in ipairs(hits) do
      local k = base + h
      bc:SetInput("Gain", 1, k - 1); bc:SetInput("Brightness", 0, k - 1)
      bc:SetInput("Gain", 1.9, k); bc:SetInput("Brightness", 0.35, k)
      bc:SetInput("Gain", 1, k + 6); bc:SetInput("Brightness", 0, k + 6)
    end
  end
  mo:ConnectInput("Input", last)
  comp:Unlock()
end

-- put c from a to b (seconds in the file) on the timeline, with markers {t (file seconds), color, name, note}
local function place(c, a, b, stars, marks)
  local s = math.max(0, math.floor(a * c.fps))
  local e = math.min(c.frames - 1, math.floor(b * c.fps))
  if e <= s then return end
  local r = mp:AppendToTimeline({ { mediaPoolItem = c.item, startFrame = s, endFrame = e } })
  if not (r and r[1]) then return end
  placed = placed + 1
  pcall(function() r[1]:SetClipColor(COLORS[stars or 3]) end)
  local hits = {}
  for _, m in ipairs(marks) do
    local f = math.floor(m.t * c.fps)
    if f >= s and f <= e then
      local tf = math.floor((f - s) * tlFps / c.fps)
      pcall(function() tl:AddMarker(at + tf, m.color, m.name, m.note, 1) end)
      if m.color == "Red" then hits[#hits + 1] = tf end
    end
  end
  if #hits > 0 and (ZOOM > 1 or FLASH) then
    local ok = pcall(effects, r[1], hits)
    if not ok and not fxWarned then fxWarned = true; print("Harbour Edit: couldn't add zoom/flash (Fusion not available) - cuts and markers are still done") end
  end
  at = at + math.floor((e - s + 1) * tlFps / c.fps)
  folder = folder or (c.item:GetClipProperty("File Path") or ""):match("^(.*)[/\\]")
end

-- kill groups -> cuts {from, to}, same rule as the live replay
local function cuts(kills, utils)
  local out, g = {}, { kills[1] }
  local function flush()
    local a = g[1] - PRE
    for _, u in ipairs(utils) do if u.t < g[1] and g[1] - u.t <= SETUP then a = math.min(a, u.t - 1) end end
    out[#out + 1] = { a, g[#g] + POST }
  end
  for n = 2, #kills do
    if kills[n] - g[#g] > GAP then flush(); g = { kills[n] } else g[#g + 1] = kills[n] end
  end
  flush()
  return out
end

for _, j in ipairs(jobs) do
  local note
  if j.single then
    local c = j.files[1]
    note = ((c.map or "") .. ((c.map and c.map ~= "" and c.note and c.note ~= "") and " - " or "") .. (c.note or ""))
    if note == "" then note = c.name end
    local marks = {}
    for n, k in ipairs(c.kills or {}) do marks[#marks + 1] = { t = k, color = "Red", name = "Kill " .. n .. (#c.kills > 1 and ("/" .. #c.kills) or ""), note = note } end
    for _, u in ipairs(c.utils or {}) do marks[#marks + 1] = { t = u.t, color = "Blue", name = u.name, note = "Utility" } end
    if c.kills and #c.kills > 0 then
      for _, cut in ipairs(cuts(c.kills, c.utils or {})) do place(c, math.max(0, cut[1]), math.min(c.dur, cut[2]), j.stars, marks) end
    else
      local before = at
      place(c, math.max(0, c.dur - SECONDS), c.dur, j.stars, marks)
      if at > before then
        local label = (c.tag and c.tag ~= "" and c.tag or ("Clip " .. placed)) .. (c.stars and (" " .. string.rep("*", c.stars)) or "")
        pcall(function() tl:AddMarker(before, "Orange", label, note, 1) end)
      end
    end
    print("  + " .. c.name .. (c.kills and (" (" .. #c.kills .. " kill" .. (#c.kills == 1 and "" or "s") .. ")") or ""))
  else
    -- a round: real-time kills from every replay saved in it, without repeats
    local kills, utils = {}, {}
    for _, f in ipairs(j.files) do
      f.start = f.saved - f.dur
      for _, k in ipairs(f.kills or {}) do kills[#kills + 1] = f.start + k end
      for _, u in ipairs(f.utils or {}) do utils[#utils + 1] = { t = f.start + u.t, name = u.name } end
    end
    table.sort(kills); table.sort(utils, function(a, b) return a.t < b.t end)
    local K, U = {}, {}
    for _, k in ipairs(kills) do if #K == 0 or k - K[#K] > 0.5 then K[#K + 1] = k end end
    for _, u in ipairs(utils) do local p = U[#U]; if not p or p.name ~= u.name or u.t - p.t > 1 then U[#U + 1] = u end end
    local c1 = j.files[1]
    note = ((c1.map or "") ~= "" and c1.map .. " - " or "") .. #K .. " kill" .. (#K == 1 and "" or "s")
    local marks = {}
    for n, k in ipairs(K) do marks[#marks + 1] = { t = k, color = "Red", name = "Kill " .. n .. (#K > 1 and ("/" .. #K) or ""), note = note } end
    for _, u in ipairs(U) do marks[#marks + 1] = { t = u.t, color = "Blue", name = u.name, note = "Utility" } end
    if #K > 0 then
      local cur = nil
      for _, cut in ipairs(cuts(K, U)) do
        local from, to, guard = cut[1], cut[2], 0
        while from < to - 0.2 and guard < 10 do
          guard = guard + 1
          local later, cover = {}, {}
          for _, f in ipairs(j.files) do
            if f.saved > from + 0.5 then later[#later + 1] = f; if f.start <= from + 0.5 then cover[#cover + 1] = f end end
          end
          if #later == 0 then break end
          local f = nil
          for _, x in ipairs(cover) do if x == cur then f = cur end end
          if not f then for _, x in ipairs(cover) do if not f or x.saved > f.saved then f = x end end end
          if not f then for _, x in ipairs(later) do if not f or x.start < f.start then f = x end end end
          cur = f
          if from < f.start then from = f.start end
          local stop = math.min(to, f.saved)
          -- markers in this file's own time
          local fm = {}
          for _, m in ipairs(marks) do fm[#fm + 1] = { t = m.t - f.start, color = m.color, name = m.name, note = m.note } end
          place(f, from - f.start, stop - f.start, j.stars, fm)
          from = stop
        end
      end
    end
    print("  + round (" .. #j.files .. " replay" .. (#j.files == 1 and "" or "s") .. ", " .. #K .. " kill" .. (#K == 1 and "" or "s") .. ")")
  end
end
print(string.format("Harbour Edit: %d cut(s), about %d seconds, timeline \"%s\"", placed, math.floor(at / tlFps), name))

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
