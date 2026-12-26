-- hyprland.lua entero, con la config de usuario sana, ausente o rota: ningún módulo
-- puede quedarse sin cargar y los atajos tienen que seguir ahí. `--verify-config`
-- (tests/contratos) comprueba contra el Hyprland real; esto, los ficheros rotos.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local FICHEROS = { "preferences.json", "display.json", "devices.json", "datetime.json",
                   "opacidad-ventanas.json" }

local function cargar_con(contenido)
  local m = T.nuevo()
  if contenido then
    for _, f in ipairs(FICHEROS) do m.gigi(f, contenido) end
  end
  m.gigi("gpu-perfil", "integrada\n")
  dofile(T.RAIZ .. "/hypr/hyprland.lua")
  local atajos = {}
  for _, b in ipairs(m.binds) do atajos[b.teclas] = true end
  return m, atajos
end

local ROTOS = {
  "sin ficheros", nil,
  "vacíos", "",
  "truncados", '{"monitors":{"Acme',
  "binarios", "\0\255\1",
  "número", "5",
  "booleano", "true",
  "cadena", '"x"',
  "lista", "[1,2]",
  "tipos cambiados", [[{"monitors":5,"global":"x","locale":7,"kbLayout":3,"repeatRate":"rápido",
    "temaCursor":{},"forzada":"sí","maxVentanasEscritorio":[],"opacidadVentanasInactivas":[],
    "modoDaltonismo":9,"absorberSuperSinAtajo":"no","escanerAppsInicio":1,
    "anchoMinimoVentana":"x","repartoVentanas":0}]],
  "entradas de monitor rotas", [[{"monitors":{"Acme 1":5,"":{},"Acme 2":{"mode":4,"scale":"x",
    "transform":"y","position":[],"mirrorOf":1}},"global":{"vrrMode":99,"allowTearing":"sí"}}]],
}

T.caso("lo elegido en Ajustes > Dispositivos pisa las preferencias fijas del repo", function()
  T.igual(cargar_con(nil).opciones["input.kb_layout"], "es")
  local m = T.nuevo()
  m.gigi("devices.json", '{"kbLayout":"us"}')
  m.gigi("gpu-perfil", "integrada\n")
  dofile(T.RAIZ .. "/hypr/hyprland.lua")
  T.igual(m.opciones["input.kb_layout"], "us")
  T.igual(m.opciones["ecosystem.no_update_news"], true)
end)

for i = 1, 20, 2 do
  local nombre, contenido = ROTOS[i], ROTOS[i + 1]
  if nombre then
    T.caso("config de usuario: " .. nombre, function()
      local m, atajos = cargar_con(contenido)
      T.igual(m.avisos, {}, "avisos en pantalla")
      T.igual(atajos["SUPER + Q"], true)
      T.igual(atajos["XF86PowerOff"], true)
      m.emitir("hyprland.start")
      m.vencer()
      T.igual(m.avisos, {}, "avisos tras arrancar la sesión")
    end)
  end
end

T.fin()
