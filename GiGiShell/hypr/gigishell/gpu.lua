-- Selector del perfil de GPU por máquina.
--
-- En hyprlang esto era "descomenta la línea de tu equipo" en hyprland.conf. Aquí
-- la elección es ESTADO LOCAL, no código versionado (mismo criterio que
-- docs/anadir-perfiles-por-equipo.md: la elección de cada máquina no viaja en
-- git): un fichero de texto plano con el nombre del perfil, fuera del repo.
--
--   echo sobremesa-nvidia > ${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil
--
-- Perfiles válidos = los módulos de gigishell/gpu/. Sin fichero o con un nombre
-- inválido NO se aplica ningún perfil y se avisa en pantalla: el compositor
-- arranca igualmente (fail-open, como la puerta del Wake Up), solo que sin las
-- variables de entorno/opciones de su GPU.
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
local contenido = util.leer_fichero(ruta)
local legado = util.HOGAR .. "/.config/gigishell/gpu-perfil"
if (not contenido or contenido == "") and ruta ~= legado then
  contenido = util.leer_fichero(legado)
end
local nombre = (contenido or ""):gsub("%s+", "")

if nombre == "" then
  util.notificar("sin perfil de GPU: escribe uno en " .. ruta
    .. " (laptop-hibrida | sobremesa-nvidia | sobremesa-amd | integrada)")
elseif not VALIDOS[nombre] then
  util.notificar("perfil de GPU desconocido: '" .. nombre .. "' (gpu-perfil)")
else
  util.carga("gigishell.gpu." .. nombre)
end
