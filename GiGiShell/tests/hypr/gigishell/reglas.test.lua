-- Reglas de ventana y de capa: el orden en que se declaran (la última que casa gana), sus nombres
-- y que cada regla de capa apunte a una capa que alguien crea de verdad. Ninguno de los tres
-- fallos da error: la regla deja de aplicarse.
local LS = io.popen -- el de verdad: T.nuevo() lo sustituye
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function cargar()
  local m = T.nuevo()
  m.cargar("reglas")
  local reglas, capas, orden = {}, {}, {}
  for i, r in ipairs(m.reglas) do reglas[r.regla.name], orden[r.regla.name] = r.regla, i end
  for _, c in ipairs(m.capas) do capas[#capas + 1] = c end
  return m, reglas, orden, capas
end

--- Junta en un campo lo que ponen todas las reglas de capa de un namespace.
local function capa(capas, nombre)
  local r = {}
  for _, c in ipairs(capas) do
    if c.match.namespace == nombre then
      for k, v in pairs(c) do
        if k ~= "name" and k ~= "match" then r[k] = v end
      end
    end
  end
  return r
end

T.caso("un blur rechazado no corta las reglas de las demás capas", function()
  local m = T.nuevo()
  local registrar = m.hl.layer_rule
  m.hl.layer_rule = function(spec)
    if spec.name == "orion-acrilico" then error("blur no disponible") end
    registrar(spec)
  end
  m.cargar("reglas")
  local nombres = {}
  for _, regla in ipairs(m.capas) do nombres[regla.name] = true end
  T.igual(nombres["quick-settings-acrilico"], true)
  T.igual(nombres["osd-acrilico"], true)
  assert(#m.avisos > 0)
end)

T.caso("los nombres de regla no se repiten (la segunda sustituiría a la primera)", function()
  local m = cargar()
  local vistos = {}
  for _, lista in ipairs({ m.reglas, m.capas }) do
    for _, r in ipairs(lista) do
      local nombre = (r.regla or r).name
      assert(nombre and not vistos[nombre], "regla sin nombre o repetida: " .. tostring(nombre))
      vistos[nombre] = true
    end
  end
end)

T.caso("Steam: todo flota menos la ventana principal, que se fija después", function()
  local _, reglas, orden = cargar()
  T.igual(reglas["steam-ventanas-secundarias"].float, true)
  T.igual(reglas["steam-principal-tiled"].float, false)
  T.igual(reglas["steam-principal-tiled"].match.title, "^Steam$")
  assert(orden["steam-principal-tiled"] > orden["steam-ventanas-secundarias"],
         "la ventana principal de Steam nacería flotante")
  local aviso = reglas["steam-avisos"]
  T.igual({ aviso.no_initial_focus, aviso.move }, { true, "monitor_w-window_w-8 monitor_h-window_h-8" })
end)

T.caso("ninguna regla usa porcentajes en size o move (muParser los descarta sin error)", function()
  local m = cargar()
  for _, r in ipairs(m.reglas) do
    for _, campo in ipairs({ "size", "move" }) do
      assert(not tostring(r.regla[campo] or ""):find("%%"), r.regla.name .. "." .. campo)
    end
  end
end)

T.caso("navegador, terminal y editor van opacos; el PiP, flotante y encima", function()
  local _, reglas = cargar()
  for _, nombre in ipairs({ "firefox-opacity", "kitty-opacity", "vscode-opacity" }) do
    local r = reglas[nombre .. "-predeterminado"]
    T.igual({ r.opacity, r.enabled }, { "1.00 override 1.00 override", true }, nombre)
  end
  T.igual({ reglas["firefox-pip"].float, reglas["firefox-pip"].pin }, { true, true })
  T.igual(reglas["suppress-maximize-events"].suppress_event, "maximize")
end)

T.caso("la vista previa de la cámara casa con la clase que le pone AGS", function()
  local _, reglas = cargar()
  local clase
  for linea in io.lines(T.RAIZ .. "/ags/servicios/camara/vistaPrevia.ts") do
    clase = clase or linea:match('CLASE_VISTA_PREVIA = "([^"]+)"')
  end
  T.igual(reglas["camara-vista-previa"].match.class, clase)
end)

T.caso("paneles con desenfoque, y sin animación donde la lleva GTK", function()
  local _, _, _, capas = cargar()
  for _, n in ipairs({ "orion", "quick-settings", "notification-panel", "calendar-panel", "osd" }) do
    T.igual({ capa(capas, n).blur, capa(capas, n).ignore_alpha }, { true, 0.1 }, n)
  end
  for _, n in ipairs({ "functions-menu", "gigishell-mascotas", "orion", "settings-panel",
                       "notification-panel", "calendar-panel", "osk" }) do
    T.igual(capa(capas, n).no_anim, true, n)
  end
  T.igual(capa(capas, "notification-popups"), { animation = "none", above_lock = 1 })
  T.igual(capa(capas, "gigishell-transicion-fondo"), { animation = "none" })
end)

T.caso("solo las notificaciones se ven sobre la pantalla de bloqueo", function()
  local _, _, _, capas = cargar()
  for _, c in ipairs(capas) do
    if c.above_lock then T.igual(c.match.namespace, "notification-popups") end
  end
end)

T.caso("cada regla de capa apunta a una capa que existe", function()
  local _, _, _, capas = cargar()
  -- Fuera del repositorio: el teclado de squeekboard.
  local existen = { osk = true }
  local f = assert(LS("grep -rhoE --include=*.ts --include=*.tsx --include=*.rs "
    .. "--exclude-dir=node_modules --exclude-dir=@girs "
    .. "'(namespace[=:] ?|ESPACIO: &str = )\"[a-z-]+\"' '" .. T.RAIZ .. "/ags' '" .. T.RAIZ
    .. "/transicion-fondo/src'"))
  for linea in f:lines() do existen[linea:match('"([a-z-]+)"')] = true end
  f:close()
  for _, c in ipairs(capas) do
    assert(existen[c.match.namespace], c.name .. ": nadie crea la capa " .. c.match.namespace)
  end
end)

T.fin()
