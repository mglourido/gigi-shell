-- Asigna antes del primer frame las ventanas posteriores a su escritorio de lanzamiento.
-- Diseño y arbitraje con el tope de ventanas: docs/hyprland-modulos/ventanas/anclaje.md.

local util = require("gigishell.util")

local sin_smart_split = function(accion) return accion() end
do
  local ok, ventanas = pcall(require, "gigishell.ventanas")
  if ok and type(ventanas) == "table" and type(ventanas.sin_smart_split) == "function" then
    sin_smart_split = ventanas.sin_smart_split
  end
end

local TTL = 20          -- s; la observación de anclaje.py dura 15
local PROFUNDIDAD = 12  -- niveles de ancestros, igual que PID_MAX_DEPTH en anclaje.py

local pendientes = {}   -- [pid] = { ws = id, hasta = os.time() + TTL }

-- Lanzamientos que aún ESPERAN su primera ventana, con la pista de su programa
-- (`/usr/lib/firefox/firefox` -> "firefox"). Van ANTES que los pids: es la
-- regla 0 de `cede()` en anclaje.py. Dos Firefox lanzados seguidos: la ventana
-- del segundo la crea el proceso del primero, así que por pid iría al
-- escritorio del primero; la pista dice que es la que acabas de pedir.
local esperas = {}      -- [clave] = { pista = "firefox", ws = id, hasta = … }

--- `comm` del proceso en minúsculas (el kernel lo trunca a 15 caracteres).
local function comm_de(pid)
  local f = io.open("/proc/" .. pid .. "/comm", "r")
  if not f then return "" end
  local c = f:read("*l") or ""
  f:close()
  return c:lower()
end

--- Clave de la espera más reciente que casa con la ventana, o nil. Mismo
--- criterio que `casa_pista()` en anclaje.py: pista contra comm o clase.
local function espera_de(ventana, ahora)
  local mejor
  local comm, clase
  for clave, e in pairs(esperas) do
    if e.hasta < ahora then
      esperas[clave] = nil
    else
      comm = comm or comm_de(ventana.pid)
      clase = clase or (ventana.initial_class or ""):lower()
      if (e.pista:sub(1, 15) == comm or e.pista == clase)
          and (not mejor or clave > mejor) then
        mejor = clave
      end
    end
  end
  return mejor
end

--- Padre de un pid por /proc, o nil. El nombre del proceso va entre
--- paréntesis y puede llevar espacios y paréntesis: se parte tras el ÚLTIMO ")".
local function ppid(pid)
  local f = io.open("/proc/" .. pid .. "/stat", "r")
  if not f then return nil end
  local datos = f:read("*l")
  f:close()
  if not datos then return nil end
  local resto = datos:match(".*%)(.*)")
  if not resto then return nil end
  return tonumber(resto:match("^%s*%S+%s+(%d+)"))
end

--- Escritorio al que debe ir una ventana del proceso `pid`, o nil.
local function destino_de(pid, ahora)
  for p, e in pairs(pendientes) do
    if e.hasta < ahora then pendientes[p] = nil end
  end
  if next(pendientes) == nil then return nil end
  for _ = 1, PROFUNDIDAD do
    if not pid or pid <= 1 then return nil end
    local e = pendientes[pid]
    if e then return e.ws end
    pid = ppid(pid)
  end
  return nil
end

GiGiShell = GiGiShell or {}

--- Lo llama anclaje.py por `hyprctl eval` al fijar la identidad de la app.
function GiGiShell.anclar_pid(pid, ws)
  pid, ws = tonumber(pid), tonumber(ws)
  if not pid or pid <= 1 or not ws or ws <= 0 then return end
  pendientes[pid] = { ws = ws, hasta = os.time() + TTL }
end

--- Lo llama anclaje.py al terminar la observación.
function GiGiShell.soltar_pid(pid)
  pid = tonumber(pid)
  if pid then pendientes[pid] = nil end
end

--- Lo llama anclaje.py al crear el registro de un lanzamiento, ANTES del exec.
function GiGiShell.esperar_lanzamiento(clave, pista, ws)
  ws = tonumber(ws)
  if type(clave) ~= "string" or type(pista) ~= "string" or pista == ""
      or not ws or ws <= 0 then return end
  esperas[clave] = { pista = pista, ws = ws, hasta = os.time() + TTL }
end

--- Lo llama anclaje.py al fijar la identidad o al terminar.
function GiGiShell.fin_espera(clave)
  if clave then esperas[clave] = nil end
end

hl.on("window.open", function(ventana)
  if next(pendientes) == nil and next(esperas) == nil then return end
  local ok, err = pcall(function()
    if not ventana or not ventana.pid then return end
    local ws = ventana.workspace
    if not ws or ws.special or ws.id <= 0 then return end
    local ahora = os.time()
    local destino
    local clave = espera_de(ventana, ahora)
    if clave then
      -- La espera se consume: esta ventana ES la primera de ese lanzamiento.
      destino = esperas[clave].ws
      esperas[clave] = nil
    else
      destino = destino_de(ventana.pid, ahora)
    end
    if not destino or destino == ws.id then return end
    -- Si el destino está LLENO no se trae: limite-ventanas.lua la apartaría
    -- después SIGUIÉNDOLA (follow = true) y te arrastraría a otro escritorio.
    -- Se queda donde nació, igual que hace `_hueco_en()` en anclaje.py.
    -- Las flotantes no cuentan para el tope, así que siempre caben.
    local limite = util.limite_mosaico()
    if not ventana.floating and limite > 0
        and util.en_mosaico(destino, ventana.address) >= limite then
      return
    end
    sin_smart_split(function()
      hl.dispatch(hl.dsp.window.move({
        workspace = destino,
        window = ventana,      -- el OBJETO, no la address (ver compactar.lua)
        follow = false,        -- "silent": no arrastrar al usuario
      }))
    end)
  end)
  if not ok then
    util.notificar("anclaje-temprano: " .. tostring(err):sub(1, 200))
  end
end)
