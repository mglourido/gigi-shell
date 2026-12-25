-- Avisos de Steam: dos a la vez como mucho, relevo del primero y silencio con clic central.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.cargar("avisos-steam")
  m.regla = m.reglas[1]
  return m
end

local function aviso(m, x)
  local v = m.ventana({ class = "steam", title = "notificationtoasts_1_desktop",
                        at = { x = x or 0, y = 0 }, size = { x = 100, y = 50 } })
  m.emitir("window.open", v)
  return v
end

local function cerradas(m)
  local r = {}
  for _, a in ipairs(m.de("window.close")) do r[#r + 1] = a.window:gsub("^address:", "") end
  return r
end

local function se_va(m, v)
  m.quitar(v)
  m.emitir("window.close", v)
end

T.caso("el tercero se cierra al nacer y la regla que lo oculta solo vale con dos", function()
  local m = mundo()
  T.igual(m.regla.activa, false)
  aviso(m)
  T.igual(m.regla.activa, false)
  local b = aviso(m)
  T.igual(m.regla.activa, true)
  local c = aviso(m)
  T.igual(cerradas(m), { c.address })
  se_va(m, c)
  T.igual(m.regla.activa, true, "cerrar el bloqueado no descuenta")
  se_va(m, b)
  T.igual(m.regla.activa, false)
end)

T.caso("con dos, el primero se cierra al vencer; si alguno se va antes, no", function()
  local m = mundo()
  local a = aviso(m)
  aviso(m)
  m.vencer()
  T.igual(cerradas(m), { a.address })

  m = mundo()
  a = aviso(m)
  local b = aviso(m)
  se_va(m, b)
  m.vencer()
  T.igual(cerradas(m), {})
end)

T.caso("otras ventanas de Steam y de otras apps no cuentan", function()
  local m = mundo()
  for _, o in ipairs({ { class = "steam", title = "Lista de amigos" },
                       { class = "editor", title = "notificationtoasts_1" } }) do
    m.emitir("window.open", m.ventana(o))
    m.emitir("window.open", m.ventana(o))
    m.emitir("window.open", m.ventana(o))
  end
  T.igual({ m.despachos, m.regla.activa }, { {}, false })
end)

T.caso("clic central encima: cierra y silencia 10 s; fuera, no hace nada", function()
  local m = mundo()
  local a = aviso(m)
  m.cursor = { x = 100, y = 10 }
  GiGiShell.cerrar_aviso_steam()
  T.igual(cerradas(m), {}, "justo fuera del borde")
  m.cursor = { x = 99, y = 49 }
  GiGiShell.cerrar_aviso_steam()
  T.igual(cerradas(m), { a.address })
  T.igual(m.timers[1].timeout, 10000)
  se_va(m, a)
  m.olvidar()
  local b = aviso(m)
  T.igual(cerradas(m), { b.address })
  m.vencer()
  T.igual(m.regla.activa, false)
  m.olvidar()
  aviso(m)
  T.igual(cerradas(m), {})
end)

T.caso("si se solapan cierra el de encima; oculto, sin cursor o sin avisos, nada", function()
  local m = mundo()
  GiGiShell.cerrar_aviso_steam()
  aviso(m)
  local b = aviso(m)
  GiGiShell.cerrar_aviso_steam()
  m.cursor = { x = 1, y = 1 }
  b.workspace.visible = false
  GiGiShell.cerrar_aviso_steam()
  T.igual(m.despachos, {})
  b.workspace.visible = true
  GiGiShell.cerrar_aviso_steam()
  T.igual(cerradas(m), { b.address })
  T.igual(m.avisos, {})
end)

T.fin()
