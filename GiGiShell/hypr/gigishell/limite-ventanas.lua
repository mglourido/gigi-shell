-- Mueve una ventana nueva al primer escritorio con sitio cuando supera el tope de mosaicos.
-- Recuento y arbitraje con anclaje: docs/hyprland-modulos/ventanas/limite.md.

local util = require("gigishell.util")

-- El traslado va envuelto: la ventana se REINSERTA en el árbol del escritorio
-- destino y con dwindle:smart_split el eje de ese corte lo decidiría el
-- cuadrante del cursor, que aquí señala el escritorio LLENO del que viene, no
-- el destino. Ver gigishell/ventanas.lua. pcall + repliegue por la trampa nº 1.
local sin_smart_split = function(accion) return accion() end
do
  local ok, ventanas = pcall(require, "gigishell.ventanas")
  if ok and type(ventanas) == "table" and type(ventanas.sin_smart_split) == "function" then
    sin_smart_split = ventanas.sin_smart_split
  end
end

local SEGUIR = true      -- ver arriba: la ventana recién lanzada no se pierde
local WS_MAX = 20        -- techo del barrido de candidatos (ids normales)

-- El recuento y el tope viven en util: gigishell/anclaje-temprano.lua los
-- necesita igual para no traer una ventana a un escritorio lleno.
local en_mosaico = util.en_mosaico

--- Primer escritorio con sitio: hacia arriba desde el actual y, si no queda
--- ninguno, dando la vuelta por debajo. Un escritorio que aún no existe cuenta
--- como vacío (get_workspace_windows devuelve nada) y Hyprland lo crea al
--- mover, que es justo lo que se quiere. nil = no hay sitio en ningún lado.
local function hueco(desde, limite)
  for id = desde + 1, WS_MAX do
    if en_mosaico(id) < limite then return id end
  end
  for id = 1, desde - 1 do
    if en_mosaico(id) < limite then return id end
  end
  return nil
end

hl.on("window.open", function(ventana)
  -- `window.open` (no `window.open_early`) llega con las reglas YA aplicadas,
  -- así que `floating` es el valor definitivo y no el de antes de la regla.
  local ok, err = pcall(function()
    local limite = util.limite_mosaico()
    if limite <= 0 then return end            -- apagado explícito

    if not ventana or ventana.floating or ventana.hidden then return end
    local ws = ventana.workspace
    if not ws or ws.special or ws.id <= 0 then return end

    -- El recuento incluye a la recién llegada: con el tope en 8, la novena es
    -- la que se va.
    if en_mosaico(ws.id) <= limite then return end

    local destino = hueco(ws.id, limite)
    if not destino then return end            -- todo lleno: mejor apretujar que
                                              -- mandarla a un sitio igual de malo
    sin_smart_split(function()
      hl.dispatch(hl.dsp.window.move({
        workspace = destino,
        window = ventana,                     -- el OBJETO, no la address (ver compactar.lua)
        follow = SEGUIR,                      -- "silent" se dice follow = false
      }))
    end)
  end)
  if not ok then
    util.notificar("limite-ventanas: " .. tostring(err):sub(1, 200))
  end
end)
