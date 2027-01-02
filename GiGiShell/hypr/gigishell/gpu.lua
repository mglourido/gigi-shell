-- Selecciona el perfil de GPU de esta máquina desde el fichero XDG local.
-- Perfiles y detección: docs/hyprland-modulos/config-lua/README.md#perfil-de-gpu.

local util = require("gigishell.util")

local VALIDOS = {
  ["laptop-hibrida"] = true,
  ["sobremesa-nvidia"] = true,
  ["sobremesa-amd"] = true,
  -- "no hay nada que configurar" también es una elección: sin este nombre, la
  -- única forma de decirlo era dejar el fichero ausente, y eso avisaba en cada
  -- inicio de sesión en cualquier máquina Intel/AMD. Ver gpu/integrada.lua.
  ["integrada"] = true,
}

local ruta = util.CONFIG_USUARIO .. "/gigishell/gpu-perfil"
local nombre = (util.leer_fichero(ruta) or ""):gsub("%s+", "")

if nombre == "" then
  util.notificar("sin perfil de GPU: escribe uno en " .. ruta
    .. " (laptop-hibrida | sobremesa-nvidia | sobremesa-amd | integrada)")
elseif not VALIDOS[nombre] then
  util.notificar("perfil de GPU desconocido: '" .. nombre .. "' (gpu-perfil)")
else
  util.carga("gigishell.gpu." .. nombre)
end
