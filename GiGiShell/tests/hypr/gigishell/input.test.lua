-- Gestos del touchpad (tres dedos) y teclado de fábrica.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function cargar()
  local m = T.nuevo()
  m.cargar("input")
  local gestos = {}
  for _, g in ipairs(m.gestos) do gestos[g.direction] = g end
  return m, gestos
end

local function deslizar(m, gestos, direccion)
  m.olvidar()
  gestos[direccion].action.finish()
  return #m.despachos == 0 and "nada" or m.despachos[1].nombre
end

T.caso("los cuatro gestos, todos con tres dedos", function()
  local m, gestos = cargar()
  T.igual(#m.gestos, 4)
  for _, g in ipairs(m.gestos) do T.igual(g.fingers, 3) end
  T.igual(gestos.horizontal.action, "workspace")
  T.igual(gestos.swipe.mods, "SUPER")
  assert(gestos.swipe.action, "redimensionar sin acción")
  T.igual({ m.opciones["input.kb_layout"], m.opciones["input.touchpad.natural_scroll"] }, { "es", true })
end)

T.caso("arriba maximiza, salvo una ventana sola que no estaba maximizada", function()
  local m, gestos = cargar()
  T.igual(deslizar(m, gestos, "up"), "nada", "sin ventana activa")
  local v = m.ventana()
  m.activa = v
  T.igual(deslizar(m, gestos, "up"), "nada", "ya ocupa todo: maximizarla no se vería")
  v.fullscreen = 1
  T.igual(deslizar(m, gestos, "up"), "window.fullscreen", "maximizada y sola: se puede restaurar")
  v.fullscreen = 0
  local otra = m.ventana()
  T.igual(deslizar(m, gestos, "up"), "window.fullscreen")
  T.igual(m.de("window.fullscreen")[1], { mode = "maximized" })
  otra.hidden = true
  T.igual(deslizar(m, gestos, "up"), "nada", "una ventana oculta no cuenta")
end)

T.caso("abajo alterna flotante, salvo una ventana sola en mosaico", function()
  local m, gestos = cargar()
  T.igual(deslizar(m, gestos, "down"), "nada", "sin ventana activa")
  local v = m.ventana()
  m.activa = v
  T.igual(deslizar(m, gestos, "down"), "nada")
  v.floating = true
  T.igual(deslizar(m, gestos, "down"), "window.float", "sola pero flotante: se devuelve al mosaico")
  v.floating = false
  m.ventana()
  T.igual(deslizar(m, gestos, "down"), "window.float")
  T.igual(m.de("window.float")[1], { action = "toggle" })
end)

T.caso("si el redimensionado no carga, los otros gestos siguen", function()
  package.preload["gigishell.redimensionar-touchpad"] = function() error("roto") end
  local m, gestos = cargar()
  package.preload["gigishell.redimensionar-touchpad"] = nil
  T.igual({ #m.gestos, gestos.swipe == nil, gestos.up ~= nil, gestos.down ~= nil }, { 3, true, true, true })
end)

T.fin()
