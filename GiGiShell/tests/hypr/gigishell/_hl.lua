-- Compositor de mentira para probar el config Lua sin Hyprland. No es un test (el
-- runner solo ejecuta *.test.lua): lo cargan los demás con dofile.
--
-- `hl` registra lo que el config hace y mueve de verdad un escritorio de juguete
-- (ventanas, foco), para afirmar sobre el resultado y no sobre la secuencia de
-- llamadas. HOME es temporal y nada ejecuta comandos: exec_cmd solo se anota y
-- io.popen está sustituido. Una función de `hl` que aquí no exista revienta, que
-- es lo que se quiere.

local aqui = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
local T = { RAIZ = aqui .. "/../../.." }

local real_open, real_popen, real_getenv, real_time = io.open, io.popen, os.getenv, os.time

local function sh(cadena) return "'" .. cadena:gsub("'", "'\\''") .. "'" end

local function mktemp()
  local f = assert(real_popen("mktemp -d"))
  local ruta = f:read("*l")
  f:close()
  assert(ruta and ruta:match("^/"), "mktemp -d falló")
  return ruta
end

--- Mundo nuevo y limpio: módulos sin cargar, HOME vacío, ningún evento.
function T.nuevo()
  local m = {
    hogar = mktemp(), entorno = {}, proc = {}, popen = {}, ahora = 1000,
    eventos = {}, timers = {}, despachos = {}, ordenes = {}, avisos = {},
    configs = {}, monitores_cfg = {}, envs = {}, binds = {}, reglas = {},
    capas = {}, gestos = {}, permisos = {}, dispositivos = {},
    ventanas = {}, escritorios = {}, monitores = {}, teclas = {},
    activo = 1, activa = nil, cursor = nil, submap = "", urgente = nil,
  }
  os.execute("mkdir -p " .. sh(m.hogar .. "/.config/gigishell") .. " " .. sh(m.hogar .. "/run"))
  m.entorno = { HOME = m.hogar, XDG_RUNTIME_DIR = m.hogar .. "/run" }
  os.getenv = function(clave) return m.entorno[clave] end
  os.time = function() return m.ahora end
  io.popen = function(orden)
    for trozo, salida in pairs(m.popen) do
      if orden:find(trozo, 1, true) then
        return { read = function() return salida end, close = function() end }
      end
    end
    return { read = function() return "" end, close = function() end }
  end
  io.open = function(ruta, modo)
    local falso = ruta:match("^/proc/(.*)$")
    if not falso then return real_open(ruta, modo) end
    local texto = m.proc[falso]
    if not texto then return nil end
    return { read = function() return texto end, close = function() end }
  end

  package.path = T.RAIZ .. "/hypr/?.lua;"
  for nombre in pairs(package.loaded) do
    if nombre:match("^gigishell") then package.loaded[nombre] = nil end
  end

  -- ── Ficheros de usuario ────────────────────────────────────────────────
  function m.escribir(relativa, texto)
    local ruta = m.hogar .. "/" .. relativa
    os.execute("mkdir -p " .. sh(ruta:match("^(.*)/")))
    local f = assert(real_open(ruta, "w"))
    f:write(texto)
    f:close()
    return ruta
  end
  function m.gigi(nombre, texto) return m.escribir(".config/gigishell/" .. nombre, texto) end
  function m.prefs(texto) return m.gigi("preferences.json", texto) end

  -- ── Escritorio de juguete ──────────────────────────────────────────────
  local siguiente = 0
  function m.ws(id)
    local ws = m.escritorios[id]
    if not ws then
      ws = { id = id, special = id < 0, visible = id == m.activo, windows = 0 }
      m.escritorios[id] = ws
    end
    return ws
  end
  local function recontar()
    for _, ws in pairs(m.escritorios) do ws.windows = 0 end
    for _, v in ipairs(m.ventanas) do v.workspace.windows = v.workspace.windows + 1 end
  end
  local function mirar(id)
    for _, ws in pairs(m.escritorios) do ws.visible = false end
    m.activo = id
    m.ws(id).visible = true
  end

  function m.ventana(opciones)
    local v = {}
    for k, valor in pairs(opciones or {}) do v[k] = valor end
    siguiente = siguiente + 1
    v.address = v.address or string.format("0x%04d", siguiente)
    v.class = v.class or "editor"
    v.title = v.title or ""
    v.initial_class = v.initial_class or v.class
    v.workspace = m.ws(v.ws or m.activo)
    v.ws = nil
    v.at = v.at or { x = 0, y = 0 }
    v.size = v.size or { x = 1000, y = 1000 }
    v.floating = v.floating or false
    v.hidden = v.hidden or false
    v.fullscreen = v.fullscreen or 0
    v.mapped = v.mapped ~= false
    v.tags = v.tags or {}
    m.ventanas[#m.ventanas + 1] = v
    recontar()
    return v
  end

  function m.quitar(v)
    for i, otra in ipairs(m.ventanas) do
      if otra == v then table.remove(m.ventanas, i) break end
    end
    recontar()
  end

  local function buscar(selector)
    if type(selector) ~= "string" then return selector end
    local direccion = selector:match("^address:(.*)$")
    for _, v in ipairs(m.ventanas) do
      if v.address == direccion then return v end
    end
  end

  -- ── hl ─────────────────────────────────────────────────────────────────
  local function dsp(nombre)
    return setmetatable({}, {
      __index = function(_, clave) return dsp(nombre == "" and clave or nombre .. "." .. clave) end,
      __call = function(_, arg) return { nombre = nombre, arg = arg } end,
    })
  end

  local hl = { dsp = dsp("") }

  function hl.on(evento, fn)
    local s = { evento = evento, fn = fn }
    m.eventos[#m.eventos + 1] = s
    function s.remove() s.fuera = true end
    return s
  end
  function hl.timer(fn, opciones)
    local t = { fn = fn, timeout = opciones.timeout, tipo = opciones.type, activo = true }
    function t.set_enabled(_, v) t.activo = v end
    m.timers[#m.timers + 1] = t
    return t
  end
  function hl.dispatch(d)
    m.despachos[#m.despachos + 1] = d
    local a = d.arg
    if d.nombre == "window.move" and a.workspace then
      local v = a.window and buscar(a.window) or m.activa
      if v and type(a.workspace) == "number" then
        v.workspace = m.ws(a.workspace)
        recontar()
        if a.follow ~= false then mirar(a.workspace) end
      end
    elseif d.nombre == "focus" and a.workspace then
      if type(a.workspace) == "number" then mirar(a.workspace) end
    elseif d.nombre == "focus" and a.window then
      m.activa = buscar(a.window)
    elseif d.nombre == "submap" then
      m.submap = a == "reset" and "" or a
    end
  end
  --- Funde una tabla de config en `m.opciones` con claves "a.b.c".
  m.opciones = {}
  local function fundir(prefijo, tabla)
    for k, v in pairs(tabla) do
      local clave = prefijo .. k
      if type(v) == "table" then fundir(clave .. ".", v) else m.opciones[clave] = v end
    end
  end
  function hl.config(t) m.configs[#m.configs + 1] = t fundir("", t) end
  function hl.get_config(clave) return m.opciones[clave] end
  function hl.window_rule(t)
    local r = { regla = t, activa = t.enabled ~= false }
    function r.set_enabled(_, v) r.activa = v and true or false end
    m.reglas[#m.reglas + 1] = r
    return r
  end
  function hl.monitor(t) m.monitores_cfg[#m.monitores_cfg + 1] = t end
  function hl.env(k, v) m.envs[k] = v end
  function hl.bind(teclas, accion, opciones)
    m.binds[#m.binds + 1] = { teclas = teclas, accion = accion, opciones = opciones or {}, submap = m.definiendo }
  end
  function hl.define_submap(nombre, fn)
    m.definiendo = nombre
    fn()
    m.definiendo = nil
  end
  function hl.exec_cmd(orden) m.ordenes[#m.ordenes + 1] = orden end
  hl.notification = { create = function(t) m.avisos[#m.avisos + 1] = t.text end }
  for _, par in ipairs({ { "layer_rule", "capas" }, { "gesture", "gestos" }, { "permission", "permisos" },
                         { "device", "dispositivos" } }) do
    hl[par[1]] = function(t) m[par[2]][#m[par[2]] + 1] = t end
  end
  for _, nombre in ipairs({ "animation", "curve", "workspace_rule", "exec_scheduled_prop_refresh_immediately" }) do
    hl[nombre] = function() end
  end

  function hl.get_active_window() return m.activa end
  function hl.get_urgent_window() return m.urgente end
  function hl.get_active_workspace() return m.ws(m.activo) end
  function hl.get_cursor_pos() return m.cursor end
  function hl.get_current_submap() return m.submap end
  function hl.is_key_down(tecla) return m.teclas[tecla] == true end
  -- Como Hyprland: sin `all` no salen los desactivados ni los que están en espejo.
  function hl.get_monitors(opciones)
    local r = {}
    for _, mon in ipairs(m.monitores) do
      if (opciones and opciones.all) or (mon.enabled ~= false and not mon.is_mirror) then r[#r + 1] = mon end
    end
    return r
  end
  function hl.get_window(selector) return buscar(selector) end
  function hl.get_windows(filtro)
    local r = {}
    for _, v in ipairs(m.ventanas) do
      if not filtro or not filtro.tag or v.tags[filtro.tag] then r[#r + 1] = v end
    end
    return r
  end
  function hl.get_workspace_windows(ws)
    local id = type(ws) == "table" and ws.id or ws
    local r = {}
    for _, v in ipairs(m.ventanas) do
      if v.workspace.id == id then r[#r + 1] = v end
    end
    return r
  end
  function hl.get_workspaces()
    local r = {}
    for _, ws in pairs(m.escritorios) do r[#r + 1] = ws end
    return r
  end

  _G.hl, _G.GiGiShell = hl, {}
  m.hl = hl

  -- ── Conducción ─────────────────────────────────────────────────────────
  function m.cargar(modulo) return require("gigishell." .. modulo) end
  function m.emitir(evento, ...)
    for _, s in ipairs({ table.unpack(m.eventos) }) do
      if s.evento == evento and not s.fuera then s.fn(...) end
    end
  end
  --- Vence los timers pendientes (los que creen al vencer quedan para la siguiente).
  function m.vencer()
    local lote = m.timers
    m.timers = {}
    table.sort(lote, function(a, b) return a.timeout < b.timeout end)
    for _, t in ipairs(lote) do
      if t.activo then t.fn() end
    end
  end
  --- Despachos con ese nombre ("window.move", "focus", "layout"…).
  function m.de(nombre)
    local r = {}
    for _, d in ipairs(m.despachos) do
      if d.nombre == nombre then r[#r + 1] = d.arg == nil and true or d.arg end
    end
    return r
  end
  function m.olvidar() m.despachos, m.ordenes = {}, {} end

  T.mundos[#T.mundos + 1] = m
  return m
end

T.mundos = {}

-- ── Mini-runner ──────────────────────────────────────────────────────────
local casos, fallos = 0, 0

local function ver(v)
  if type(v) ~= "table" then return tostring(v) end
  if v.address then return "ventana " .. v.address end
  local partes = {}
  for k, x in pairs(v) do partes[#partes + 1] = tostring(k) .. "=" .. ver(x) end
  table.sort(partes)
  return "{" .. table.concat(partes, ",") .. "}"
end

-- Las ventanas se comparan por identidad (como el __eq de HL.Window) y además son cíclicas.
local function iguales(a, b)
  if type(a) ~= "table" or type(b) ~= "table" or a.address or b.address then return a == b end
  for k, v in pairs(a) do if not iguales(v, b[k]) then return false end end
  for k in pairs(b) do if a[k] == nil then return false end end
  return true
end

function T.igual(real, esperado, que)
  if not iguales(real, esperado) then
    error((que and que .. ": " or "") .. "esperaba " .. ver(esperado) .. ", salió " .. ver(real), 2)
  end
end

function T.caso(nombre, fn)
  casos = casos + 1
  local ok, err = xpcall(fn, debug.traceback)
  if not ok then
    fallos = fallos + 1
    print("FALLO: " .. nombre .. "\n" .. tostring(err))
  end
end

--- Borra los HOME temporales y sale con 1 si algún caso falló.
function T.fin()
  os.getenv, os.time, io.open, io.popen = real_getenv, real_time, real_open, real_popen
  for _, m in ipairs(T.mundos) do os.execute("rm -rf -- " .. sh(m.hogar)) end
  print(string.format("%d casos, %d con fallos", casos, fallos))
  os.exit(fallos == 0 and 0 or 1)
end

return T
