-- La ventana single-instance de Steam viene al escritorio actual; nada más se teletransporta.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.cargar("traer-steam")
  m.activo = 2
  m.activa = m.ventana({ class = "steam" })
  return m
end

local function urgente(m, v)
  m.emitir("window.urgent", v)
  return v.workspace.id
end

T.caso("pedida desde Steam: viene, se enfoca y se eleva, sin mover la vista", function()
  local m = mundo()
  local chat = m.ventana({ class = "steam", ws = 3 })
  T.igual(urgente(m, chat), 2)
  T.igual(m.activo, 2)
  T.igual(m.activa, chat)
  T.igual(#m.de("window.bring_to_top"), 1)
end)

T.caso("ya estaba aquí: solo se eleva", function()
  local m = mundo()
  urgente(m, m.ventana({ class = "steam" }))
  T.igual(m.de("window.move"), {})
  T.igual(#m.de("window.bring_to_top"), 1)
end)

T.caso("un aviso de fondo no se trae: otra app, o Steam sin estar en Steam", function()
  local m = mundo()
  T.igual(urgente(m, m.ventana({ class = "mensajeria", ws = 3 })), 3)
  m.activa = m.ventana({ class = "editor" })
  T.igual(urgente(m, m.ventana({ class = "steam", ws = 3 })), 3)
  m.activa = nil
  T.igual(urgente(m, m.ventana({ class = "steam", ws = 3 })), 3)
  T.igual(m.despachos, {})
end)

T.caso("pedido desde la bandeja: trae cualquier app, una sola y durante el margen", function()
  local m = mundo()
  m.activa = nil
  GiGiShell.traer_pedido_bandeja()
  T.igual(urgente(m, m.ventana({ class = "mensajeria", ws = 3 })), 2)
  m.activa = nil
  T.igual(urgente(m, m.ventana({ class = "otra", ws = 3 })), 3, "el pedido ya se gastó")

  GiGiShell.traer_pedido_bandeja()
  local primero = m.timers[#m.timers]
  GiGiShell.traer_pedido_bandeja()
  primero.fn()
  m.activa = nil
  T.igual(urgente(m, m.ventana({ class = "mensajeria", ws = 3 })), 2, "un timer viejo no corta el nuevo")
  GiGiShell.traer_pedido_bandeja()
  m.vencer()
  m.activa = nil
  T.igual(urgente(m, m.ventana({ class = "mensajeria", ws = 3 })), 3, "caducado")
end)

T.caso("desde un especial no se trae; sin argumento usa la urgente; sin ninguna, nada", function()
  local m = mundo()
  local chat = m.ventana({ class = "steam", ws = 3 })
  m.activo = -99
  T.igual(urgente(m, chat), 3)
  m.activo = 2
  m.urgente = chat
  m.emitir("window.urgent", nil)
  T.igual(chat.workspace.id, 2)
  m.urgente = nil
  m.olvidar()
  m.emitir("window.urgent", nil)
  T.igual(m.despachos, {})
end)

T.fin()
