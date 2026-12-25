-- Tope de ventanas en mosaico por escritorio: cuál se va y a dónde.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs)
  local m = T.nuevo()
  m.prefs(prefs or '{"maxVentanasEscritorio":2}')
  m.cargar("limite-ventanas")
  return m
end

local function llenar(m, ws, n)
  for _ = 1, n do m.ventana({ ws = ws }) end
end

local function abre(m, opciones)
  local v = m.ventana(opciones)
  m.emitir("window.open", v)
  return v
end

T.caso("la que rebasa el tope va al siguiente escritorio con sitio, y se la sigue", function()
  local m = mundo()
  llenar(m, 1, 2)
  llenar(m, 2, 2)
  local v = abre(m)
  T.igual(v.workspace.id, 3)
  T.igual(m.activo, 3)
end)

T.caso("justo en el tope no se mueve; flotantes y tragadas no cuentan ni se mueven", function()
  local m = mundo()
  m.ventana({ floating = true })
  m.ventana({ hidden = true })
  llenar(m, 1, 1)
  abre(m)
  abre(m, { floating = true })
  llenar(m, -99, 3)
  abre(m, { ws = -99 })
  T.igual(m.despachos, {})
end)

T.caso("sin hueco por arriba da la vuelta; todo lleno, se queda", function()
  local m = mundo()
  for id = 19, 20 do llenar(m, id, 2) end
  m.activo = 19
  T.igual(abre(m, { ws = 19 }).workspace.id, 1)

  m = mundo()
  for id = 1, 20 do llenar(m, id, 2) end
  T.igual(abre(m, { ws = 5 }).workspace.id, 5)
  T.igual(m.despachos, {})
end)

T.caso("por defecto son 8 y con 0 o negativo se apaga", function()
  local m = mundo("{}")
  llenar(m, 1, 7)
  T.igual(abre(m).workspace.id, 1)
  T.igual(abre(m).workspace.id, 2)
  for _, valor in ipairs({ 0, -1 }) do
    m = mundo('{"maxVentanasEscritorio":' .. valor .. "}")
    llenar(m, 1, 30)
    abre(m)
    T.igual(m.despachos, {}, "tope " .. valor)
  end
end)

T.fin()
