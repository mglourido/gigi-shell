-- devices.json (Ajustes > Dispositivos) aplicado al compositor: límites y valores de fábrica.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function cargar(json)
  local m = T.nuevo()
  if json then m.gigi("devices.json", json) end
  m.cargar("dispositivos")
  return m
end

T.caso("sin fichero o corrupto no pisa lo de userprefs", function()
  for _, json in ipairs({ false, "{", "7" }) do
    local m = cargar(json or nil)
    T.igual({ m.configs, m.envs }, { {}, {} }, tostring(json))
  end
end)

T.caso("los números se recortan a su rango y los tipos raros caen al valor de fábrica", function()
  local m = cargar([[{"repeatRate":1000,"repeatDelay":-5,"sensitivity":7,"followMouse":2.6,
    "tamanoCursor":1,"mouseScrollFactor":0,"touchpadScrollFactor":"mucho","kbLayout":"  us  ",
    "accelProfile":"rara","numlock":"no","warpCambioMonitor":1}]])
  local o = m.opciones
  T.igual({ o["input.repeat_rate"], o["input.repeat_delay"], o["input.sensitivity"],
            o["input.follow_mouse"], o["input.scroll_factor"], o["input.touchpad.scroll_factor"] },
          { 100, 100, 1, 3, 0.1, 0.4 })
  T.igual({ o["input.kb_layout"], o["input.accel_profile"], o["input.numlock_by_default"],
            o["cursor.warp_on_monitor_change"], m.envs.XCURSOR_SIZE },
          { "us", "adaptive", true, 0, "16" })
end)

T.caso("el tema del puntero solo se exporta si es un nombre de directorio plausible", function()
  T.igual(cargar('{"temaCursor":"Tema-Inventado_2.0+"}').envs.HYPRCURSOR_THEME, "Tema-Inventado_2.0+")
  for _, malo in ipairs({ '""', '"a;b"', '"../x"', '"con espacio"', "5" }) do
    local envs = cargar('{"temaCursor":' .. malo .. "}").envs
    T.igual({ envs.XCURSOR_THEME, envs.HYPRCURSOR_THEME }, {}, malo)
  end
end)

-- Los defaults de Lua son una copia a mano de los de AGS: si divergen, una clave
-- ausente se ve de una forma en Ajustes y se aplica de otra.
T.caso("los valores de fábrica son los de DEFAULT_DEVICE_SETTINGS", function()
  local f = assert(io.open(T.RAIZ .. "/ags/servicios/dispositivos/configuracion.ts"))
  local bloque = f:read("*a"):match("DEFAULT_DEVICE_SETTINGS: DeviceSettings = (%b{})")
  f:close()
  assert(bloque, "no encuentro DEFAULT_DEVICE_SETTINGS: actualiza el test")
  local ags = {}
  for clave, valor in bloque:gmatch('(%w+): ([%w%."-]+)') do
    ags[clave] = tonumber(valor) or valor:match('^"(.*)"$') or (valor == "true")
  end
  local m = cargar("{}")
  local o = m.opciones
  local pares = {
    kbLayout = "input.kb_layout", kbVariant = "input.kb_variant", repeatRate = "input.repeat_rate",
    repeatDelay = "input.repeat_delay", numlock = "input.numlock_by_default",
    followMouse = "input.follow_mouse", sensitivity = "input.sensitivity",
    accelProfile = "input.accel_profile", forceNoAccel = "input.force_no_accel",
    leftHanded = "input.left_handed", mouseNaturalScroll = "input.natural_scroll",
    mouseScrollFactor = "input.scroll_factor",
    touchpadNaturalScroll = "input.touchpad.natural_scroll",
    touchpadScrollFactor = "input.touchpad.scroll_factor", tapToClick = "input.touchpad.tap_to_click",
    tapButtonMap = "input.touchpad.tap_button_map",
    disableWhileTyping = "input.touchpad.disable_while_typing",
    clickfinger = "input.touchpad.clickfinger_behavior",
    middleEmulation = "input.touchpad.middle_button_emulation", dragLock = "input.touchpad.drag_lock",
    warpCambioMonitor = "cursor.warp_on_monitor_change",
  }
  for clave, opcion in pairs(pares) do
    T.igual(o[opcion], ags[clave], clave)
  end
  T.igual(tonumber(m.envs.XCURSOR_SIZE), ags.tamanoCursor)
  T.igual(ags.temaCursor, "")
end)

T.fin()
