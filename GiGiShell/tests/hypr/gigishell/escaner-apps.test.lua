-- Al arrancar la sesión, saltar al escritorio donde hayan quedado las apps de inicio.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function arrancar(prefs, entorno)
  local m = T.nuevo()
  m.prefs(prefs or '{"escanerAppsInicio":true}')
  for k, v in pairs(entorno or {}) do m.entorno[k] = v end
  m.cargar("compactar")
  m.cargar("escaner-apps")
  m.previa = m.ventana({ ws = 8 })
  m.emitir("hyprland.start")
  return m
end

local function abre(m, ws)
  local v = m.ventana({ ws = ws })
  m.emitir("window.open", v)
  return v
end

T.caso("desactivado por defecto y con cualquier valor que no sea true", function()
  for _, prefs in ipairs({ "{}", '{"escanerAppsInicio":false}', '{"escanerAppsInicio":"true"}' }) do
    local m = arrancar(prefs)
    T.igual(m.timers, {}, prefs)
    abre(m, 3)
    m.vencer()
    T.igual(m.activo, 1)
  end
end)

T.caso("un solo destino: salta allí al vencer, no antes, y deja de escuchar", function()
  local m = arrancar()
  abre(m, 3)
  abre(m, 3)
  T.igual(m.activo, 1, "no rebota mientras arranca")
  T.igual(m.timers[1].timeout, 30000)
  m.vencer()
  T.igual(m.activo, 3)
  m.olvidar()
  abre(m, 5)
  m.vencer()
  T.igual(m.despachos, {})
end)

T.caso("varios destinos: compacta y va al más cercano", function()
  local m = arrancar()
  m.activo = 8 -- mirando lo que ya había
  local a, b = abre(m, 4), abre(m, 6)
  m.vencer()
  T.igual({ a.workspace.id, b.workspace.id, m.previa.workspace.id }, { 1, 2, 3 })
  T.igual(m.activo, b.workspace.id)
end)

T.caso("sin ventanas nuevas, o cerradas o en especial antes de vencer: nada", function()
  local m = arrancar()
  m.vencer()
  T.igual(m.despachos, {})
  m = arrancar()
  local v = abre(m, 3)
  abre(m, -99)
  m.emitir("window.open", m.previa)
  m.quitar(v)
  m.vencer()
  T.igual(m.despachos, {})
end)

T.caso("GIGISHELL_ESCANER_SEGS acorta la espera y un valor raro no rompe", function()
  T.igual(arrancar(nil, { GIGISHELL_ESCANER_SEGS = "2" }).timers[1].timeout, 2000)
  T.igual(arrancar(nil, { GIGISHELL_ESCANER_SEGS = "dos" }).timers[1].timeout, 30000)
end)

T.fin()
