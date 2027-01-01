-- Arranque de la sesión: qué se lanza, en qué orden y que lo lanzado existe y es ejecutable.
-- Un script renombrado o sin permiso no da error: su monitor simplemente no está.
local LS = io.popen -- el de verdad: T.nuevo() lo sustituye
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function arrancar()
  local m = T.nuevo()
  m.cargar("autostart")
  local antes = #m.ordenes
  m.emitir("hyprland.start")
  return m, antes, table.concat(m.ordenes, "\n")
end

local function posicion(texto, trozo)
  return (assert(texto:find(trozo, 1, true), "no se lanza: " .. trozo))
end

local function veces(texto, trozo)
  local n, desde = 0, 1
  while true do
    local i = texto:find(trozo, desde, true)
    if not i then return n end
    n, desde = n + 1, i + 1
  end
end

-- Los marcadores del arranque actual: cada uno, una sola vez.
local LANZADOS = {
  "gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'", "awww-daemon", "wallpaper.sh",
  "ags/scripts/arrancar.sh", "hypridle.sh", "tapa-inhibidor.sh", "inicializador/init.sh", "apps-inicio.sh",
  "/hyprpolkitagent/hyprpolkitagent", "limpiar-portapapeles.sh' al-iniciar", "clipboard-history.sh' start", "gigishell-eventd",
  "updates-monitor.sh", "bt-monitor.sh", "usb-monitor.sh", "wifi-monitor.sh", "screencast-monitor.sh",
  "camara-monitor.sh", "ram-monitor.sh", "temp-monitor.sh", "battery-monitor.sh", "disk-monitor.sh",
  "boot-healthcheck.sh", "actualizar-firmas.sh' --auto", "limpieza-arranque.sh",
}

T.caso("cargar el config no lanza nada: todo espera a hyprland.start", function()
  local m, antes = arrancar()
  T.igual(antes, 0)
  T.igual(m.despachos, {})
end)

T.caso("se lanza cada pieza del escritorio, una sola vez", function()
  local _, _, todo = arrancar()
  for _, trozo in ipairs(LANZADOS) do T.igual(veces(todo, trozo), 1, trozo) end
end)

T.caso("todo lo que se lanza del repositorio existe y es ejecutable", function()
  local m, _, todo = arrancar()
  local n = 0
  local cfg = m.hogar .. "/.config/"
  for lanzada in todo:gmatch("'([^']+%.sh)'") do
    n = n + 1
    local ruta = lanzada:sub(1, #cfg) == cfg and T.RAIZ .. "/" .. lanzada:sub(#cfg + 1) or lanzada
    assert(os.execute("test -x '" .. ruta .. "'"), "no existe o no es ejecutable: " .. ruta)
  end
  assert(n >= 20, "solo se han encontrado " .. n .. " scripts")
end)

T.caso("ningún monitor del repositorio se queda sin lanzar", function()
  local m = T.nuevo()
  m.cargar("autostart")
  m.emitir("hyprland.start")
  local todo, n = table.concat(m.ordenes, "\n"), 0
  local f = assert(LS("ls '" .. T.RAIZ .. "/hypr/scripts'"))
  for nombre in f:lines() do
    if nombre:match("%-monitor%.sh$") then
      n = n + 1
      posicion(todo, "/" .. nombre)
    end
  end
  f:close()
  assert(n >= 10, "solo se han encontrado " .. n .. " monitores")
end)

T.caso("lo que depende de otra cosa va detrás de ella", function()
  local _, _, todo = arrancar()
  -- El CSS se compila antes de abrir el shell, y el ahorro se deshace antes de que AGS lo lea.
  assert(posicion(todo, "compilar-css.sh") < posicion(todo, "arrancar.sh"))
  assert(posicion(todo, "ags quit") < posicion(todo, "arrancar.sh"))
  assert(posicion(todo, "desactivar-ahorro.sh") < posicion(todo, "arrancar.sh"))
  assert(posicion(todo, "exec awww-daemon") < posicion(todo, "wallpaper.sh"))
  -- Vaciar el historial (si se pidió) antes de reponerlo y de empezar a guardar.
  assert(posicion(todo, "al-iniciar") < posicion(todo, "clipboard-history.sh' persistir"))
  assert(posicion(todo, "clipboard-history.sh' persistir") < posicion(todo, "clipboard-history.sh' start"))
  assert(posicion(todo, "esperar-arranque.sh") < posicion(todo, "boot-healthcheck.sh"))
end)

T.caso("el tope de reservas de memoria sale de Ajustes: 9 (el de fábrica) es sin límite", function()
  local function tope(prefs)
    local m = T.nuevo()
    if prefs then m.prefs(prefs) end
    m.cargar("autostart")
    m.emitir("hyprland.start")
    return table.concat(m.ordenes, "\n"):match("(%S+) bash '[^']*/ags/scripts/arrancar%.sh'")
  end
  T.igual(tope('{"limiteArenasMemoria":1}'), "MALLOC_ARENA_MAX=1")
  T.igual(tope('{"limiteArenasMemoria":8}'), "MALLOC_ARENA_MAX=8")
  local SIN = "/.config/inicializador/desactivar-ahorro.sh';"
  assert(tope():sub(-#SIN) == SIN)
  for _, valor in ipairs({ '"x"', "9", "0", "-1" }) do
    assert(tope('{"limiteArenasMemoria":' .. valor .. '}'):sub(-#SIN) == SIN, valor)
  end
end)

T.caso("el arranque combina XDG con los recursos de la configuración abierta", function()
  local m = T.nuevo()
  local activa = m.hogar .. "/config de Hyprland"
  local xdg = m.hogar .. "/config personal"
  m.entorno.XDG_CONFIG_HOME = xdg
  m.escribir("config de Hyprland/scripts/pedir-ags.sh", "#!/bin/sh\n")
  package.path = activa .. "/?.lua;" .. package.path
  m.cargar("env")
  m.cargar("autostart")
  m.emitir("hyprland.start")
  local todo = table.concat(m.ordenes, "\n")
  T.igual(m.envs.GIGISHELL_HYPR_DIR, activa)
  posicion(todo, "'" .. activa .. "/scripts/hypridle.sh'")
  posicion(todo, "bash '" .. xdg .. "/ags/scripts/arrancar.sh'")
  posicion(todo, "'" .. xdg .. "/inicializador/init.sh'")
end)

T.caso("un archivo de entrada suelto carga los módulos y recursos instalados en XDG", function()
  local m = T.nuevo()
  local xdg = m.hogar .. "/config personal"
  local activa = m.hogar .. "/solo el archivo"
  m.entorno.XDG_CONFIG_HOME = xdg
  m.escribir("config personal/gigishell/gpu-perfil", "integrada\n")
  local entrada = assert(io.open(T.RAIZ .. "/hypr/hyprland.lua"))
  local copia = m.escribir("solo el archivo/mi-config.lua", entrada:read("*a"))
  entrada:close()
  assert(os.execute("ln -s -- \"$(readlink -f '" .. T.RAIZ .. "/hypr')\" '" .. xdg .. "/hypr'"))
  package.path = activa .. "/?.lua;" .. activa .. "/?/init.lua"
  dofile(copia)
  m.emitir("hyprland.start")
  local todo = table.concat(m.ordenes, "\n")
  T.igual(m.envs.GIGISHELL_HYPR_DIR, xdg .. "/hypr")
  posicion(todo, "'" .. xdg .. "/hypr/scripts/hypridle.sh'")
  posicion(todo, "bash '" .. xdg .. "/ags/scripts/arrancar.sh'")
end)

T.caso("los monitores arrancan escalonados, nunca dos a la vez", function()
  local m = arrancar()
  local esperas, n = {}, 0
  for _, orden in ipairs(m.ordenes) do
    local s = orden:match("^sleep ([%d%.]+) && ")
    if s then
      assert(not esperas[s], "dos arranques a los " .. s .. " s")
      esperas[s], n = true, n + 1
    end
    if orden:match("%-monitor%.sh") then assert(s, "monitor sin espera: " .. orden) end
  end
  assert(n >= 12)
end)

T.fin()
