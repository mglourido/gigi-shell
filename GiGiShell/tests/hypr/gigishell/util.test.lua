-- Lo que comparten todos los módulos: leer la config del usuario sin romper, cargar
-- módulos sin tumbar el resto y el recuento del mosaico.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

T.caso("leer_json solo devuelve tablas: ausente, vacío, corrupto o un valor suelto dan nil", function()
  local m = T.nuevo()
  local util = m.cargar("util")
  T.igual(util.leer_json(m.hogar .. "/no-existe.json"), nil)
  -- `5`, `true` o `"x"` son JSON válido, pero quien lo lee indexa el resultado.
  for _, texto in ipairs({ "", "{", "basura", "5", "true", '"texto"', "null" }) do
    T.igual(util.leer_json(m.gigi("x.json", texto)), nil, "con " .. texto)
  end
  T.igual(util.leer_json(m.gigi("x.json", '{"a":1}')), { a = 1 })
end)

T.caso("prefs y el tope del mosaico aguantan cualquier preferences.json", function()
  for texto, tope in pairs({
    ["5"] = 8, ["true"] = 8, ["{"] = 8, ["{}"] = 8,
    ['{"maxVentanasEscritorio":3}'] = 3, ['{"maxVentanasEscritorio":"6"}'] = 6,
    ['{"maxVentanasEscritorio":0}'] = 0, ['{"maxVentanasEscritorio":{}}'] = 8,
  }) do
    local m = T.nuevo()
    m.prefs(texto)
    T.igual(m.cargar("util").limite_mosaico(), tope, "con " .. texto)
  end
end)

T.caso("las preferencias compartidas se leen del XDG personalizado", function()
  local m = T.nuevo()
  m.entorno.XDG_CONFIG_HOME = m.hogar .. "/config-personalizada"
  m.prefs('{"maxVentanasEscritorio":2}')
  m.escribir("config-personalizada/gigishell/preferences.json", '{"maxVentanasEscritorio":7}')
  T.igual(m.cargar("util").limite_mosaico(), 7)
end)

T.caso("el mosaico no cuenta flotantes, tragadas ni la ventana excluida", function()
  local m = T.nuevo()
  local util = m.cargar("util")
  local a = m.ventana()
  m.ventana()
  m.ventana({ floating = true })
  m.ventana({ hidden = true })
  m.ventana({ ws = 2 })
  T.igual(util.en_mosaico(1), 2)
  T.igual(util.en_mosaico(1, a.address), 1)
  T.igual(util.en_mosaico(7), 0, "escritorio que no existe")
  m.hl.get_workspace_windows = function() error("API cambiada") end
  T.igual(util.en_mosaico(1), 0)
end)

T.caso("un módulo que revienta avisa y no propaga", function()
  local m = T.nuevo()
  local util = m.cargar("util")
  package.preload["gigishell.roto"] = function() error("fallo inventado") end
  T.igual(util.carga("gigishell.roto"), nil)
  package.preload["gigishell.roto"] = nil
  T.igual(#m.avisos, 1)
  T.igual(m.avisos[1]:find("gigishell.roto", 1, true) ~= nil, true)
  -- Sin notificaciones en el compositor, el aviso tampoco puede romper nada.
  m.hl.notification = nil
  T.igual(util.carga("gigishell.no-existe"), nil)
end)

T.caso("clases de juego", function()
  local util = T.nuevo().cargar("util")
  for clase, es in pairs({ steam_app_12345 = true, gamescope = true, ["juego.exe"] = true,
                           steam = false, ["exe.editor"] = false, ["gamescope-ui"] = false }) do
    T.igual(util.es_clase_juego(clase), es, clase)
  end
  T.igual(util.es_clase_juego(nil), false)
end)

T.fin()
