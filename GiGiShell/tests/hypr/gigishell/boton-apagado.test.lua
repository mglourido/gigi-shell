-- El botón físico de encendido: nunca puede quedarse muerto, y una acción drástica se
-- puede cancelar. Aquí nada se ejecuta: exec_cmd solo se anota.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs, preparar)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  if preparar then preparar(m) end
  m.boton = m.cargar("boton-apagado")
  return m
end

--- Órdenes relevantes, resumidas.
local function hecho(m)
  local r = {}
  for _, o in ipairs(m.ordenes) do
    o = o:gsub("'\\''", ""):gsub("'", "")
    r[#r + 1] = o:match("accion%-energia%.sh (%a+)")
      or o:match("pedir%-ags%.sh (cuenta%-atras%-cerrar)")
      or (o:match("pedir%-ags%.sh cuenta%-atras (%a+)") and "cuenta " .. o:match("cuenta%-atras (%a+)"))
      or o:match("(toggle%-power%-menu)") or o:match("(bloquear%.sh)")
      or o:match("pedir%-ags%.sh (suspend)") or o
  end
  return r
end

T.caso("por defecto apagar, con cuenta atrás que sale sola", function()
  local m = mundo()
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "cuenta apagar" })
  T.igual(m.timers[1].timeout, 5000)
  m.olvidar()
  m.vencer()
  T.igual(hecho(m), { "cuenta-atras-cerrar", "poweroff" })
end)

T.caso("segunda pulsación o el botón Cancelar: no pasa nada, ni al vencer", function()
  for _, cancelar in ipairs({ "boton_apagado", "boton_cancelar" }) do
    local m = mundo('{"botonApagado":"reiniciar"}')
    GiGiShell.boton_apagado()
    m.olvidar()
    GiGiShell[cancelar]()
    m.vencer()
    GiGiShell.boton_confirmar()
    T.igual(hecho(m), { "cuenta-atras-cerrar" }, cancelar)
  end
end)

T.caso("tras cancelar, la cuenta vieja no recorta la nueva; confirmar sale una sola vez", function()
  local m = mundo('{"botonApagado":"hibernar"}')
  GiGiShell.boton_apagado()
  local vieja = m.timers[1]
  GiGiShell.boton_apagado()
  GiGiShell.boton_apagado()
  m.olvidar()
  vieja.fn()
  T.igual(hecho(m), {})
  GiGiShell.boton_confirmar()
  GiGiShell.boton_confirmar()
  m.vencer()
  T.igual(hecho(m), { "cuenta-atras-cerrar", "hibernate" })
end)

T.caso("sin cuenta atrás: desactivada, bloqueada, rechazada o acción que no la pide", function()
  local m = mundo('{"botonCuentaAtras":false}')
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "poweroff" })

  m = mundo()
  m.popen["pidof hyprlock"] = "4242\n"
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "poweroff" })

  m = mundo('{"botonApagado":"hibernar"}')
  m.popen["BlockInhibited"] = 's "shutdown:sleep:idle"\n'
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "hibernate" })

  m = mundo()
  m.popen["BlockInhibited"] = 's "handle-power-key:sleep"\n'
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "cuenta apagar" }, "un inhibidor de suspensión no frena el apagado")

  m = mundo('{"botonApagado":"menu"}')
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "toggle-power-menu" })
  m = mundo('{"botonApagado":"bloquear"}')
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "bloquear.sh" })
  m = mundo('{"botonApagado":"pantalla"}')
  GiGiShell.boton_apagado()
  T.igual(m.de("dpms"), { { action = "off" } })
  m = mundo('{"botonApagado":"nada"}')
  GiGiShell.boton_apagado()
  T.igual({ m.ordenes, m.despachos }, { {}, {} })
end)

T.caso("bajo el bloqueo no se abre el menú ni se bloquea dos veces", function()
  for _, accion in ipairs({ "menu", "bloquear" }) do
    local m = mundo('{"botonApagado":"' .. accion .. '"}')
    m.popen["pidof hyprlock"] = "1\n"
    GiGiShell.boton_apagado()
    T.igual(m.ordenes, {}, accion)
  end
end)

T.caso("config rota o acción desconocida: la de fábrica", function()
  for _, prefs in ipairs({ "{", "5", '{"botonApagado":7}', '{"botonApagado":"explotar"}',
                           '{"botonApagado":"__index"}', '{"botonCuentaAtras":"no"}' }) do
    local m = mundo(prefs)
    GiGiShell.boton_apagado()
    T.igual(hecho(m), { "cuenta apagar" }, prefs)
  end
end)

T.caso("si algo interno lanza, el botón apaga y lo dice", function()
  local m = mundo()
  m.hl.timer = function() error("API cambiada") end
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "poweroff" })
  T.igual(#m.avisos, 1)
  m.olvidar()
  GiGiShell.boton_apagado()
  T.igual(hecho(m), { "poweroff" }, "no queda una cuenta fantasma")
end)

-- La orden de la cuenta atrás lleva comillas anidadas (sh -c, argumentos y un
-- `hyprctl eval` de reserva): se pasa por un shell de verdad con dobles.
T.caso("la orden del overlay llega entera a pedir-ags.sh y, si falla, confirma", function()
  local m = mundo(nil, function(entorno)
    entorno.escribir("config activa/scripts/pedir-ags.sh", "#!/bin/sh\n")
    package.path = entorno.hogar .. "/config activa/?.lua;" .. package.path
  end)
  GiGiShell.boton_apagado()
  local orden = m.ordenes[1]
  local registro = m.hogar .. "/llamadas"
  local doble = "#!/bin/sh\nfor a in \"$@\"; do printf '%s|' \"$a\"; done >>'" .. registro
    .. "'; echo >>'" .. registro .. "'\n"
  m.escribir("config activa/scripts/pedir-ags.sh", doble .. "exit 1\n")
  m.escribir("bin/hyprctl", doble .. "exit 0\n")
  local script = m.escribir("orden.sh", orden .. "\n")
  os.execute(string.format("chmod +x '%s/config activa/scripts/pedir-ags.sh' '%s/bin/hyprctl'", m.hogar, m.hogar))
  T.igual(os.execute(string.format("env -i HOME='%s' PATH='%s/bin:/usr/bin:/bin' sh '%s'",
    m.hogar, m.hogar, script)), true)
  local f = assert(io.open(registro))
  local lineas = {}
  for l in f:lines() do lineas[#lineas + 1] = l end
  f:close()
  T.igual(lineas, {
    'cuenta-atras|apagar|5|id=boton|ayuda=Vuelve a pulsar el botón de encendido para cancelar|'
      .. 'cancelar=hyprctl eval "GiGiShell.boton_cancelar()"|',
    'eval|GiGiShell.boton_confirmar()|',
  })
end)

T.caso("la tapa puede adelantar o anular la cuenta, y sabe si la había", function()
  local m = mundo()
  T.igual({ m.boton.confirmar_pendiente(), m.boton.cancelar_pendiente() }, { false, false })
  GiGiShell.boton_apagado()
  m.olvidar()
  T.igual(m.boton.confirmar_pendiente(), true)
  T.igual(hecho(m), { "cuenta-atras-cerrar", "poweroff" })
  GiGiShell.boton_apagado()
  m.olvidar()
  T.igual(m.boton.cancelar_pendiente(), true)
  m.vencer()
  T.igual(hecho(m), { "cuenta-atras-cerrar" })
end)

T.fin()
