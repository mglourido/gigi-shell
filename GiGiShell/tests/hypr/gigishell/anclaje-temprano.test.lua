-- Las ventanas posteriores de una app lanzada nacen en su escritorio (la otra mitad de
-- hypr/scripts/anclaje.py, que registra pid y pista por `hyprctl eval`).
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo(prefs)
  local m = T.nuevo()
  if prefs then m.prefs(prefs) end
  m.cargar("anclaje-temprano")
  return m
end

local function proceso(m, pid, padre, comm)
  m.proc[pid .. "/stat"] = string.format("%d (%s) S %d 1 1 0", pid, comm or "app", padre)
  m.proc[pid .. "/comm"] = comm or "app"
end

local function abre(m, pid, mas)
  local o = { pid = pid }
  for k, v in pairs(mas or {}) do o[k] = v end
  local v = m.ventana(o)
  m.emitir("window.open", v)
  return v.workspace.id
end

T.caso("la ventana de un descendiente va al escritorio anclado, sin mover al usuario", function()
  local m = mundo()
  -- Un nombre de proceso con espacios y paréntesis no puede romper la lectura del padre.
  proceso(m, 300, 200, "Web (Content) 1")
  proceso(m, 200, 100)
  GiGiShell.anclar_pid(100, 4)
  T.igual(abre(m, 300), 4)
  T.igual(m.activo, 1)
  T.igual(abre(m, 999), 1, "ajena al árbol")
  GiGiShell.soltar_pid(100)
  T.igual(abre(m, 300), 1)
end)

T.caso("manda el ancestro más cercano", function()
  local m = mundo()
  proceso(m, 300, 200)
  proceso(m, 200, 100)
  GiGiShell.anclar_pid(100, 4)
  GiGiShell.anclar_pid(200, 5)
  T.igual(abre(m, 300), 5)
end)

T.caso("un lanzamiento que espera gana al pid, el más reciente primero y una sola vez", function()
  local m = mundo()
  -- comm truncado a 15 por el kernel; la pista de anclaje.py llega entera.
  proceso(m, 100, 1, "navegador-inven")
  GiGiShell.anclar_pid(100, 2)
  GiGiShell.esperar_lanzamiento("0001", "navegador-inventado", 3)
  GiGiShell.esperar_lanzamiento("0002", "navegador-inventado", 4)
  T.igual(abre(m, 100), 4)
  T.igual(abre(m, 100), 3)
  T.igual(abre(m, 100), 2, "sin esperas vuelve a mandar el pid")
  GiGiShell.esperar_lanzamiento("0003", "org.ejemplo.visor", 6)
  T.igual(abre(m, 100, { class = "Org.Ejemplo.Visor" }), 6, "por clase")
  GiGiShell.esperar_lanzamiento("0004", "navegador-inventado", 7)
  GiGiShell.fin_espera("0004")
  T.igual(abre(m, 100), 2)
end)

T.caso("a un escritorio lleno no se trae, salvo que flote", function()
  local m = mundo('{"maxVentanasEscritorio":1}')
  m.ventana({ ws = 4 })
  proceso(m, 100, 1)
  GiGiShell.anclar_pid(100, 4)
  T.igual(abre(m, 100), 1)
  T.igual(abre(m, 100, { floating = true }), 4)
end)

T.caso("el registro caduca y los argumentos inválidos no registran nada", function()
  local m = mundo()
  proceso(m, 100, 1)
  GiGiShell.anclar_pid(1, 4)
  GiGiShell.anclar_pid("x", 4)
  GiGiShell.anclar_pid(100, 0)
  GiGiShell.anclar_pid(100, -99)
  GiGiShell.esperar_lanzamiento(nil, "app", 4)
  GiGiShell.esperar_lanzamiento("1", "", 4)
  GiGiShell.fin_espera(nil)
  GiGiShell.soltar_pid(nil)
  T.igual(abre(m, 100), 1)
  GiGiShell.anclar_pid(100, 4)
  GiGiShell.esperar_lanzamiento("2", "app", 5)
  m.ahora = m.ahora + 21
  T.igual(abre(m, 100), 1)
  T.igual(m.avisos, {})
end)

T.caso("ventana sin /proc legible o sin pid: se queda", function()
  local m = mundo()
  GiGiShell.anclar_pid(100, 4)
  T.igual(abre(m, 555), 1)
  T.igual(abre(m, nil), 1)
  T.igual(m.avisos, {})
end)

T.fin()
