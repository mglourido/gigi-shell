-- Los atajos de teclado. Los nombres de app y las rutas salen de
-- gigishell/variables.lua.
--
-- ═══════════════════════════════════════════════════════════════════════════
-- ⚠️  TODO ATAJO DE ESTE MÓDULO PASA POR EL ENVOLTORIO bind(), NUNCA POR
--     hl.bind DIRECTO.
-- ═══════════════════════════════════════════════════════════════════════════
-- El envoltorio anota cada combinación en `usados` (normalizada), y esa tabla
-- es la que gigishell/nop-binds.lua consulta para NO poner un bind sordo encima
-- de un atajo real. Un atajo nuevo registrado con hl.bind directo NO da ningún
-- error: simplemente nop-binds no se entera y la combinación queda con DOS
-- binds — el tuyo y un no_op sordo de más. Hyprland ejecuta ambos, así que es
-- inofensivo, pero deja los sordos sin reflejar la realidad. Usa el
-- envoltorio.
--
-- Mapeo de tipos de bind de hyprlang a opts de hl.bind:
--   bind   → sin opts          bindl  → { locked = true }
--   bindel → { repeating = true, locked = true }
--   bindm  → SIN OPTS. Ni { mouse = true } (la clave no existe en el parser de
--     opts de hl.bind — medido en 0.56: Keybind.mouse queda false con ella; el
--     ejemplo oficial de /usr/share/hypr/hyprland.lua la lleva de adorno sin
--     que nadie la lea) ni { drag = true }, que ROMPE el primer arrastre. Ver
--     el porqué junto a los binds del ratón, más abajo.

local util = require("gigishell.util")
local vars = require("gigishell.variables")

local mod = vars.mainMod

-- gigishell/ventanas.lua presta el envoltorio que apaga dwindle:smart_split
-- mientras dura una inserción en la que NO hay un ratón señalando el destino
-- (allí está el porqué y la medición). Aquí lo pide SUPER+SHIFT+número.
--
-- pcall + repliegue a "ejecuta la acción tal cual", por el mismo motivo que el
-- require de `aspecto` del final: si ventanas.lua llegara a fallar, un error en
-- este módulo dejaría la sesión SIN NINGÚN ATAJO, y mover una ventana con el
-- reparto de antes es infinitamente mejor que no poder mover nada.
local sin_smart_split = function(accion) return accion() end
do
  local ok, ventanas = pcall(require, "gigishell.ventanas")
  if ok and type(ventanas) == "table" and type(ventanas.sin_smart_split) == "function" then
    sin_smart_split = ventanas.sin_smart_split
  end
end

-- Forma canónica de una combinación: mods ordenados + tecla, todo en
-- mayúsculas — así "SUPER SHIFT + E", "SUPER + SHIFT + E" y "shift+super+e"
-- casan igual aunque cambien el orden, el separador o la caja. La comparte
-- nop-binds (se exporta abajo) para que ambos lados normalicen idéntico.
local function normalizar(keys)
  local partes = {}
  for token in keys:upper():gmatch("[^%s+]+") do
    partes[#partes + 1] = token
  end
  local tecla = table.remove(partes) -- el último token es la tecla; el resto, mods
  table.sort(partes)
  return table.concat(partes, " ") .. "+" .. (tecla or "")
end

local usados = {}

-- Una versión nueva puede retirar un dispatcher o rechazar una combinación.
-- Aísla solo el registro de cada atajo: así no se pierden los siguientes binds
-- ni se propaga el error al entry point de Hyprland. Los fallidos no entran en
-- `usados`, para que nop-binds pueda dejar esa tecla absorbida como respaldo.
local fallo_bind_avisado = false
local function registrar_bind(keys, crear_dsp, opts)
  local ok, dsp = pcall(crear_dsp)
  if ok then
    ok, dsp = pcall(function() return hl.bind(keys, dsp, opts) end)
  end
  if not ok then
    if not fallo_bind_avisado then
      fallo_bind_avisado = true
      pcall(util.notificar, "un atajo de Hyprland no se pudo registrar («" .. keys .. "»): " .. tostring(dsp):sub(1, 150))
    end
    return false
  end
  usados[normalizar(keys)] = true
  return true
end

local function bind(keys, dsp, opts)
  return registrar_bind(keys, function() return dsp end, opts)
end

local function bind_dsp(keys, crear_dsp, opts)
  return registrar_bind(keys, crear_dsp, opts)
end

---------------------------------------------------------------------aplicaciones
--discord
bind_dsp(mod .. "+ CTRL + SHIFT + ntilde ", function()
  return hl.dsp.global("discord:discord-toggle-mute")
end)

--------------------------------------------------------------------- ventanas
bind_dsp(mod .. " + SHIFT + F", function() return hl.dsp.window.fullscreen() end)
-- compactar workspaces (elimina huecos, te sigue al nuevo ID). Enlace TARDÍO a
-- propósito: GiGiShell.compactar la define gigishell/compactar.lua y el orden de
-- carga no debe importar aquí — si ese módulo no cargó, el atajo calla (el
-- fallo de carga ya avisó por util.carga).
bind(mod .. " + ALT + C", function()
  if GiGiShell.compactar then GiGiShell.compactar() end
end)

-- Vista de escritorios: enlace TARDÍO; si el módulo no cargó, el atajo calla.
bind(mod .. " + Tab", function()
  if GiGiShell.vista_escritorios_abrir then GiGiShell.vista_escritorios_abrir() end
end)

------------------------------------------------------------------ herramientas
-- capturas y grabaciones: la TECLA dice el alcance y el SHIFT dice si es foto o
-- vídeo, así que no hay que recordar cuatro combinaciones sueltas:
--
--            captura (foto)        grabación (vídeo)
--   Z  recorte / selección    SUPER+Z          SUPER+SHIFT+Z
--   X  pantalla completa      SUPER+X          SUPER+SHIFT+X
--
-- Estaban en CTRL+F / CTRL+S / CTRL+SHIFT+F / CTRL+SHIFT+S. Moverlas a mainMod
-- devuelve además CTRL+S y CTRL+F a las aplicaciones: eran binds GLOBALES, así
-- que el compositor se los tragaba antes de que llegara a ninguna ventana y en
-- esta sesión no se podía guardar ni buscar con el atajo de siempre.
-- Las dos pasan por captura-pantalla.sh, que emite el aviso «Captura guardada» (con
-- «Abrir ubicación») en vez del de hyprshot. La completa además oculta los popups de
-- notificaciones mientras captura; la de recorte no: ahí el usuario elige la zona.
bind_dsp(mod .. " + Z", function()
  return hl.dsp.exec_cmd(util.script_hypr("captura-pantalla.sh") .. " region " .. vars.ruta_captura_pantalla)
end)
bind_dsp(mod .. " + X", function()
  return hl.dsp.exec_cmd(util.script_hypr("captura-pantalla.sh") .. " monitor " .. vars.ruta_captura_pantalla)
end)

-- modo gestos por cámara (toggle). La MISMA tecla enciende y apaga, como las
-- grabaciones: es un modo, y un modo que se enciende con una combinación y se
-- apaga con otra se queda encendido.
--
-- El atajo lanza el conmutador y no el demonio: `gestos.sh` es quien decide el
-- sentido, comprueba el killswitch de la cámara y avisa si algo falta. Ojo, este
-- modo NO se autoarranca (no hay línea suya en gigishell/autostart.lua) — enciende
-- la webcam y la deja ocupada para el resto de apps, así que se pide a
-- propósito. Ver docs/hyprland-modulos/gestos/README.md.
bind_dsp(mod .. " + SHIFT + G", function() return hl.dsp.exec_cmd(util.script_hypr("gestos.sh")) end)

-- portapapeles
bind_dsp(mod .. " + V", function() return hl.dsp.exec_cmd(util.script_hypr("clipboard-history.sh") .. " picker") end)
-- selector de emojis al estilo Windows; `period` es la tecla física "."
bind_dsp(mod .. " + period", function() return hl.dsp.exec_cmd(util.script_hypr("emoji-picker.sh")) end)
-- panel de notificaciones (toggle)
bind_dsp(mod .. " + N", function() return hl.dsp.exec_cmd("ags request toggle-notifications") end)
-- panel del calendario (toggle)
bind_dsp(mod .. " + K", function() return hl.dsp.exec_cmd("ags request toggle-calendar") end)
-- menú desplegable apps (con traer-instancia-única al workspace actual)
bind_dsp(mod .. " + SPACE", function() return hl.dsp.exec_cmd(util.script_hypr("rofi-launch.py")) end)
-- maximizar ventana
bind_dsp(mod .. " + SHIFT + W", function() return hl.dsp.window.fullscreen({ mode = "maximized" }) end)
-- pegar ventanas (modo compacto) — inline, ver GiGiShell.toggle_gaps abajo
bind(mod .. " + SHIFT + E", function() GiGiShell.toggle_gaps() end)

-- Grabaciones de pantalla

-- Toggle: la misma tecla inicia y detiene (ver grabar-pantalla.sh). Pareja de las
-- capturas de arriba: SHIFT + la misma tecla de alcance.
-- Ventana seleccionada con audio del sistema.
bind_dsp(mod .. " + SHIFT + Z", function()
  return hl.dsp.exec_cmd(util.script_hypr("grabar-pantalla.sh") .. " ventana")
end)
-- Monitor activo con audio del sistema.
bind_dsp(mod .. " + SHIFT + X", function() return hl.dsp.exec_cmd(util.script_hypr("grabar-pantalla.sh")) end)

-- Región arbitraria sin audio, con parada manual.
bind_dsp(mod .. " + SHIFT + P", function()
  return hl.dsp.exec_cmd(util.script_hypr("grabar-pantalla.sh") .. " region")
end)

-- otros
-- El terminal y el gestor de archivos siguen Ajustes > Apps predeterminadas y se
-- resuelven al PULSAR, no al cargar el config (cambiarlos no pide un reload).
-- `vars.*` queda detrás de `||` por si el script o gio fallan.
bind_dsp(mod .. " + Q", function()
  return hl.dsp.exec_cmd(util.script_hypr("abrir-terminal.sh") .. " || " .. vars.terminal)
end)
bind_dsp(mod .. " + SHIFT + C", function() return hl.dsp.window.close() end) -- killactive
-- Cierra una instantánea de las ventanas del workspace activo. Cada cierre se
-- dirige a su ventana original para que el cambio de foco entre cierres no
-- afecte al siguiente; un cliente que falle tampoco impide cerrar los demás.
bind(mod .. " + CTRL + SHIFT + C", function()
  local workspace = hl.get_active_workspace()
  if not workspace then return end

  local ok, ventanas = pcall(hl.get_workspace_windows, workspace)
  if not ok then return end

  for _, ventana in ipairs(ventanas) do
    pcall(function()
      hl.dispatch(hl.dsp.window.close({ window = ventana }))
    end)
  end
end)
bind_dsp(mod .. " + M", function() return hl.dsp.exec_cmd("ags request toggle-quicksettings") end)
-- Carpeta personal con la app de `inode/directory` en mimeapps.list (Dolphin
-- mientras no se cambie), siempre en ventana nueva: ver el script.
bind_dsp(mod .. " + E", function()
  return hl.dsp.exec_cmd(util.script_hypr("abrir-gestor-archivos.sh") .. " || " .. vars.fileManager)
end)
bind_dsp(mod .. " + SHIFT + Q", function() return hl.dsp.window.float({ action = "toggle" }) end)

-- mover ventanas con teclado / mover el foco
--
-- El SHIFT + flecha va con un `preselect` DELANTE, y no es adorno: sin él el
-- lado en el que aterriza la ventana no lo decide la tecla que has pulsado.
-- dwindle resuelve `movewindow <dir>` sacando la ventana del árbol y volviendo
-- a insertarla junto a un "punto focal" = 1 px más allá del borde de tu ventana
-- en esa dirección, a la mitad de ese borde (focalPointForDir). El lado y el eje
-- del corte salen entonces de en qué CUADRANTE del vecino cae ese punto — un
-- ángulo, no la dirección. Con dos ventanas coincide; con tres o más deja de
-- coincidir según las proporciones del vecino, y de ahí que "la misma acción
-- unas veces haga una cosa y otras otra". Medido: lab1 a la izquierda y lab2/lab3
-- partiendo la derecha, mover lab3 a la izquierda la dejaba EN MEDIO (a la
-- derecha de lab1, x=518), no a la izquierda.
--
-- `preselect` fija `m_overrideDirection`, que en dwindle tiene prioridad sobre
-- ese cálculo por cuadrante (y sobre smart_split y force_split): el eje sale de
-- la dirección — izq/dcha parten en vertical, arriba/abajo apilan — y la ventana
-- cae en el lado que has pedido. Con el mismo caso: x=8, a la izquierda del todo.
--
-- El `preselect none` de después limpia el override. Hyprland ya lo consume al
-- reinsertar, pero un `movewindow` que no mueve nada (ventana sola, o el borde
-- del monitor con binds:window_direction_monitor_fallback apagado) sale antes de
-- tocar el árbol y lo dejaría puesto: la SIGUIENTE ventana que abrieras nacería
-- en esa dirección sin que nadie la haya pedido.
for _, d in ipairs({ "left", "right", "up", "down" }) do
  local direccion = d
  bind(mod .. " + SHIFT + " .. d, function()
    hl.dispatch(hl.dsp.layout("preselect " .. direccion))
    hl.dispatch(hl.dsp.window.move({ direction = direccion }))
    hl.dispatch(hl.dsp.layout("preselect none"))
  end)
  bind_dsp(mod .. " + " .. direccion, function() return hl.dsp.focus({ direction = direccion }) end)
end

-- Mover la ventana activa a otro escritorio, yendo o no con ella según
-- Ajustes > Comportamiento (`seguirVentanaAlMover`). Se lee EN VIVO en cada
-- pulsación (util.leer_json, NO util.prefs(): cachea por ejecución del config y
-- el cambio no surtiría efecto hasta el siguiente reload). Ausente o JSON
-- corrupto = seguir, el comportamiento de siempre; por eso la comprobación es
-- `== false` explícito. El "no seguir" se dice `follow = false`: un
-- `silent = true` lo traga sin error (ver gigishell/compactar.lua).
local RUTA_PREFS = util.CONFIG_USUARIO .. "/gigishell/preferences.json"
local function mover_ventana(workspace)
  local seguir = true
  pcall(function()
    local prefs = util.leer_json(RUTA_PREFS)
    if type(prefs) == "table" and prefs.seguirVentanaAlMover == false then seguir = false end
  end)
  sin_smart_split(function()
    hl.dispatch(hl.dsp.window.move({ workspace = workspace, follow = seguir }))
  end)
end

-- cambiar de workspace (mod+[0-9]) y llevarse la ventana (mod+SHIFT+[0-9])
--
-- El SHIFT + número va envuelto: la ventana se REINSERTA en el árbol del
-- escritorio destino, y con smart_split el eje de ese corte lo decidiría el
-- cuadrante del cursor, que aquí no señala nada (has pulsado una tecla, no
-- soltado un ratón). Ver gigishell/ventanas.lua.
for i = 1, 10 do
  local workspace = i
  local tecla = tostring(workspace % 10) -- la tecla 0 es el workspace 10
  bind_dsp(mod .. " + " .. tecla, function() return hl.dsp.focus({ workspace = workspace }) end)
  bind(mod .. " + SHIFT + " .. tecla, function() mover_ventana(workspace) end)
end

-- Escritorio ancla

-- Enlace tardío: si el módulo no cargó, el atajo queda inactivo y util.carga ya avisó.
bind(mod .. " + S", function()
  if GiGiShell.saltar_ancla then GiGiShell.saltar_ancla() end
end)
bind(mod .. " + SHIFT + S", function()
  if GiGiShell.anclar_escritorio then GiGiShell.anclar_escritorio() end
end)

-- recorrer workspaces existentes con mod + rueda
bind_dsp(mod .. " + mouse_down", function() return hl.dsp.focus({ workspace = "e+1" }) end)
bind_dsp(mod .. " + mouse_up", function() return hl.dsp.focus({ workspace = "e-1" }) end)

-- con ALT además, recorrido completo: del 1 al 10 aunque estén vacíos, más
-- cualquier otro normal (id > 0) que exista fuera de ese rango, en orden y en
-- círculo. No hay selector nativo para esto: "r±1" no da la vuelta y "e±1"
-- salta los vacíos, así que la lista se arma a mano en cada giro.
local function recorrer_todos(paso)
  local ids, visto = {}, {}
  for i = 1, 10 do
    ids[#ids + 1] = i
    visto[i] = true
  end
  for _, ws in ipairs(hl.get_workspaces() or {}) do
    if ws.id and ws.id > 0 and not visto[ws.id] then
      ids[#ids + 1] = ws.id
      visto[ws.id] = true
    end
  end
  table.sort(ids)

  local activo = hl.get_active_workspace()
  local actual = activo and not activo.special and activo.id or nil
  local pos
  for i, id in ipairs(ids) do
    if id == actual then pos = i break end
  end
  -- desde un especial (o sin activo) se entra por el primero o el último
  if not pos then pos = paso > 0 and 0 or #ids + 1 end

  local destino = ids[(pos - 1 + paso) % #ids + 1]
  hl.dispatch(hl.dsp.focus({ workspace = destino }))
end
bind(mod .. " + ALT + mouse_down", function() recorrer_todos(1) end)
bind(mod .. " + ALT + mouse_up", function() recorrer_todos(-1) end)

-- llevarse la ventana al workspace siguiente/anterior con mod + SHIFT + rueda
-- (alternativa a mod+SHIFT+número, mismo envoltorio). "r±1" y no "e±1": con
-- "e" no se podría sacar la ventana a un escritorio vacío nuevo.
bind(mod .. " + SHIFT + mouse_down", function() mover_ventana("r+1") end)
bind(mod .. " + SHIFT + mouse_up", function() mover_ventana("r-1") end)

-- mover/redimensionar con mod + botón izq/dcho arrastrando (los bindm)
--
-- ⚠️ SIN OPTS, y NO con { drag = true }: esa opción se comía el PRIMER arrastre
-- de cada sesión (el segundo y siguientes sí iban), tanto al mover como al
-- redimensionar. `drag` fuerza `release = true` (LuaBindingsToplevel.cpp), y en
-- handleKeybinds la pulsación de un bind con release solo llega al dispatcher
-- si es un SPECIALDISPATCHER — que para un handler `__lua` significa tener ya
-- puesto `releasePending`. Ese flag lo pone el propio dispatcher del ratón al
-- ejecutarse, así que en el primer clic aún es falso: la pulsación se traga sin
-- iniciar nada, y solo el soltar (que llega como "terminar arrastre", o sea
-- nada) deja el flag listo para la siguiente vez. El ciclo entero se retrasa un
-- clic. Sin opts la pulsación entra directa, arranca el arrastre y de paso pone
-- `releasePending`, que es lo que hace que el soltar también entre — el camino
-- que el compositor tiene pensado para los dispatchers de ratón en Lua.
--
-- El { mouse = true } del ejemplo oficial no vale como alternativa: hl.bind no
-- lee esa clave (ver la cabecera del módulo).
bind_dsp(mod .. " + mouse:272", function() return hl.dsp.window.drag() end)
bind_dsp(mod .. " + mouse:273", function() return hl.dsp.window.resize() end)

-- Dos binds MÁS sobre la misma combinación que el arrastre: gigishell/reparto-ventanas.lua
-- necesita saber cuándo empieza y cuándo acaba para, si la ventana cayó en un
-- sitio demasiado justo, hacerle hueco a costa de los vecinos. Hyprland ejecuta
-- TODOS los binds de una combinación, así que conviven con el `bindm` de arriba
-- (verificado con un ratón virtual por uinput haciendo el arrastre de verdad:
-- llegan pulsación y soltado, y la ventana se mueve igual). Ojo: esto es
-- `release`, NO el `drag` de la advertencia de aquí arriba — `drag` fuerza
-- release Y cambia el camino de la pulsación, que es lo que rompía el primer
-- arrastre; un bind aparte con release no toca el del dispatcher del ratón.
-- Enlace tardío (el módulo se carga después que este): si no está, no pasa nada.
bind(mod .. " + mouse:272", function()
  if GiGiShell.reparto_arrastre_inicio then GiGiShell.reparto_arrastre_inicio() end
end)
bind(mod .. " + mouse:272", function()
  if GiGiShell.reparto_arrastre_fin then GiGiShell.reparto_arrastre_fin() end
end, { release = true })

-- Clic central sobre un aviso de Steam: lo cierra y silencia los siguientes
-- (gigishell/avisos-steam.lua). `non_consuming`: el clic llega igual a la ventana,
-- así que pegar o abrir enlaces con la rueda sigue funcionando en todo lo demás.
bind("mouse:274", function()
  if GiGiShell.cerrar_aviso_steam then GiGiShell.cerrar_aviso_steam() end
end, { non_consuming = true })

-------------------------------------------------------- teclas multimedia (bindel)
bind_dsp("XF86AudioRaiseVolume", function()
  return hl.dsp.exec_cmd("wpctl set-volume -l 1 @DEFAULT_AUDIO_SINK@ 5%+; timeout 2 ags request volume-osd")
end, { repeating = true, locked = true })
bind_dsp("XF86AudioLowerVolume", function()
  return hl.dsp.exec_cmd("wpctl set-volume @DEFAULT_AUDIO_SINK@ 5%-; timeout 2 ags request volume-osd")
end, { repeating = true, locked = true })
bind_dsp("XF86AudioMute", function()
  return hl.dsp.exec_cmd("wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle; timeout 2 ags request volume-osd")
end, { repeating = true, locked = true })
bind_dsp("XF86AudioMicMute", function()
  return hl.dsp.exec_cmd("wpctl set-mute @DEFAULT_AUDIO_SOURCE@ toggle; timeout 2 ags request mic-osd")
end, { repeating = true, locked = true })
-- El brillo lo aplica AGS (servicios/pantalla/brightness.ts), no brightnessctl
-- desde aquí: el hardware depende de la máquina — panel interno (sysfs) en el
-- portátil, DDC/CI sobre el cable de vídeo en el sobremesa — y AGS además
-- reparte el tramo oscuro (gamma), sincroniza el estado y enseña el OSD.
-- Llamar a `brightnessctl` a pelo era además activamente dañino en un sobremesa:
-- sin dispositivos de clase `backlight` no falla, cae al primer dispositivo
-- `leds` y enciende el LED de scroll-lock.
-- Si AGS no atiende (caído, congelado 2 s, `unknown request` o `error:`) entra el
-- respaldo `gigishell-brillo` (brillo/, Rust), que detecta el hardware por su
-- cuenta y mueve solo el tramo de hardware, sin OSD ni gamma. Va por pedir-ags.sh
-- y no por `ags request … ||` a pelo: esos tres casos salen con código 0 y el `||`
-- no se enteraría (ver «Puente con AGS» en hypr/CLAUDE.md). Ver brillo/CLAUDE.md.
bind_dsp("XF86MonBrightnessUp", function()
  return hl.dsp.exec_cmd(util.script_hypr("pedir-ags.sh") .. " brightness-up >/dev/null || ~/.local/bin/gigishell-brillo up")
end, { repeating = true, locked = true })
bind_dsp("XF86MonBrightnessDown", function()
  return hl.dsp.exec_cmd(util.script_hypr("pedir-ags.sh") .. " brightness-down >/dev/null || ~/.local/bin/gigishell-brillo down")
end, { repeating = true, locked = true })
bind_dsp("XF86Calculator", function() return hl.dsp.exec_cmd("qalculate-gtk") end)

-- Botón de encendido físico. La acción la decide `botonApagado` de
-- preferences.json (Ajustes > Energía), leída EN CADA PULSACIÓN por
-- GiGiShell.boton_apagado (gigishell/boton-apagado.lua — enlace tardío, este módulo
-- NO lo requiere: lo carga el entry point).
-- `locked = true`: tiene que funcionar también con la
-- sesión bloqueada, que es justo cuando más se pulsa.
-- Requiere HandlePowerKey=ignore en logind, o logind apagará el PC igualmente
-- (system/logind.conf.d/99-gigishell-powerkey.conf).
-- Si el módulo no cargó, cae a la acción de fábrica: el botón físico no puede
-- quedar muerto por un error de Lua (misma asimetría fail-open que el módulo).
bind("XF86PowerOff", function()
  if GiGiShell.boton_apagado then
    GiGiShell.boton_apagado()
  else
    hl.exec_cmd("systemctl poweroff")
  end
end, { locked = true })

-- Tapa del portátil. Mismo contrato que el botón de encendido: la acción la
-- decide `accionTapa` de preferences.json (Ajustes > Energía), leída EN CADA
-- CIERRE por GiGiShell.tapa_cerrada (gigishell/tapa.lua — enlace tardío, este módulo
-- NO lo requiere: lo carga el entry point).
-- `locked = true`: la tapa se cierra sobre todo con la sesión ya bloqueada.
-- El nombre del dispositivo es literal y va sin normalizar — "Lid Switch" es como
-- llama el kernel al interruptor ACPI de la tapa en cualquier portátil, y
-- Hyprland compara la cadena TAL CUAL contra "switch:on:" .. nombre (no hay
-- comodín). Para ver el nombre real de una máquina: `hyprctl devices`, sección
-- Switches. En un equipo sin tapa el bind simplemente no se dispara nunca.
-- Requiere que logind suelte el interruptor: lo hace scripts/tapa-inhibidor.sh
-- desde el autostart, mientras esta sesión viva (ver su cabecera).
-- Si el módulo no cargó, suspende: la tapa no puede quedarse sin acción.
bind("switch:on:Lid Switch", function()
  if GiGiShell.tapa_cerrada then
    GiGiShell.tapa_cerrada()
  else
    hl.exec_cmd("systemctl suspend")
  end
end, { locked = true })
-- Abrir la tapa enciende la pantalla SIEMPRE (ver el porqué en gigishell/tapa.lua):
-- con la acción "Apagar la pantalla" no hay nadie más que la encienda.
bind("switch:off:Lid Switch", function()
  if GiGiShell.tapa_abierta then GiGiShell.tapa_abierta() end
end, { locked = true })

-- Requiere playerctl (los bindl de multimedia)
bind_dsp("XF86AudioNext", function() return hl.dsp.exec_cmd("playerctl next") end, { locked = true })
bind_dsp("XF86AudioPause", function() return hl.dsp.exec_cmd("playerctl play-pause") end, { locked = true })
bind_dsp("XF86AudioPlay", function() return hl.dsp.exec_cmd("playerctl play-pause") end, { locked = true })
bind_dsp("XF86AudioPrev", function() return hl.dsp.exec_cmd("playerctl previous") end, { locked = true })

------------------------------------------------------------------------ paneles
-- panel de ajustes (toggle)
bind_dsp(mod .. " + J", function() return hl.dsp.exec_cmd("ags request toggle-settings") end)
bind_dsp(mod .. " + SHIFT + J", function() return hl.dsp.layout("togglesplit") end) -- dwindle
-- Orion. Enlace TARDÍO como los demás GiGiShell.*: lo define gigishell/orion.lua, que
-- comprueba la preferencia `orion` antes de mandar el toggle a AGS.
bind(mod .. " + ALT + SPACE", function()
  if GiGiShell.toggle_orion then GiGiShell.toggle_orion() end
end)
-- toggle de la barra (muestra/oculta; se auto-oculta al pasar el mouse)
bind_dsp(mod .. " + B", function() return hl.dsp.exec_cmd("ags request toggle-bar") end)

-- Suspensión falsa: entrar y salir (el mismo atajo hace las dos cosas, como el
-- resto de los toggles de aquí). El punto de entrada es el `requestHandler` de
-- ags/app.ts, no un script: la lógica —DPMS, bloqueo, DND, brillo, TLP,
-- deshielo— vive entera en AGS y este bind solo la llama.
--
-- `locked = true` NO ES OPCIONAL, y es el motivo por el que este atajo existe.
-- La suspensión falsa bloquea la sesión al entrar (es su puerta de salida
-- normal: desbloquear dispara la secuencia de salida), así que cuando hace
-- falta la red de seguridad hay un hyprlock delante — y un bind SIN `locked`
-- sencillamente no llega a dispararse con un inhibidor de entrada puesto. Sin
-- el flag, el atajo funcionaría en todos los escenarios menos en el único para
-- el que se puso, sin dar ningún error: parecería que la combinación no está
-- asignada. Mismo flag y mismo motivo que las teclas de volumen, brillo,
-- multimedia y el botón de encendido de más arriba.
--
-- OJO con lo que hace y lo que no: salir de la suspensión falsa NO DESBLOQUEA.
-- Restaura brillo, opacidad, DND, perfil TLP y descongela las apps, pero
-- hyprlock sigue delante pidiendo la contraseña — que es justo lo que se quiere
-- de una función que asume que el usuario no está delante.
bind_dsp(mod .. " + SHIFT + D", function()
  return hl.dsp.exec_cmd("ags request toggle-suspension-falsa")
end, { locked = true })

---------------------------------------------------------------------------------
-- GiGiShell.toggle_gaps() — inline de scripts/toggle-gaps-borders.sh.
--
-- El estado "modo compacto" vive en una local de Lua, no en un fichero de
-- $XDG_RUNTIME_DIR como hacía el script: la misma semántica efímera (muere con
-- la sesión), aceptada a propósito. Diferencia menor y ASUMIDA con un
-- `hyprctl reload`: el reload re-ejecuta el config, así que resetea a la vez
-- los gaps (a los valores de ventanas.lua) y este flag — quedan coherentes. El
-- esquema viejo era peor: el reload restauraba los gaps pero el fichero de
-- estado sobrevivía, y el siguiente toggle "restauraba" un estado en el que ya
-- estabas.
--
-- LOS VALORES DE VUELTA YA NO ESTÁN ESCRITOS AQUÍ: salen de la tabla `aspecto`
-- de gigishell/ventanas.lua, que es quien los aplica. Antes eran literales
-- copiados (2.5 / 8 / 6) con una advertencia de "replícalo si los cambias" —
-- una advertencia que no da ningún error cuando se incumple: el toggle
-- "restauraba" un espaciado que ya no era el tuyo y parecía que el atajo
-- estropeaba el diseño. Al leerlos, cambiar los gaps en ventanas.lua basta.
--
-- El require va en pcall y con repliegue a los valores de siempre: si
-- ventanas.lua llegara a fallar, un error aquí dejaría la sesión SIN NINGÚN
-- ATAJO (la trampa nº 1 del config Lua), y perder el toggle de gaps no vale
-- eso. Se resuelve al cargar el config, no en cada pulsación: el callback de un
-- bind tiene 100 ms y esto es una lectura de tabla ya cacheada por require.
local compacto = false
local NORMAL = { gaps_in = 2.5, gaps_out = 8, border_size = 0, rounding = 6 }
do
  local ok, ventanas = pcall(require, "gigishell.ventanas")
  if ok and type(ventanas) == "table" and type(ventanas.aspecto) == "table" then
    for clave in pairs(NORMAL) do
      local v = ventanas.aspecto[clave]
      if type(v) == "number" then NORMAL[clave] = v end
    end
  end
end

-- El modo compacto pone A CERO las mismas cuatro claves que gobierna
-- ventanas.lua, `border_size` incluido — el atajo se llamaba
-- "toggle-gaps-borders" pero nunca tocó el borde, porque el diseño de hoy ya lo
-- tiene a 0 y no se notaba. Poniendo el borde a 0 también, subirlo algún día en
-- ventanas.lua no deja un marco pintado en un modo cuya única razón es que las
-- ventanas se toquen; y la vuelta lo restaura al valor que tenga entonces.
function GiGiShell.toggle_gaps()
  compacto = not compacto
  local v = compacto and 0 or nil
  hl.config({
    general = {
      gaps_in     = v or NORMAL.gaps_in,
      gaps_out    = v or NORMAL.gaps_out,
      border_size = v or NORMAL.border_size,
    },
    decoration = { rounding = v or NORMAL.rounding },
  })
end

-- `usados`/`normalizar` los consume gigishell/nop-binds.lua (require cachea: es
-- la misma tabla que acabamos de llenar, no una copia).
return { usados = usados, normalizar = normalizar }

