-- Gesto de redimensionado: ventanas sin animación solo mientras dura.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local ETIQUETA = "gigishell-redimensionado-touchpad"

local function mundo()
  local m = T.nuevo()
  local gesto = m.cargar("redimensionar-touchpad")
  local despachar = m.hl.dispatch
  m.hl.dispatch = function(d)
    despachar(d)
    if d.nombre == "window.tag" then
      d.arg.window.tags[d.arg.tag:sub(2)] = d.arg.tag:sub(1, 1) == "+" or nil
    end
  end
  return m, gesto
end

local function marcadas(m)
  local r = {}
  for _, v in ipairs(m.ventanas) do
    if v.tags[ETIQUETA] then r[#r + 1] = v.address end
  end
  return r
end

local function mover(gesto, x, y) gesto.update({ delta = { x = x, y = y } }) end

T.caso("en mosaico marca las del mosaico, redimensiona y desmarca tras el último frame", function()
  local m, g = mundo()
  local a, b = m.ventana(), m.ventana()
  m.ventana({ floating = true })
  m.ventana({ hidden = true })
  m.activa = a
  g.start()
  T.igual(marcadas(m), { a.address, b.address })
  mover(g, 5, -3)
  mover(g, 0, 0)
  T.igual(m.de("window.resize"), { { x = 5, y = -3, relative = true } })
  g.finish()
  T.igual(#marcadas(m), 2, "todavía no")
  m.vencer()
  T.igual(marcadas(m), {})
end)

T.caso("flotante: solo ella; pantalla completa o sin ventana: nada", function()
  local m, g = mundo()
  m.ventana()
  m.activa = m.ventana({ floating = true })
  g.start()
  T.igual(marcadas(m), { m.activa.address })
  g.finish()
  m.vencer()
  m.activa = m.ventana({ fullscreen = 1 })
  g.start()
  mover(g, 5, 5)
  m.activa = nil
  g.start()
  mover(g, 5, 5)
  g.finish()
  T.igual(marcadas(m), {})
  T.igual(m.de("window.resize"), {})
end)

T.caso("si cambia la ventana activa o su estado, el gesto se corta", function()
  local m, g = mundo()
  local a, b = m.ventana(), m.ventana()
  m.activa = a
  g.start()
  m.activa = b
  mover(g, 5, 5)
  m.activa = a
  mover(g, 5, 5)
  T.igual(m.de("window.resize"), {})
  m.vencer()
  T.igual(marcadas(m), {})
end)

T.caso("empezar otro gesto antes de que venza la limpieza no le quita las marcas", function()
  local m, g = mundo()
  m.activa = m.ventana()
  g.start()
  g.finish()
  g.start()
  m.vencer()
  T.igual(marcadas(m), { m.activa.address })
end)

T.caso("sin timers o con un resize que lanza, no quedan ventanas sin animación", function()
  local m, g = mundo()
  m.activa = m.ventana()
  g.start()
  m.hl.timer = function() error("sin timers") end
  g.finish()
  T.igual(marcadas(m), {})
  g.start()
  local despachar = m.hl.dispatch
  m.hl.dispatch = function(d)
    if d.nombre == "window.resize" then error("API cambiada") end
    despachar(d)
  end
  mover(g, 5, 5)
  T.igual(marcadas(m), {})
  T.igual(#m.avisos, 1)
end)

T.caso("una recarga a mitad de gesto limpia las marcas", function()
  local m = T.nuevo()
  local v = m.ventana({ tags = { [ETIQUETA] = true } })
  m.cargar("redimensionar-touchpad")
  T.igual(m.de("window.tag"), { { tag = "-" .. ETIQUETA, window = v } })
end)

T.fin()
