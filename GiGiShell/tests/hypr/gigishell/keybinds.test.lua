-- Las funciones que viven dentro de los atajos. Qué combinaciones existen y cómo las lee
-- Orion lo cubre tests/ags/modulos/orion/data/keybinds.parse.test.ts.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  m.kb = m.cargar("keybinds")
  return m
end

local function pulsar(m, teclas)
  local n = 0
  for _, b in ipairs(m.binds) do
    if b.teclas == teclas and type(b.accion) == "function" then
      b.accion()
      n = n + 1
    end
  end
  assert(n > 0, "sin bind con función: " .. teclas)
end

T.caso("normalizar iguala orden, separadores y mayúsculas", function()
  local n = mundo().kb.normalizar
  T.igual(n("SUPER + SHIFT + e"), n("shift super E"))
  T.igual(n("SUPER + E") ~= n("SUPER + SHIFT + E"), true)
  T.igual(n("XF86AudioMute"), "+XF86AUDIOMUTE")
end)

T.caso("solo el clic izquierdo repite combinación (un duplicado ejecutaría las dos)", function()
  local m = mundo()
  local veces, repetidas = {}, {}
  for _, b in ipairs(m.binds) do
    local c = m.kb.normalizar(b.teclas)
    veces[c] = (veces[c] or 0) + 1
    if veces[c] == 2 then repetidas[#repetidas + 1] = c end
  end
  T.igual(repetidas, { m.kb.normalizar("SUPER + mouse:272") })
end)

T.caso("mover la ventana a otro escritorio la sigue o no según Ajustes, sin recargar", function()
  local m = mundo()
  m.activa = m.ventana()
  pulsar(m, "SUPER + SHIFT + 3")
  T.igual({ m.activa.workspace.id, m.activo }, { 3, 3 })
  m.prefs('{"seguirVentanaAlMover":false}')
  pulsar(m, "SUPER + SHIFT + 0")
  T.igual({ m.activa.workspace.id, m.activo }, { 10, 3 })
  m.prefs("{rota")
  pulsar(m, "SUPER + SHIFT + 5")
  T.igual(m.activo, 5)
end)

T.caso("ALT + rueda recorre 1-10 y los extra en círculo", function()
  local m = mundo()
  m.ws(14)
  m.ws(-99)
  local function girar(desde, rueda)
    m.activo = desde
    pulsar(m, "SUPER + ALT + " .. rueda)
    return m.activo
  end
  T.igual(girar(1, "mouse_down"), 2)
  T.igual(girar(10, "mouse_down"), 14)
  T.igual(girar(14, "mouse_down"), 1)
  T.igual(girar(1, "mouse_up"), 14)
  T.igual(girar(-99, "mouse_down"), 1, "desde un especial")
  T.igual(girar(-99, "mouse_up"), 14)
end)

T.caso("cerrar todo el escritorio: un cliente que falla no frena al resto", function()
  local m = mundo()
  local a, b = m.ventana(), m.ventana()
  m.ventana({ ws = 2 })
  local despachar = m.hl.dispatch
  m.hl.dispatch = function(d)
    if d.arg.window == a then error("no responde") end
    despachar(d)
  end
  pulsar(m, "SUPER + CTRL + SHIFT + C")
  T.igual(m.de("window.close"), { { window = b } })
end)

T.caso("modo compacto va y vuelve a los valores de ventanas.lua", function()
  local m = mundo()
  local aspecto = m.cargar("ventanas").aspecto
  local function leer()
    local o = m.opciones
    return { o["general.gaps_in"], o["general.gaps_out"], o["general.border_size"], o["decoration.rounding"] }
  end
  local normal = { aspecto.gaps_in, aspecto.gaps_out, aspecto.border_size, aspecto.rounding }
  GiGiShell.toggle_gaps()
  T.igual(leer(), { 0, 0, 0, 0 })
  GiGiShell.toggle_gaps()
  T.igual(leer(), normal)
end)

T.caso("con los módulos sin cargar, botón y tapa conservan su acción de fábrica", function()
  local m = mundo()
  GiGiShell.boton_apagado, GiGiShell.tapa_cerrada = nil, nil
  pulsar(m, "XF86PowerOff")
  pulsar(m, "switch:on:Lid Switch")
  pulsar(m, "SUPER + S")
  pulsar(m, "SUPER + Tab")
  T.igual(m.ordenes, { "systemctl poweroff", "systemctl suspend" })
end)

T.caso("con la config entera, cada atajo con función se ejecuta y encuentra lo que llama", function()
  local m = T.nuevo()
  m.gigi("gpu-perfil", "integrada\n")
  dofile(T.RAIZ .. "/hypr/hyprland.lua")
  m.activa = m.ventana()
  m.ventana()
  m.ventana({ ws = 3 })
  local faltan = {}
  setmetatable(GiGiShell, { __index = function(_, nombre) faltan[#faltan + 1] = nombre end })
  local pulsados = 0
  for _, b in ipairs(m.binds) do
    if type(b.accion) == "function" then
      local ok, err = pcall(b.accion)
      T.igual(ok and "" or tostring(err), "", b.teclas)
      pulsados = pulsados + 1
    end
  end
  T.igual(pulsados > 30, true)
  T.igual(faltan, {})
end)

T.fin()
