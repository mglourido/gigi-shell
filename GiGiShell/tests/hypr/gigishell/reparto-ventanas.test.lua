-- Dónde se parte el mosaico cuando nace una ventana y qué pasa al soltar una arrastrada.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  m.cargar("reparto-ventanas")
  return m
end

local function ventana(m, x, y, an, al, mas)
  local o = { at = { x = x, y = y }, size = { x = an, y = al } }
  for k, v in pairs(mas or {}) do o[k] = v end
  return m.ventana(o)
end

--- Lo que el módulo pide al compositor cuando nace una ventana en el escritorio 1.
local function nace(m, mas)
  local nueva = m.ventana(mas)
  m.emitir("window.open_early", nueva)
  return nueva
end

local function enfocadas(m)
  local r = {}
  for _, a in ipairs(m.de("focus")) do r[#r + 1] = a.window end
  return r
end

T.caso("la segunda ventana va a la derecha, con el ratón donde sea y sin robar el foco", function()
  local m = mundo()
  m.cursor = { x = 10, y = 990 }
  m.activa = ventana(m, 0, 0, 2000, 1000)
  local nueva = nace(m)
  T.igual(m.de("layout"), { "preselect right" })
  T.igual(enfocadas(m), {})
  m.emitir("window.open", nueva)
  T.igual(m.de("layout"), { "preselect right", "preselect none" }, "el override se suelta")
  m.vencer()
  T.igual(#m.de("layout"), 2, "el temporizador de red ya no hace nada")
end)

T.caso("segundaVentanaAlLado=false, la primera, flotantes y especiales: no se toca nada", function()
  local m = mundo('{"segundaVentanaAlLado":false}')
  m.ws(1).last_window = ventana(m, 0, 0, 2000, 1000)
  nace(m)
  T.igual(m.de("layout"), {})

  m = mundo()
  nace(m)
  T.igual(m.despachos, {}, "primera del escritorio")
  ventana(m, 0, 0, 2000, 1000, { ws = -99 })
  nace(m, { ws = -99 })
  nace(m, { floating = true })
  T.igual(m.despachos, {})
end)

T.caso("si el sitio natural da la talla, manda dwindle", function()
  local m = mundo()
  local a = ventana(m, 0, 0, 1014, 1098)
  ventana(m, 1018, 0, 1014, 1098)
  m.ws(1).last_window = a
  nace(m)
  T.igual(m.despachos, {})
end)

T.caso("si quedaría estrujada, parte la apta más cercana al ratón por su lado largo", function()
  local m = mundo()
  local rendija = ventana(m, 1500, 0, 250, 1000)
  local ancha = ventana(m, 0, 0, 1000, 600)
  ventana(m, 0, 600, 1000, 400)
  m.ws(1).last_window, m.activa = rendija, rendija
  -- El ratón está sobre la rendija, que no da la talla; la apta más cercana es `ancha`,
  -- y el ratón queda a la derecha de su centro.
  m.cursor = { x = 1600, y = 100 }
  local nueva = nace(m)
  T.igual(enfocadas(m), { ancha })
  T.igual(m.de("layout"), { "preselect right" })
  -- La ventana acabó flotando sin llevarse el foco: vuelve a donde estaba.
  m.emitir("window.open", nueva)
  T.igual(m.de("layout"), { "preselect right", "preselect none" })
  T.igual(enfocadas(m), { ancha, rendija })
  T.igual(m.activa, rendija)
end)

T.caso("si la nueva se llevó el foco, no se le quita", function()
  local m = mundo()
  local rendija = ventana(m, 1500, 0, 250, 1000)
  local grande = ventana(m, 0, 0, 1000, 1000)
  m.ws(1).last_window, m.activa, m.cursor = rendija, rendija, { x = 0, y = 0 }
  local nueva = nace(m)
  m.activa = nueva
  m.emitir("window.open", nueva)
  T.igual(enfocadas(m), { grande })
  T.igual(m.activa, nueva)
end)

T.caso("sin cursor o sin ninguna apta manda la mayor; una alta se apila", function()
  local m = mundo()
  local pequena = ventana(m, 0, 0, 300, 300)
  local alta = ventana(m, 300, 0, 400, 500)
  m.ws(1).last_window, m.cursor = pequena, { x = 0, y = 0 }
  local primera = nace(m)
  T.igual(enfocadas(m), { alta })
  T.igual(m.de("layout"), { "preselect up" }, "ratón por encima de su mitad")
  m.quitar(primera)
  m.olvidar()
  m.cursor = nil
  nace(m)
  T.igual(m.de("layout"), { "preselect down" })
end)

T.caso("si el objetivo natural ya es el elegido, solo se fija el eje", function()
  local m = mundo()
  ventana(m, 0, 0, 200, 200)
  local b = ventana(m, 200, 0, 1000, 500)
  m.ws(1).last_window, m.cursor = b, { x = 900, y = 100 }
  nace(m)
  T.igual(enfocadas(m), {})
  T.igual(m.de("layout"), { "preselect right" })
end)

T.caso("un preselect sin ventana que lo consuma caduca solo", function()
  local m = mundo()
  ventana(m, 0, 0, 2000, 1000)
  nace(m)
  m.vencer()
  T.igual(m.de("layout"), { "preselect right", "preselect none" })
end)

--- { smart_split, force_split }: lo que dwindle leería al insertar.
local function dwindle(m)
  return { m.opciones["dwindle.smart_split"], m.opciones["dwindle.force_split"] }
end

T.caso("segunda ventana en un escritorio que no se ve: al lado sin preselect, y todo vuelve", function()
  local m = mundo()
  ventana(m, 0, 0, 2000, 1000, { ws = 3 })
  local nueva = nace(m, { ws = 3 })
  T.igual(m.despachos, {}, "el preselect caería en el escritorio visible")
  T.igual(dwindle(m), { false, 2 })
  -- Otro que use el envoltorio mientras tanto no lo enciende antes de hora.
  GiGiShell.sin_smart_split(function() end)
  T.igual(dwindle(m), { false, 2 })
  m.emitir("window.open", nueva)
  T.igual(dwindle(m), { true, 0 })
  T.igual(m.despachos, {})
end)

T.caso("visible en un monitor sin foco cuenta como que no se ve", function()
  local m = mundo()
  m.ws(3).visible = true
  ventana(m, 0, 0, 2000, 1000, { ws = 3 })
  nace(m, { ws = 3 })
  T.igual(m.de("layout"), {})
  T.igual(dwindle(m), { false, 2 })
end)

T.caso("si window.open no llega, o nace otra antes, smart_split vuelve igual", function()
  local m = mundo()
  ventana(m, 0, 0, 2000, 1000, { ws = 3 })
  nace(m, { ws = 3 })
  m.vencer()
  T.igual(dwindle(m), { true, 0 })

  nace(m, { ws = 4 })
  ventana(m, 0, 0, 2000, 1000, { ws = 5 })
  nace(m, { ws = 5 })
  nace(m, { ws = 6 })          -- primera de su escritorio: suelta lo pendiente
  T.igual(dwindle(m), { true, 0 })
  m.vencer()
  T.igual(dwindle(m), { true, 0 })

  nace(m, { ws = 5 })
  ventana(m, 0, 0, 2000, 1000)
  local visible = nace(m)      -- en el visible no se arrastra el apagado
  T.igual(dwindle(m), { true, 0 })
  T.igual(m.de("layout"), { "preselect right" })
  m.emitir("window.open", visible)
end)

T.caso("nunca arrastra la vista a un escritorio oculto, y se puede apagar", function()
  local m = mundo()
  ventana(m, 0, 0, 200, 200, { ws = 3 })
  ventana(m, 200, 0, 200, 200, { ws = 3 })
  nace(m, { ws = 3 })
  T.igual(m.despachos, {})
  for _, prefs in ipairs({ '{"repartoVentanas":false}', '{"anchoMinimoVentana":0,"altoMinimoVentana":0}' }) do
    m = mundo(prefs)
    ventana(m, 0, 0, 200, 200)
    ventana(m, 200, 0, 200, 200)
    nace(m)
    T.igual(m.despachos, {}, prefs)
  end
end)

local function arrastrar(m, v, despues)
  m.activa = v
  GiGiShell.reparto_arrastre_inicio()
  for k, valor in pairs(despues) do v[k] = valor end
  GiGiShell.reparto_arrastre_fin()
  m.vencer()
  return m.de("window.resize")
end

T.caso("soltar en un hueco diminuto la agranda justo hasta el mínimo", function()
  local m = mundo()
  local v = ventana(m, 0, 0, 1000, 1000)
  local r = arrastrar(m, v, { at = { x = 800, y = 0 }, size = { x = 200, y = 700 } })
  T.igual(r, { { exact = true, x = 480, y = 700 } })
end)

T.caso("soltar no toca nada: clic sin mover, sitio suficiente, flotante u otra activa", function()
  local m = mundo()
  local v = ventana(m, 0, 0, 200, 200)
  T.igual(arrastrar(m, v, { size = { x = 197, y = 203 } }), {}, "baile de píxeles de un clic")
  T.igual(arrastrar(m, v, { at = { x = 900, y = 0 }, size = { x = 600, y = 600 } }), {})
  T.igual(arrastrar(m, v, { at = { x = 0, y = 0 }, size = { x = 100, y = 100 }, floating = true }), {})

  v.floating = false
  m.activa = v
  GiGiShell.reparto_arrastre_inicio()
  v.at = { x = 500, y = 500 }
  GiGiShell.reparto_arrastre_fin()
  m.activa = ventana(m, 0, 0, 100, 100)
  m.vencer()
  T.igual(m.de("window.resize"), {}, "agrandaría la ventana equivocada")

  -- La ventana se cierra antes de que venza la espera, o se suelta sin pulsación.
  m.activa = v
  GiGiShell.reparto_arrastre_inicio()
  GiGiShell.reparto_arrastre_fin()
  m.quitar(v)
  m.vencer()
  GiGiShell.reparto_arrastre_fin()
  T.igual(m.de("window.resize"), {})
  T.igual(m.avisos, {})
end)

T.fin()
