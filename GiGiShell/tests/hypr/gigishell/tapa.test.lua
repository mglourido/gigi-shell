-- Qué hace cerrar la tapa: ante cualquier duda suspende, y abrirla enciende la pantalla.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs, monitores)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  for _, nombre in ipairs(monitores or { "eDP-1" }) do
    m.monitores[#m.monitores + 1] = type(nombre) == "table" and nombre or { name = nombre }
  end
  m.cargar("boton-apagado")
  m.tapa = m.cargar("tapa")
  return m
end

local function cerrar(m)
  GiGiShell.tapa_cerrada()
  local r = {}
  for _, o in ipairs(m.ordenes) do
    o = o:gsub("'\\''", ""):gsub("'", "")
    r[#r + 1] = o:match("pedir%-ags%.sh (suspension%-falsa%-entrar)") or o:match("pedir%-ags%.sh (suspend)")
      or o:match("accion%-energia%.sh (%a+)") or o:match("(bloquear%.sh)")
      or o:match("cuenta%-atras%-cerrar") or o
  end
  return r
end

T.caso("cada acción ofrecida, sin cuenta atrás", function()
  for accion, esperado in pairs({ suspender = "suspend", suspensionFalsa = "suspension-falsa-entrar",
      hibernar = "hibernate", apagar = "poweroff", bloquear = "bloquear.sh" }) do
    T.igual(cerrar(mundo('{"accionTapa":"' .. accion .. '"}')), { esperado }, accion)
  end
  local m = mundo('{"accionTapa":"pantalla"}')
  cerrar(m)
  T.igual(m.de("dpms"), { { action = "off" } })
  m = mundo('{"accionTapa":"nada"}')
  T.igual(cerrar(m), {})
end)

T.caso("ausente, rota o no ofrecida para la tapa = suspender", function()
  for _, prefs in ipairs({ "{}", "{", "5", '{"accionTapa":"reiniciar"}', '{"accionTapa":"menu"}',
                           '{"accionTapa":"cerrarSesion"}', '{"accionTapa":3}' }) do
    T.igual(cerrar(mundo(prefs)), { "suspend" }, prefs)
  end
  T.igual(cerrar(mundo()), { "suspend" })
end)

T.caso("con pantalla externa no hace nada, salvo que se desactive la excepción", function()
  T.igual(cerrar(mundo(nil, { "eDP-1", "HDMI-A-1" })), {})
  T.igual(cerrar(mundo(nil, { "DP-2" })), {})
  T.igual(cerrar(mundo(nil, { "LVDS-1", "DSI-1" })), { "suspend" })
  T.igual(cerrar(mundo(nil, {})), { "suspend" })
  T.igual(cerrar(mundo('{"tapaIgnorarConPantallaExterna":false}', { "eDP-1", "HDMI-A-1" })), { "suspend" })
  local m = mundo()
  m.hl.get_monitors = function() error("API cambiada") end
  T.igual(cerrar(m), { "suspend" })
end)

T.caso("un externo en espejo cuenta como extendido; uno desactivado o virtual, no", function()
  local espejo = { name = "HDMI-A-1", enabled = true, is_mirror = true }
  T.igual(cerrar(mundo(nil, { "eDP-1", espejo })), {})
  T.igual(cerrar(mundo(nil, { { name = "eDP-1", is_mirror = true }, "DP-2" })), {})
  T.igual(cerrar(mundo(nil, { "eDP-1", { name = "HDMI-A-1", enabled = false } })), { "suspend" })
  T.igual(cerrar(mundo(nil, { "eDP-1", "FALLBACK", "HEADLESS-2" })), { "suspend" })
end)

T.caso("con la cuenta atrás del botón en marcha, la tapa adelanta la acción del botón", function()
  local m = mundo('{"botonApagado":"reiniciar","accionTapa":"nada"}', { "eDP-1", "HDMI-A-1" })
  GiGiShell.boton_apagado()
  m.olvidar()
  T.igual(cerrar(m), { "cuenta-atras-cerrar", "reboot" })
  m.olvidar()
  T.igual(cerrar(m), {})
end)

T.caso("si algo interno lanza, suspende y lo dice", function()
  local m = mundo('{"accionTapa":"pantalla"}')
  m.hl.dispatch = function() error("API cambiada") end
  T.igual(cerrar(m), { "systemctl suspend" })
  T.igual(#m.avisos, 1)
  GiGiShell.tapa_abierta()
end)

T.caso("sin el módulo del botón sigue suspendiendo", function()
  local m = T.nuevo()
  package.preload["gigishell.boton-apagado"] = function() error("roto") end
  m.cargar("tapa")
  package.preload["gigishell.boton-apagado"] = nil
  GiGiShell.tapa_cerrada()
  T.igual(m.ordenes, { "systemctl suspend" })
end)

T.caso("abrir la tapa enciende, con la forma de tabla (la de cadena alterna)", function()
  local m = mundo('{"accionTapa":"nada"}')
  GiGiShell.tapa_abierta()
  T.igual(m.de("dpms"), { { action = "on" } })
end)

T.fin()
