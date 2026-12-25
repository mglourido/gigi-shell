-- GiGiShell.compactar(): escritorios ocupados consecutivos desde 1 sin perder al usuario.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.cargar("compactar")
  return m
end

local function ids(...)
  local r = {}
  for _, v in ipairs({ ... }) do r[#r + 1] = v.workspace.id end
  return r
end

T.caso("renumera sin mezclar, sigue al activo y deja el especial", function()
  local m = mundo()
  local a, b, c = m.ventana({ ws = 3 }), m.ventana({ ws = 3 }), m.ventana({ ws = 7 })
  local d, especial = m.ventana({ ws = 9 }), m.ventana({ ws = -99 })
  m.activo = 7
  GiGiShell.compactar()
  T.igual(ids(a, b, c, d, especial), { 1, 1, 2, 3, -99 })
  T.igual(m.activo, 2)
end)

T.caso("desde un escritorio vacío acaba en el último ocupado", function()
  local m = mundo()
  local a, b = m.ventana({ ws = 2 }), m.ventana({ ws = 5 })
  m.activo = 4
  GiGiShell.compactar()
  T.igual(ids(a, b), { 1, 2 })
  T.igual(m.activo, 2)
end)

T.caso("sin ventanas no hace nada, y un fallo de la API avisa sin lanzar", function()
  local m = mundo()
  m.activo = 4
  GiGiShell.compactar()
  T.igual(m.despachos, {})
  m.hl.get_workspaces = function() error("API cambiada") end
  GiGiShell.compactar()
  T.igual(#m.avisos, 1)
end)

T.fin()
