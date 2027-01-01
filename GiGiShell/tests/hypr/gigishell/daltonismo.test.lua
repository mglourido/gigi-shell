-- Filtro de color: el guardado se repone en cada recarga; lo inválido lo quita.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  m.escribir("config activa/scripts/pedir-ags.sh", "#!/bin/sh\n")
  m.escribir("config activa/shaders/daltonismo-protanopia.frag", "// inventado")
  package.path = m.hogar .. "/config activa/?.lua;" .. package.path
  m.cargar("daltonismo")
  return m
end

local function shader(m)
  local s = m.opciones["decoration.screen_shader"]
  return s and (s:match("[^/]+$") or "")
end

T.caso("sin argumento aplica el guardado, leído en el momento", function()
  local m = mundo('{"modoDaltonismo":"protanopia"}')
  GiGiShell.daltonismo()
  T.igual(shader(m), "daltonismo-protanopia.frag")
  m.prefs('{"modoDaltonismo":"ninguno"}')
  GiGiShell.daltonismo()
  T.igual(shader(m), "")
  T.igual(m.avisos, {})
end)

T.caso("modo desconocido quita el filtro y avisa; sin shader no toca el que había", function()
  local m = mundo()
  GiGiShell.daltonismo("protanopia")
  GiGiShell.daltonismo("tritanopia")
  T.igual(shader(m), "daltonismo-protanopia.frag")
  GiGiShell.daltonismo("../otro")
  T.igual(shader(m), "")
  T.igual(#m.avisos, 2)
end)

T.caso("preferencias rotas = sin filtro", function()
  for _, prefs in ipairs({ "{", "5", '{"modoDaltonismo":3}' }) do
    local m = mundo(prefs)
    GiGiShell.daltonismo()
    T.igual({ shader(m), m.avisos }, { "", {} }, prefs)
  end
end)

-- Los tres modos que ofrece Ajustes tienen su shader en el repo.
T.caso("cada modo válido tiene shader", function()
  for _, modo in ipairs({ "protanopia", "deuteranopia", "tritanopia" }) do
    local f = io.open(T.RAIZ .. "/hypr/shaders/daltonismo-" .. modo .. ".frag")
    T.igual(f ~= nil, true, modo)
    f:close()
  end
end)

T.fin()
