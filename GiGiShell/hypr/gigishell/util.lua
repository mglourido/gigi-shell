-- Utilidades compartidas por todos los módulos del config Lua.
--
-- La regla de oro aquí es la trampa nº 1 de la migración: un error de Lua sin
-- capturar deja el compositor SIN ATAJOS (solo SUPER+Q de emergencia), y
-- `--verify-config` solo pilla errores de parseo, no de ejecución. Por eso todo
-- lo que pueda fallar (leer un JSON, cargar un módulo) pasa por pcall aquí, y un
-- fallo degrada a "esta pieza no se aplica + aviso visible", nunca a "sesión rota".
local json = require("gigishell.json")

local M = {}

M.HOGAR = os.getenv("HOME") or ""

-- Configuración compartida por AGS y los scripts, según XDG.
local xdg_config = os.getenv("XDG_CONFIG_HOME")
M.CONFIG_USUARIO = (xdg_config and xdg_config:sub(1, 1) == "/") and xdg_config or (M.HOGAR .. "/.config")

-- Hyprland antepone «directorio del archivo activo/?.lua» a package.path.
local hypr_xdg = M.CONFIG_USUARIO .. "/hypr"
M.DIR_CONFIG = package.path:match("^([^;]+)/%?%.lua") or hypr_xdg
-- Si solo se movió el archivo de entrada, los recursos siguen instalados en XDG.
local lanzador = io.open(M.DIR_CONFIG .. "/scripts/pedir-ags.sh", "r")
M.DIR_HYPR = lanzador and M.DIR_CONFIG or hypr_xdg
if lanzador then lanzador:close() end

function M.citar_shell(valor)
  return "'" .. valor:gsub("'", "'\\''") .. "'"
end

function M.script_hypr(nombre)
  return M.citar_shell(M.DIR_HYPR .. "/scripts/" .. nombre)
end

function M.en_xdg(ruta)
  return M.citar_shell(M.CONFIG_USUARIO .. "/" .. ruta)
end

--- Aviso en pantalla del propio compositor (no necesita daemon de notificaciones,
--- que en el arranque aún no existe). Color por defecto: rojo error.
---
--- `opts.crudo` quita el prefijo "[GiGiShell Lua]". El prefijo existe para que un
--- fallo del config se distinga de un aviso de cualquier otro programa, así que
--- sobra —y confunde, porque se lee como un error— en las confirmaciones
--- rutinarias de una función que el usuario acaba de invocar a propósito
--- (gigishell/ancla-escritorio.lua). Para avisos de fallo, sin tocar.
function M.notificar(texto, opts)
  opts = opts or {}
  pcall(function()
    hl.notification.create({
      text = (opts.crudo and "" or "[GiGiShell Lua] ") .. texto,
      timeout = opts.timeout or 10000,
      color = opts.color or "0xffcc4444",
    })
  end)
end

--- Contenido completo de un fichero, o nil si no existe / no se puede leer.
function M.leer_fichero(ruta)
  local f = io.open(ruta, "r")
  if not f then return nil end
  local contenido = f:read("*a")
  f:close()
  return contenido
end

--- JSON de disco → tabla. nil si el fichero falta o está corrupto (sin lanzar).
--- Un valor suelto (`5`, `true`) es JSON válido pero cuenta como corrupto: quien
--- lo lee lo indexa, y el error dejaba sin cargar los módulos que leen ese fichero.
function M.leer_json(ruta)
  local texto = M.leer_fichero(ruta)
  if not texto or texto == "" then return nil end
  local ok, v = pcall(json.decode, texto)
  if not ok or type(v) ~= "table" then return nil end
  return v
end

--- Clases de ventana que se tratan como juego en el compositor. Son dos formas del
--- MISMO criterio y hay que cambiarlas juntas: las reglas de ventana usan regex, y
--- Lua, sus propios patrones.
M.REGEX_CLASE_JUEGO = [[^(steam_app_.*|gamescope|.*\.exe)$]]
function M.es_clase_juego(clase)
  if type(clase) ~= "string" then return false end
  return clase:find("^steam_app_") ~= nil or clase == "gamescope" or clase:find("%.exe$") ~= nil
end

local _prefs_cache = nil
--- ~/.config/gigishell/preferences.json, cacheado durante esta ejecución del config
--- (cada `hyprctl reload` re-ejecuta el Lua desde cero, así que la caché no
--- envejece). Fichero ausente o corrupto → {} y cada consumidor aplica su default.
function M.prefs()
  if _prefs_cache == nil then
    _prefs_cache = M.leer_json(M.CONFIG_USUARIO .. "/gigishell/preferences.json") or {}
  end
  return _prefs_cache
end

--- Tope de ventanas en mosaico por escritorio (`maxVentanasEscritorio`, ausente
--- = 8; <= 0 = sin tope). Lo aplica gigishell/limite-ventanas.lua y lo respeta
--- gigishell/anclaje-temprano.lua antes de traer una ventana.
M.LIMITE_MOSAICO_DEFECTO = 8
function M.limite_mosaico()
  return tonumber(M.prefs().maxVentanasEscritorio) or M.LIMITE_MOSAICO_DEFECTO
end

--- Ventanas en mosaico de un escritorio: ni flotantes ni ocultas (`swallow`),
--- que no ocupan hueco del layout. `excluir`: address que no cuenta (la ventana
--- que se está decidiendo dónde poner).
function M.en_mosaico(ws_id, excluir)
  local n = 0
  local ok, ventanas = pcall(hl.get_workspace_windows, ws_id)
  if not ok or not ventanas then return 0 end
  for _, v in ipairs(ventanas) do
    if not v.floating and not v.hidden and v.address ~= excluir then n = n + 1 end
  end
  return n
end

--- require() protegido para módulos PROPIOS (versionados): si el módulo lanza,
--- se avisa en pantalla y se sigue con el resto del config — mejor un bloque de
--- config ausente que una sesión sin atajos.
function M.carga(nombre)
  local ok, res = pcall(require, nombre)
  if not ok then
    M.notificar("error cargando " .. nombre .. ": " .. tostring(res):sub(1, 200))
    return nil
  end
  return res
end

-- Aquí vivía carga_opcional(), el dofile protegido de los chunks que AGS
-- generaba (monitor-settings.lua, input-settings.lua). Ya no hay código
-- generado: los ajustes de la UI se leen de su JSON con M.leer_json() y los
-- aplican gigishell/pantalla.lua y gigishell/dispositivos.lua. Ver hypr/CLAUDE.md.

return M
