-- Blur más suave mientras haya una vista a pantalla completa, y devuelto intacto.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.hl.config({ decoration = { blur = { size = 6, passes = 3 } } })
  m.cargar("blur-suave")
  return m
end

local function blur(m) return { m.opciones["decoration.blur.size"], m.opciones["decoration.blur.passes"] } end

T.caso("se repone al cerrar la última, con retraso", function()
  local m = mundo()
  GiGiShell.blur_suave("ajustes", true)
  GiGiShell.blur_suave("energia", true)
  T.igual(blur(m), { 3, 2 })
  GiGiShell.blur_suave("ajustes", false)
  m.vencer()
  T.igual(blur(m), { 3, 2 })
  GiGiShell.blur_suave("energia", false)
  T.igual(blur(m), { 3, 2 }, "no antes del fundido")
  m.vencer()
  T.igual(blur(m), { 6, 3 })
end)

T.caso("reabrir durante la espera no repone, ni guarda el suave como base", function()
  local m = mundo()
  GiGiShell.blur_suave("a", true)
  GiGiShell.blur_suave("a", false)
  GiGiShell.blur_suave("a", true)
  m.vencer()
  T.igual(blur(m), { 3, 2 })
  GiGiShell.blur_suave("a", false)
  m.vencer()
  T.igual(blur(m), { 6, 3 })
end)

T.caso("cerrar sin haber abierto o sin blur legible no toca nada", function()
  local m = mundo()
  GiGiShell.blur_suave("a", false)
  m.vencer()
  m.hl.get_config = function() return nil end
  GiGiShell.blur_suave("a", true)
  T.igual(blur(m), { 6, 3 })
end)

T.caso("el menú de escritorios además quita la transparencia mientras está", function()
  local m = mundo()
  local pedidos = {}
  GiGiShell.opacidad_forzada = function(quien, v) pedidos[#pedidos + 1] = quien .. "=" .. tostring(v) end
  GiGiShell.blur_suave("ajustes", true)
  GiGiShell.blur_suave("escritorios", true)
  GiGiShell.blur_suave("escritorios", false)
  GiGiShell.blur_suave("escritorios", true)
  m.vencer()
  T.igual(pedidos, { "escritorios=true", "escritorios=true" }, "reabierto: no se devuelve")
  GiGiShell.blur_suave("escritorios", false)
  m.vencer()
  T.igual(pedidos[#pedidos], "escritorios=false")
end)

T.caso("un fallo de API no impide volver a aplicar y restaurar el blur", function()
  local m = mundo()
  local leer = m.hl.get_config
  m.hl.get_config = function() error("API retirada") end
  GiGiShell.blur_suave("ajustes", true)
  m.hl.get_config = leer
  GiGiShell.blur_suave("ajustes", true)
  T.igual(blur(m), { 3, 2 })
  GiGiShell.blur_suave("ajustes", false)
  m.vencer()
  T.igual(blur(m), { 6, 3 })
end)

T.caso("si no se puede programar el cierre, restaura inmediatamente", function()
  local m = mundo()
  GiGiShell.blur_suave("ajustes", true)
  m.hl.timer = function() error("sin temporizador") end
  GiGiShell.blur_suave("ajustes", false)
  T.igual(blur(m), { 6, 3 })
end)

T.fin()
