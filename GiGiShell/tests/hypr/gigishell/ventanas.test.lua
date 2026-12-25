-- Lo de ventanas.lua que otros llaman: opacidad forzada (ahorro, menú de escritorios y
-- Ajustes) y el envoltorio que apaga smart_split en inserciones sin ratón.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs, ahorro)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  if ahorro then m.gigi("opacidad-ventanas.json", ahorro) end
  m.v = m.cargar("ventanas")
  m.v.regla_opacidad("x", { class = "x" }, 1.0, 1.0)
  return m
end

--- { opacidad inactiva global, modo de la regla de app habilitada }
local function estado(m)
  local activas = {}
  for _, r in ipairs(m.reglas) do
    if r.activa then activas[#activas + 1] = r.regla.name:gsub("^x%-", "") end
  end
  assert(#activas == 1, "debe haber exactamente una variante activa")
  return { m.opciones["decoration.inactive_opacity"], activas[1] }
end

T.caso("los tres modos de Ajustes habilitan su variante; desconocido = predeterminado", function()
  local m = mundo()
  local normal = m.v.aspecto.inactive_opacity
  T.igual(estado(m), { normal, "predeterminado" })
  for modo, esperado in pairs({ desactivado = { 1.0, "desactivado" }, activado = { normal, "activado" },
                                raro = { normal, "predeterminado" } }) do
    GiGiShell.opacidad_inactivas(modo)
    T.igual(estado(m), esperado, modo)
  end
  T.igual(estado(mundo('{"opacidadVentanasInactivas":"desactivado"}')), { 1.0, "desactivado" })
end)

T.caso("ahorro y menú de escritorios se suman: opaco hasta que ninguno lo pida", function()
  local m = mundo('{"opacidadVentanasInactivas":"activado"}')
  GiGiShell.opacidad_ahorro(true)
  GiGiShell.opacidad_forzada("escritorios", true)
  GiGiShell.opacidad_forzada("escritorios", false)
  T.igual(estado(m), { 1.0, "desactivado" })
  GiGiShell.opacidad_ahorro(false)
  T.igual(estado(m), { m.v.aspecto.inactive_opacity, "activado" }, "vuelve el modo de Ajustes")
end)

T.caso("tras una recarga en ahorro sigue opaco; fichero raro = opacidad de siempre", function()
  T.igual(estado(mundo(nil, '{"forzada":true}')), { 1.0, "desactivado" })
  for _, texto in ipairs({ "{", "true", '{"forzada":"true"}', '{"forzada":1}' }) do
    local m = mundo(nil, texto)
    T.igual(estado(m), { m.v.aspecto.inactive_opacity, "predeterminado" }, texto)
  end
end)

T.caso("sin_smart_split restaura el valor aunque la acción falle, y relanza", function()
  local m = mundo()
  local durante
  GiGiShell.sin_smart_split(function() durante = m.opciones["dwindle.smart_split"] end)
  T.igual({ durante, m.opciones["dwindle.smart_split"] }, { false, true })
  T.igual(pcall(GiGiShell.sin_smart_split, function() error("x") end), false)
  T.igual(m.opciones["dwindle.smart_split"], true)
end)

T.fin()
