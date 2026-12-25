-- Binds sordos: absorben SUPER+tecla libre sin pisar ningún atajo real.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  local kb = m.cargar("keybinds")
  local reales = {}
  for _, b in ipairs(m.binds) do reales[kb.normalizar(b.teclas)] = true end
  local antes = #m.binds
  m.cargar("nop-binds")
  local sordos = {}
  for i = antes + 1, #m.binds do sordos[kb.normalizar(m.binds[i].teclas)] = true end
  return sordos, reales, kb.normalizar
end

T.caso("cubre las libres y ninguna ocupada, sin preferencia = activado", function()
  local sordos, reales, n = mundo()
  for combo in pairs(sordos) do T.igual(reales[combo], nil, "sordo encima de " .. combo) end
  T.igual(sordos[n("SUPER + W")], true)
  T.igual(sordos[n("SUPER + Q")], nil)
  T.igual(sordos[n("SUPER + SHIFT + left")], nil, "registrada en minúsculas")
end)

T.caso("solo un false literal lo apaga", function()
  T.igual(next((mundo('{"absorberSuperSinAtajo":false}'))), nil)
  T.igual(next((mundo('{"absorberSuperSinAtajo":null}'))) ~= nil, true)
end)

T.fin()
