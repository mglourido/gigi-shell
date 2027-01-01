-- El perfil de GPU lo elige un fichero local; nada ni nadie lo adivina.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function cargar(texto)
  local m = T.nuevo()
  if texto then m.gigi("gpu-perfil", texto) end
  m.cargar("gpu")
  return m
end

T.caso("cada perfil del repo se carga, con o sin salto de línea", function()
  for _, nombre in ipairs({ "laptop-hibrida", "sobremesa-nvidia", "sobremesa-amd", "integrada" }) do
    local m = cargar("  " .. nombre .. "\r\n")
    T.igual(m.avisos, {}, nombre)
    T.igual(package.loaded["gigishell.gpu." .. nombre] ~= nil, true, nombre)
  end
end)

T.caso("sin fichero, vacío o desconocido: avisa y no carga nada", function()
  for _, texto in ipairs({ false, "", "nvidia", "../env", "integrada # nota" }) do
    local m = cargar(texto or nil)
    T.igual(#m.avisos, 1, tostring(texto))
    T.igual({ m.envs, m.configs }, { {}, {} })
  end
end)

T.caso("lee la configuración XDG y conserva el perfil anterior si falta", function()
  local m = T.nuevo()
  m.entorno.XDG_CONFIG_HOME = m.hogar .. "/config personal"
  m.gigi("gpu-perfil", "integrada\n")
  m.cargar("gpu")
  T.igual(package.loaded["gigishell.gpu.integrada"] ~= nil, true)

  m = T.nuevo()
  m.entorno.XDG_CONFIG_HOME = m.hogar .. "/config personal"
  m.gigi("gpu-perfil", "laptop-hibrida\n")
  m.escribir("config personal/gigishell/gpu-perfil", "sobremesa-amd\n")
  m.cargar("gpu")
  T.igual(package.loaded["gigishell.gpu.sobremesa-amd"] ~= nil, true)
end)

T.fin()
