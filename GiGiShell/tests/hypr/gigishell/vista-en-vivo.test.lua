-- Miniatura en vivo de un escritorio oculto: qué ventanas se marcan para seguir pintando
-- y que el ritmo global vuelva al reposo al cerrarla.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.cargar("vista-en-vivo")
  -- El fake no aplica etiquetas solo: se hace aquí para poder afirmar sobre ellas.
  local despachar = m.hl.dispatch
  m.hl.dispatch = function(d)
    despachar(d)
    if d.nombre == "window.tag" then
      d.arg.window.tags[d.arg.tag:sub(2)] = d.arg.tag:sub(1, 1) == "+" or nil
    end
  end
  return m
end

local function marcada(v) return v.tags["vista-en-vivo"] == true end
local function fps(m) return m.opciones["misc.render_unfocused_fps"] end

T.caso("abrir marca y despierta las ocultas, cerrar las suelta y baja el ritmo", function()
  local m = mundo()
  T.igual(fps(m), 4)
  local v, completa = m.ventana({ ws = 3 }), m.ventana({ ws = 3, fullscreen = 2 })
  GiGiShell.vista_en_vivo(3, true)
  T.igual({ marcada(v), marcada(completa), fps(m) }, { true, true, 30 })
  T.igual(m.de("window.resize"), { { x = 0, y = 0, relative = true, window = v } })
  T.igual(m.de("window.set_prop"), { { prop = "min_size", value = "1 1", window = completa } })
  GiGiShell.vista_en_vivo(3, false)
  T.igual({ marcada(v), marcada(completa), fps(m) }, { false, false, 4 })
end)

T.caso("los juegos no se tocan y las ventanas visibles o tragadas no se redimensionan", function()
  local m = mundo()
  local juego = m.ventana({ ws = 3, class = "steam_app_1" })
  m.ventana({ ws = 3, hidden = true })
  GiGiShell.vista_en_vivo(3, true)
  T.igual(marcada(juego), false)
  local visible = m.ventana()
  GiGiShell.vista_en_vivo(1, true)
  T.igual(marcada(visible), true)
  T.igual(m.de("window.resize"), {})
end)

T.caso("con dos monitores, cerrar una miniatura no apaga la otra", function()
  local m = mundo()
  local a, b = m.ventana({ ws = 3 }), m.ventana({ ws = 4 })
  GiGiShell.vista_en_vivo(3, true)
  GiGiShell.vista_en_vivo(4, true)
  GiGiShell.vista_en_vivo(3, false)
  T.igual({ marcada(a), marcada(b), fps(m) }, { false, true, 30 })
  GiGiShell.vista_en_vivo_limpiar()
  T.igual({ marcada(b), fps(m) }, { false, 4 })
end)

T.caso("el ritmo pedido solo se aplica con algo a la vista", function()
  local m = mundo()
  GiGiShell.vista_en_vivo_fps(60)
  T.igual(fps(m), 4)
  GiGiShell.vista_en_vivo(3, true)
  T.igual(fps(m), 60)
  GiGiShell.vista_en_vivo_fps(15)
  T.igual(fps(m), 15)
  GiGiShell.vista_en_vivo(3, false)
  GiGiShell.vista_en_vivo(3, true)
  T.igual(fps(m), 30, "al cerrar todo vuelve el ritmo normal")
end)

T.caso("lo que llega se marca, y cambiar de escritorio despierta una sola vez", function()
  local m = mundo()
  GiGiShell.vista_en_vivo(3, true)
  local v = m.ventana({ ws = 3 })
  m.emitir("window.open", v)
  local movida = m.ventana({ ws = 3 })
  m.emitir("window.move_to_workspace", movida, movida.workspace)
  T.igual({ marcada(v), marcada(movida) }, { true, true })
  m.olvidar()
  m.emitir("workspace.active")
  m.emitir("workspace.special_active")
  T.igual(#m.timers, 1)
  m.vencer()
  T.igual(#m.de("window.resize"), 2)
  m.emitir("workspace.active")
  T.igual(#m.timers, 1, "se puede volver a programar")
  T.igual(m.avisos, {})
end)

T.caso("sin miniaturas abiertas los eventos no programan nada", function()
  local m = mundo()
  m.emitir("workspace.active")
  T.igual(m.timers, {})
end)

T.caso("una recarga limpia las etiquetas que sobrevivieron", function()
  local m = T.nuevo()
  local v = m.ventana({ ws = 3, tags = { ["vista-en-vivo"] = true } })
  m.cargar("vista-en-vivo")
  T.igual(m.de("window.tag"), { { tag = "-vista-en-vivo", window = v } })
end)

T.fin()
