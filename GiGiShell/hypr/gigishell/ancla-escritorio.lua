-- Implementa el vaivén del escritorio ancla (`SUPER+S`).
-- Estado por sesión y formato: docs/hyprland-modulos/ventanas/ancla-escritorio.md.

local util = require("gigishell.util")

-- Un fichero de dos líneas: ancla y vuelta, con 0 = "ninguna". Texto plano y no
-- JSON porque son dos enteros: json.lua aquí solo sabe DECODIFICAR (no hay
-- encoder), así que escribirlo habría que hacerlo a mano igualmente.
local RUTA = (os.getenv("XDG_RUNTIME_DIR") or "/tmp") .. "/gigishell-ancla-escritorio"

-- Los escritorios especiales (id < 0, el scratchpad) quedan fuera: ni se anclan
-- ni se apuntan como sitio al que volver. No son una posición donde dejar al
-- usuario — el mismo criterio que gigishell/limite-ventanas.lua y compactar.lua.
local function id_actual()
  local ws = hl.get_active_workspace()
  if not ws or ws.special or (ws.id or 0) <= 0 then return nil end
  return ws.id
end

local function leer()
  local texto = util.leer_fichero(RUTA) or ""
  local ancla, vuelta = texto:match("^(-?%d+)%s+(-?%d+)")
  ancla, vuelta = tonumber(ancla) or 0, tonumber(vuelta) or 0
  -- Un id <= 0 en el fichero se trata como "ninguno", así que un fichero
  -- truncado o a medio escribir degrada a "no hay ancla" en vez de a un salto.
  return (ancla > 0 and ancla or nil), (vuelta > 0 and vuelta or nil)
end

local function guardar(ancla, vuelta)
  local f = io.open(RUTA, "w")
  if not f then return end
  f:write(("%d %d\n"):format(ancla or 0, vuelta or 0))
  f:close()
end

local function avisar(texto, color)
  util.notificar(texto, { timeout = 2000, color = color, crudo = true })
end

local VERDE = "0xff44cc88"
local GRIS  = "0xff888888"

--- Ancla el escritorio actual. Repetido sobre el que ya es ancla, lo desancla.
function GiGiShell.anclar_escritorio()
  pcall(function()
    local actual = id_actual()
    if not actual then return end

    local ancla = leer()
    if ancla == actual then
      guardar(nil, nil) -- desanclar se lleva por delante el sitio de vuelta
      avisar("escritorio " .. actual .. " desanclado", GRIS)
    else
      -- La vuelta se limpia al anclar: la que hubiera apuntaba al vaivén del
      -- ancla ANTERIOR y no significa nada respecto a esta.
      guardar(actual, nil)
      avisar("escritorio " .. actual .. " anclado  ·  SUPER+S para ir y volver", VERDE)
    end
  end)
end

--- Vaivén: fuera del ancla va a ella (apuntando de dónde vienes); en ella,
--- vuelve a ese sitio.
function GiGiShell.saltar_ancla()
  pcall(function()
    local actual = id_actual()
    if not actual then return end

    local ancla, vuelta = leer()

    -- Sin ancla, la primera pulsación ancla aquí en vez de no hacer nada. Un
    -- atajo mudo es exactamente lo que había antes con el scratchpad vacío: no
    -- pasaba nada y no había forma de saber si el atajo estaba roto.
    if not ancla then
      guardar(actual, nil)
      avisar("escritorio " .. actual .. " anclado  ·  SUPER+S para ir y volver", VERDE)
      return
    end

    if actual ~= ancla then
      guardar(ancla, actual)
      hl.dispatch(hl.dsp.focus({ workspace = ancla }))
      return
    end

    -- Ya estás en el ancla: volver. Sin sitio apuntado (acabas de anclar y no
    -- has saltado aún) no hay a dónde ir, y se dice — callar aquí es lo que
    -- hace parecer que el atajo está roto.
    if vuelta and vuelta ~= ancla then
      hl.dispatch(hl.dsp.focus({ workspace = vuelta }))
    else
      avisar("ancla en el escritorio " .. ancla .. "  ·  aún no hay sitio al que volver", GRIS)
    end
  end)
end

return {}
