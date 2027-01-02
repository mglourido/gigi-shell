-- Reduce temporalmente el blur global mientras una vista a pantalla completa está abierta.
-- Registro concurrente y restauración en reload: docs/hyprland-modulos/ventanas/opacidad.md.

local BLUR_SUAVE = { size = 3, passes = 2 }
-- Reponer al instante hace PARPADEAR el cierre: el fundido de salida de la capa dura unos 150 ms
-- (`layersOut` y `fadeLayersOut` en animaciones.lua) y, con el blur fuerte ya repuesto, lo que se
-- desvanece es de golpe otra imagen. Medido: el brillo saltaba de 23 a 25 a los 30 ms en vez de bajar
-- de 23 a 18 sin saltos. Hay que subir esto si esas animaciones se alargan.
local ESPERA_REPONER_MS = 200
local activas = {}
local base = nil
local util = require("gigishell.util")

local function intentar(nombre, accion)
  local ok, resultado = pcall(accion)
  if not ok then
    util.notificar("no se pudo " .. nombre .. ": " .. tostring(resultado):sub(1, 120))
  end
  return ok, resultado
end

local function restaurar_base()
  if base == nil then return end
  if intentar("restaurar el blur", function() hl.config({ decoration = { blur = base } }) end) then
    base = nil
  end
end

local function reponer()
  -- Puede haberse abierto otra vista durante la espera.
  if next(activas) ~= nil then return end
  restaurar_base()
end

-- Vistas que además quitan la transparencia de las ventanas sin foco mientras están abiertas
-- (`inactive_opacity`, GiGiShell.opacidad_forzada en ventanas.lua). Van aquí porque este es el
-- aviso de abrir y cerrar que ya manda AGS, incluido el de limpieza tras un AGS caído.
local OPACAS = { escritorios = true }

local function opacidad(quien, activar)
  if not OPACAS[quien] or not GiGiShell.opacidad_forzada then return end
  if activar then
    intentar("ajustar la opacidad", function() GiGiShell.opacidad_forzada(quien, true) end)
  else
    -- Mismo retraso que el blur: devolverla durante el fundido de salida también salta.
    local function liberar()
      if not activas[quien] then
        intentar("restaurar la opacidad", function() GiGiShell.opacidad_forzada(quien, false) end)
      end
    end
    if not intentar("programar la restauración de opacidad", function()
      hl.timer(liberar, { timeout = ESPERA_REPONER_MS, type = "oneshot" })
    end) then liberar() end
  end
end

function GiGiShell.blur_suave(quien, activar)
  activas[quien] = activar or nil
  opacidad(quien, activar)
  local alguna = next(activas) ~= nil
  if alguna and base == nil then
    local ok, valores = intentar("leer el blur", function()
      return { hl.get_config("decoration.blur.size"), hl.get_config("decoration.blur.passes") }
    end)
    if not ok then return end
    local size, passes = valores[1], valores[2]
    if type(size) ~= "number" or type(passes) ~= "number" then return end
    base = { size = size, passes = passes }
    if not intentar("aplicar el blur suave", function()
      hl.config({ decoration = { blur = BLUR_SUAVE } })
    end) then
      restaurar_base()
    end
  elseif not alguna and base ~= nil then
    if not intentar("programar la restauración del blur", function()
      hl.timer(reponer, { timeout = ESPERA_REPONER_MS, type = "oneshot" })
    end) then reponer() end
  end
end
