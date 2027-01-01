-- Variables de entorno de la sesión y quién pisa a quién en el orden de carga de hyprland.lua.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local BASE = {
  GIGISHELL_HYPR_DIR = T.RAIZ .. "/hypr",
  XCURSOR_SIZE = "24", HYPRCURSOR_SIZE = "24", LC_TIME = "es_ES.UTF-8", XDG_CURRENT_DESKTOP = "Hyprland",
  XDG_SESSION_TYPE = "wayland", XDG_SESSION_DESKTOP = "Hyprland", QT_QPA_PLATFORMTHEME = "qt6ct",
  QT_SCALE_FACTOR = "0.9",
}

local function entorno(datetime)
  local m = T.nuevo()
  if datetime then m.gigi("datetime.json", datetime) end
  m.cargar("env")
  return m.envs
end

T.caso("el entorno de fábrica, sin forzar idioma", function()
  T.igual(entorno(), BASE)
  for _, json in ipairs({ "{", "{}", '{"locale":""}', '{"locale":5}', "[1]" }) do
    T.igual(entorno(json), BASE, json)
  end
end)

T.caso("el idioma elegido en Ajustes llega a LANG y LC_ALL", function()
  local envs = entorno('{"locale":"de_DE.UTF-8"}')
  T.igual({ envs.LANG, envs.LC_ALL, envs.LC_TIME }, { "de_DE.UTF-8", "de_DE.UTF-8", "es_ES.UTF-8" })
end)

T.caso("Firefox en Wayland, sin forzar el controlador de vídeo", function()
  local m = T.nuevo()
  m.cargar("env-firefox")
  T.igual(m.envs, { MOZ_ENABLE_WAYLAND = "1", EGL_PLATFORM = "wayland" })
end)

local function sesion(ficheros)
  local m = T.nuevo()
  m.gigi("gpu-perfil", "integrada\n")
  for nombre, texto in pairs(ficheros or {}) do m.gigi(nombre, texto) end
  dofile(T.RAIZ .. "/hypr/hyprland.lua")
  return m
end

T.caso("la regla comodín de monitores va primero y lo guardado en Ajustes la pisa", function()
  local m = sesion({ ["display.json"] = '{"monitors":{"Acme 27 0001":{"mode":"2560x1440@144Hz","scale":1.25}}}' })
  T.igual(m.monitores_cfg[1], { output = "", mode = "preferred", position = "auto", scale = "1" })
  T.igual(#m.monitores_cfg, 2)
  T.igual(m.monitores_cfg[2].output, "desc:Acme 27 0001")
  T.igual(m.opciones["xwayland.force_zero_scaling"], true)
end)

T.caso("los dispositivos de Ajustes pisan a las preferencias fijas", function()
  T.igual(sesion().opciones["input.kb_layout"], "es")
  local m = sesion({ ["devices.json"] = '{"kbLayout":"us","followMouse":2}' })
  T.igual({ m.opciones["input.kb_layout"], m.opciones["input.follow_mouse"] }, { "us", 2 })
end)

T.fin()
