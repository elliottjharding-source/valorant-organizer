--[[
  Harbour Edit — builds a highlight timeline in DaVinci Resolve from your OBS replays.
  Install (Mac): put this file in
    ~/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility/
  Run: open a project in Resolve → Workspace → Scripts → Harbour Edit (ignore the .lua part).

  What it does:
    1. Finds replay files (names starting with "Replay") in your OBS recording folder.
    2. Keeps the last N seconds of each (the play is usually at the end of a replay).
    3. Optional: paste the "Copy for Resolve" list from the Harbour Desk Clips tab to pick
       clips, order them, skip low-rated ones and label them.
    4. Builds a new 16:9 or 9:16 timeline, adds a marker per clip with your note,
       and (optionally) exports an MP4.
]]

local resolve = resolve or Resolve()
local HOME = os.getenv("HOME") or ""

-- ---------- settings (editable in the dialog) ----------
local cfg = {
  folder = HOME .. "/Movies",
  todayOnly = true,
  seconds = 12,          -- seconds kept from the end of each replay
  minStars = 3,          -- used only when a clip list is pasted
  vertical = false,      -- true = 1080x1920 short
  render = true,
  name = "Harbour highlights " .. os.date("%Y-%m-%d %H%M"),
  list = "",
}

local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
local function basename(p) return (p:gsub("^.*[/\\]", "")) end
local function shq(s) return "'" .. s:gsub("'", "'\\''") .. "'" end

-- ---------- dialog ----------
local function ask()
  local ok, ui = pcall(function() return fu.UIManager end)
  if not ok or not ui then print("Harbour Edit: no dialog available, using defaults") return true end
  local disp = bmd.UIDispatcher(ui)
  local win = disp:AddWindow({ ID = "HarbourEdit", WindowTitle = "Harbour Edit", Geometry = { 200, 120, 560, 560 } },
    ui:VGroup{ Spacing = 6,
      ui:Label{ Text = "<b>Replay folder</b> (OBS → Settings → Output → Recording Path)" },
      ui:LineEdit{ ID = "Folder", Text = cfg.folder },
      ui:CheckBox{ ID = "Today", Text = "Only today's replays", Checked = cfg.todayOnly },
      ui:HGroup{ ui:Label{ Text = "Seconds kept from the end of each replay" }, ui:SpinBox{ ID = "Secs", Minimum = 3, Maximum = 120, Value = cfg.seconds } },
      ui:HGroup{ ui:Label{ Text = "Minimum stars (when a list is pasted)" }, ui:SpinBox{ ID = "Stars", Minimum = 1, Maximum = 5, Value = cfg.minStars } },
      ui:CheckBox{ ID = "Vertical", Text = "Vertical 9:16 (TikTok / Shorts / Reels)", Checked = cfg.vertical },
      ui:CheckBox{ ID = "Render", Text = "Export MP4 to the replay folder when done", Checked = cfg.render },
      ui:Label{ Text = "Timeline name" }, ui:LineEdit{ ID = "Name", Text = cfg.name },
      ui:Label{ Text = "Optional: paste “Copy for Resolve” from Harbour Desk → Clips" },
      ui:TextEdit{ ID = "List", PlaceholderText = "Replay 2026-12-04 20-14-07.mp4|5|Clutch|Lotus|1v3 with wall" },
      ui:HGroup{ ui:Button{ ID = "Cancel", Text = "Cancel" }, ui:Button{ ID = "Go", Text = "Build edit" } },
    })
  local go = false
  local itm = win:GetItems()
  function win.On.Go.Clicked()
    cfg.folder = trim(itm.Folder.Text):gsub("^~", HOME)
    cfg.todayOnly = itm.Today.Checked
    cfg.seconds = itm.Secs.Value
    cfg.minStars = itm.Stars.Value
    cfg.vertical = itm.Vertical.Checked
    cfg.render = itm.Render.Checked
    cfg.name = trim(itm.Name.Text) ~= "" and trim(itm.Name.Text) or cfg.name
    cfg.list = itm.List.PlainText or ""
    go = true; disp:ExitLoop()
  end
  function win.On.Cancel.Clicked() disp:ExitLoop() end
  function win.On.HarbourEdit.Close() disp:ExitLoop() end
  win:Show(); disp:RunLoop(); win:Hide()
  return go
end

-- ---------- find replays ----------
local function findReplays()
  local midnight = os.time{ year = tonumber(os.date("%Y")), month = tonumber(os.date("%m")), day = tonumber(os.date("%d")), hour = 0 }
  local files = {}
  -- BSD stat (macOS): "<mtime> <path>"
  local p = io.popen("stat -f '%m %N' " .. shq(cfg.folder) .. "/* 2>/dev/null")
  if p then
    for line in p:lines() do
      local t, path = line:match("^(%d+) (.+)$")
      local name = path and basename(path) or ""
      if t and name:match("^Replay") and (name:lower():match("%.mp4$") or name:lower():match("%.mov$") or name:lower():match("%.mkv$")) then
        if not cfg.todayOnly or tonumber(t) >= midnight then files[#files + 1] = { path = path, name = name, t = tonumber(t) } end
      end
    end
    p:close()
  end
  table.sort(files, function(a, b) return a.t < b.t end)
  return files
end

-- Pasted list: file|stars|tag|map|note  (one clip per line, in the order you want)
local function applyList(files)
  if trim(cfg.list) == "" then return files end
  local byName = {}
  for _, f in ipairs(files) do byName[f.name] = f end
  local out = {}
  for line in (cfg.list .. "\n"):gmatch("([^\n]*)\n") do
    local file, stars, tag, map, note = line:match("^([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$")
    if file then
      local f = byName[basename(trim(file))]
      if f and (tonumber(stars) or 3) >= cfg.minStars then
        f.stars, f.tag, f.map, f.note = tonumber(stars) or 3, trim(tag), trim(map), trim(note)
        out[#out + 1] = f
      end
    end
  end
  if #out == 0 then print("Harbour Edit: none of the pasted clips matched files in the folder — using all replays") return files end
  return out
end

local COLORS = { [5] = "Orange", [4] = "Yellow", [3] = "Teal", [2] = "Blue", [1] = "Blue" }

-- ---------- build ----------
local function main()
  if not resolve then print("Harbour Edit: run this from inside DaVinci Resolve (Workspace → Scripts).") return end
  if not ask() then return end

  local project = resolve:GetProjectManager():GetCurrentProject()
  if not project then print("Harbour Edit: open a project first.") return end
  local mp = project:GetMediaPool()

  local files = applyList(findReplays())
  if #files == 0 then
    print("Harbour Edit: no replay files found in " .. cfg.folder .. (cfg.todayOnly and " from today" or "") .. ".")
    return
  end
  print("Harbour Edit: " .. #files .. " clip(s)")

  -- own bin
  local root = mp:GetRootFolder()
  local bin = mp:AddSubFolder(root, cfg.name) or root
  mp:SetCurrentFolder(bin)

  local paths = {}
  for i, f in ipairs(files) do paths[i] = f.path end
  local items = mp:ImportMedia(paths) or {}
  local byName = {}
  for _, it in ipairs(items) do byName[it:GetName()] = it end

  local tl = mp:CreateEmptyTimeline(cfg.name)
  if not tl then print("Harbour Edit: could not create the timeline (name already used?)") return end
  project:SetCurrentTimeline(tl)
  pcall(function()
    tl:SetSetting("useCustomSettings", "1")
    if cfg.vertical then
      tl:SetSetting("timelineResolutionWidth", "1080"); tl:SetSetting("timelineResolutionHeight", "1920")
    else
      tl:SetSetting("timelineResolutionWidth", "1920"); tl:SetSetting("timelineResolutionHeight", "1080")
    end
    tl:SetSetting("timelineInputResMismatchBehavior", "scaleToCrop") -- fills a vertical frame from 16:9 gameplay
  end)

  local tlFps = tonumber(tl:GetSetting("timelineFrameRate")) or 60
  local placed, at = 0, 0
  for _, f in ipairs(files) do
    local it = byName[f.name]
    if not it then
      print("  skipped (not imported): " .. f.name)
    else
      local fps = tonumber(it:GetClipProperty("FPS")) or tlFps
      local frames = tonumber(it:GetClipProperty("Frames")) or 0
      local keep = math.floor(cfg.seconds * fps)
      local s = math.max(0, frames - keep)
      local e = math.max(s + 1, frames - 1)
      local res = mp:AppendToTimeline({ { mediaPoolItem = it, startFrame = s, endFrame = e } })
      local ti = res and res[1]
      if ti then
        placed = placed + 1
        pcall(function() ti:SetClipColor(COLORS[f.stars or 3] or "Teal") end)
        local label = (f.tag and f.tag ~= "" and f.tag or "Clip " .. placed) .. (f.stars and (" " .. string.rep("*", f.stars)) or "")
        local note = table.concat({ f.map or "", f.note or "" }, f.map and f.map ~= "" and f.note and f.note ~= "" and " — " or "")
        pcall(function() tl:AddMarker(at, "Orange", label, note ~= "" and note or f.name, 1) end)
        at = at + math.floor((e - s + 1) * tlFps / fps)
        print("  + " .. f.name)
      end
    end
  end

  print(string.format("Harbour Edit: placed %d clip(s), about %d seconds. Timeline: %s", placed, math.floor(at / tlFps), cfg.name))
  if placed == 0 then return end

  if cfg.render then
    local ok = pcall(function()
      project:SetCurrentRenderFormatAndCodec("mp4", "H264")
      project:SetRenderSettings({ SelectAllFrames = true, TargetDir = cfg.folder, CustomName = cfg.name })
      project:AddRenderJob()
      project:StartRendering()
    end)
    print(ok and ("Harbour Edit: exporting " .. cfg.name .. ".mp4 to " .. cfg.folder) or "Harbour Edit: timeline built; export it from the Deliver page.")
  end
end

main()
