-- gigishell/reglas.lua — reglas de ventana y de capa.
--
-- Los nombres de campo vienen verificados contra los stubs
-- (/usr/share/hypr/stubs/hl.meta.lua: HL.LayerRuleSpec) y la documentación de
-- la API Lua; el ejemplo oficial /usr/share/hypr/hyprland.lua confirma
-- suppress_event / no_focus / float / move. Una regla con un campo mal escrito
-- NO da error: simplemente no casa — de ahí tanta verificación.
--
-- Los regex con backslash van en [[...]]: en un string con comillas, Lua
-- rechaza escapes desconocidos como `\.` en tiempo de compilación.

local util = require("gigishell.util")

-- Tearing en juegos. Sin efecto salvo con general.allow_tearing activo, que decide
-- Ajustes > Juegos (global.allowTearing en display.json, aplicado por gaming.lua).
hl.window_rule({
    name  = "tearing-games",
    match = { class = util.REGEX_CLASE_JUEGO },
    immediate = true,
})

-- Firefox, Kitty & VS Code: opacidad forzada a 1.0 (activa e inactiva).
-- Van por `regla_opacidad` de ventanas.lua, no por hl.window_rule directo: el ajuste
-- «transparencia al perder el foco» (Ajustes > Comportamiento) tiene que poder pisar su
-- opacidad INACTIVA. Si ventanas.lua no cargó, se registran tal cual.
local ok_ventanas, ventanas = pcall(require, "gigishell.ventanas")
local function regla_opacidad(nombre, match, activa, inactiva)
    if ok_ventanas and type(ventanas) == "table" and ventanas.regla_opacidad then
        return ventanas.regla_opacidad(nombre, match, activa, inactiva)
    end
    hl.window_rule({
        name    = nombre,
        match   = match,
        opacity = string.format("%.2f override %.2f override", activa, inactiva),
    })
end

regla_opacidad("firefox-opacity", { class = "firefox" }, 1.0, 1.0)
regla_opacidad("kitty-opacity", { class = "kitty" }, 1.0, 1.0)
-- Clase verificada en `hyprctl clients` con VS Code abierto (coincide con
-- StartupWMClass de com.microsoft.VSCode.desktop).
regla_opacidad("vscode-opacity", { class = [[^com\.microsoft\.VSCode$]] }, 1.0, 1.0)

-- Calculadora
hl.window_rule({
    name  = "qalculate",
    match = { class = "qalculate-gtk" },
    float = true,
})

-- Selector de archivos del portal (Abrir/Guardar de navegadores y apps GTK).
-- Nace tiled y por tanto reordena el tiling del workspace entero para un
-- diálogo que cierras en dos segundos. Clase verificada en el socket de
-- eventos: `openwindow>>…,xdg-desktop-portal-gtk,…`.
--
-- OJO: aquí NO vale un `size = "60% 60%"`. Bajo Lua, size/move
-- van al motor de expresiones (muParser: Window.cpp calculateSingleExpr), que
-- NO tiene operador `%`: la expresión falla y el tamaño simplemente no se
-- aplica, sin error en el log (medido en anidada: la ventana quedaba con su
-- tamaño propio). El equivalente es multiplicar las variables monitor_w/h.
hl.window_rule({
    name  = "portal-file-chooser",
    match = { class = "xdg-desktop-portal-gtk" },
    float  = true,
    size   = "monitor_w*0.6 monitor_h*0.6",
    center = true,
})

-- --- Utilidades de sistema: ventanas de usar y tirar ---
-- Abres el control de volumen, tocas un slider y cierras. Naciendo tiled te
-- reordenan el workspace entero para eso. Clases verificadas lanzando cada app
-- y leyendo `initialClass` de hyprctl clients, no supuestas: varias NO
-- coinciden con el nombre del binario (pavucontrol -> org.pulseaudio.pavucontrol,
-- gnome-disks -> org.gnome.DiskUtility), y adivinarlas deja reglas que no disparan.

hl.window_rule({
    name  = "pavucontrol",
    match = { class = "org.pulseaudio.pavucontrol" },
    float  = true,
    center = true,
})

hl.window_rule({
    name  = "blueman",
    match = { class = "blueman-manager" },
    float  = true,
    center = true,
})

hl.window_rule({
    name  = "nm-connection-editor",
    match = { class = "nm-connection-editor" },
    float  = true,
    center = true,
})

hl.window_rule({
    name  = "gnome-disks",
    match = { class = "org.gnome.DiskUtility" },
    float  = true,
    center = true,
})

-- Vista previa de la cámara ("Probar cámara" en Ajustes / Quick Settings). Es un
-- `mpv` lanzado por `ags/servicios/camara/vistaPrevia.ts` con una clase propia,
-- justo para NO atrapar el mpv con el que el usuario esté viendo una película:
-- la clase la fija ese fichero en `CLASE_VISTA_PREVIA` y las dos deben coincidir
-- literalmente — si se cambia allí y no aquí, la regla no falla, simplemente
-- deja de casar y la vista previa nace tiled reordenando el escritorio entero.
--
-- UNA SOLA REGLA, y la clase propia está MEDIDA, no supuesta. `--x11-name` solo
-- fija la clase bajo XWayland; en una sesión Wayland nativa —la nuestra— mpv se
-- anuncia con el `app_id` de `--wayland-app-id`, que por defecto es "mpv" a
-- secas. `servicios/camara/vistaPrevia.ts` pasa las DOS opciones, y con la
-- ventana abierta `hyprctl clients` devuelve `class: gigishell-camara-preview`, así
-- que esta regla casa por sí sola. Se descartó una segunda de reserva por
-- título (`class ^mpv$` + "vista previa"): sin nada que hacer, y capaz de sacar
-- flotante a 640x480 una película que el usuario tuviera abierta con ese texto
-- en el nombre del archivo.
--
-- 640x480 es el tamaño típico de una webcam y evita la interpolación; `center`
-- la deja donde se está mirando. Sin `size` mpv la abriría al tamaño del stream
-- y una cámara 1080p ocuparía media pantalla para encuadrarse la cara.
hl.window_rule({
    name  = "camara-vista-previa",
    match = { class = "gigishell-camara-preview" },
    float  = true,
    center = true,
    size   = "640 480",
})

-- Diálogo de extracción de Dolphin (KIO). Título fijo "Extraer — Dolphin", sin
-- el nombre del archivo, así que el match por título no varía entre usos.
-- Solo class hubiera flotado también la ventana principal de Dolphin.
hl.window_rule({
    name  = "dolphin-extraer",
    match = { class = "org.kde.dolphin", title = "^Extraer" },
    float  = true,
    center = true,
})

-- Ventanas secundarias de Steam (lista de amigos, chats — el título de un
-- chat es el nombre del amigo, distinto cada vez, así que no se puede fijar
-- uno por uno): todo lo que sea class=steam salvo la ventana principal
-- ("Steam" a secas) nace flotante.
--
-- Deliberadamente SIN `size` ni `center`: Steam pide su propia geometría por
-- ventana (la que usa fuera de Hyprland) y la regla, al aplicarse en el map, deja
-- que la conserve. Sin `persistent_size`: Hyprland no recuerda el tamaño de
-- ventanas X11 (`!isX11` al cerrar en Window.cpp) y aquí no haría nada.
-- Cuidado con el falso negativo que llevó aquí: flotar a mano una
-- ventana YA mapeada tiled (hl.dsp.window.float sobre una existente) le deja
-- la geometría del tiling, que en este monitor es casi media pantalla — se ve
-- como si la regla forzara "tamaño máximo" cuando en realidad no había regla
-- actuando. Hay que juzgar la regla con una ventana recién abierta.
hl.window_rule({
    name  = "steam-ventanas-secundarias",
    match = { class = "steam" },
    float  = true,
})

-- Avisos de Steam ("X está jugando a…"): son ventanas X11 normales, no
-- notificaciones. Desde 0.57 (#16336) una ventana X11 que abre en 0,0 la coloca
-- el compositor, centrada: se fija la esquina inferior derecha de siempre.
hl.window_rule({
    name  = "steam-avisos",
    match = { class = "steam", title = "^notificationtoasts_.*" },
    move  = "monitor_w-window_w-8 monitor_h-window_h-8",
    no_initial_focus = true,
})

-- La regla anterior también atraparía la ventana principal de Steam; esta
-- va después y la vuelve a fijar tiled (las reglas se aplican en orden y la
-- última que casa gana para cada propiedad).
hl.window_rule({
    name  = "steam-principal-tiled",
    match = { class = "steam", title = "^Steam$" },
    float = false,
})

-- Picture-in-Picture de Firefox: flotante y SIEMPRE encima, que es su razón de
-- ser (la ves mientras haces otra cosa). `pin` la mantiene además al cambiar de
-- workspace. Ojo: título sin verificar aquí — si Firefox lo traduce en tu
-- idioma, esta regla no dispara y hay que ajustar el match.
hl.window_rule({
    name  = "firefox-pip",
    match = { class = "firefox", title = "Picture-in-Picture" },
    float = true,
    pin   = true,
})

-- Panel de wifi
hl.window_rule({
    name  = "wifi-panel",
    match = { class = "wifi-panel" },
    float = true,
    move  = "1540 44",
    size  = "340 600",
    pin   = true,
})

-- Si una versión de Hyprland rechaza el blur, se omite solo esa regla.
-- El resto de reglas de capa debe seguir cargando.
local function regla_acrilica(spec)
    local ok, err = pcall(hl.layer_rule, spec)
    if not ok then
        util.notificar("no se pudo aplicar el blur de " .. spec.name .. ": " .. tostring(err):sub(1, 120))
    end
end

regla_acrilica({
    name  = "orion-acrilico",
    match = { namespace = "orion" },
    blur  = true,
    ignore_alpha = 0.1,
})

regla_acrilica({
    name  = "quick-settings-acrilico",
    match = { namespace = "quick-settings" },
    blur  = true,
    ignore_alpha = 0.1,
})

regla_acrilica({
    name  = "notificaciones-acrilico",
    match = { namespace = "notification-panel" },
    blur  = true,
    ignore_alpha = 0.1,
})

regla_acrilica({
    name  = "calendario-acrilico",
    match = { namespace = "calendar-panel" },
    blur  = true,
    ignore_alpha = 0.1,
})

-- La pila de popups es UNA sola superficie que crece al apilar avisos, y
-- Hyprland anima ese cambio de tamaño: mientras dura, el buffer nuevo (más
-- alto) se escala dentro de la caja que aún está creciendo, así que los popups
-- que YA estaban en pantalla se encogen y vuelven — se ve como un pestañeo en
-- el que desaparecen y se vuelven a dibujar. Medido con grim: con la animación
-- activa el rectángulo del popup de arriba cambia durante ~150 ms al llegar el
-- siguiente; sin ella es constante bit a bit. No se anima nada que el usuario
-- quiera ver: la entrada y la salida de cada aviso las hace GTK con sus
-- keyframes (notif-slide-in / notif-slide-out en estilos/style.scss), no el
-- compositor.
hl.layer_rule({
    name  = "notificaciones-popup-sin-anim",
    match = { namespace = "notification-popups" },
    animation = "none",
    -- La misma pila de AGS se ve sobre hyprlock, con título y cuerpo completos.
    -- El valor 1 solo permite verla: los clics, botones y acciones del popup
    -- no deben funcionar sin desbloquear.
    above_lock = 1,
})

-- El menú del logo Arch crece al desplegar las opciones de una función (Wake up,
-- Suspensión falsa) y encoge al plegarlas. Es el mismo caso que la pila de
-- popups: Hyprland animaba el cambio de tamaño y el contenido nuevo se veía
-- aplastado dentro de la caja vieja y creciendo ~200 ms, como si el menú se
-- volviera a abrir (medido con grim en ráfaga). La entrada ya la anima GTK
-- (pop-liquid-in en estilos/_barra.scss).
-- Ojo: es `no_anim = true`. Con `animation = "none"` (lo que usan las otras dos
-- reglas «sin-anim» de este archivo) la animación del cambio de tamaño SEGUÍA
-- igual, medido en la misma ráfaga con Hyprland 0.57 y sin ningún error.
hl.layer_rule({
    name  = "menu-funciones-sin-anim",
    match = { namespace = "functions-menu" },
    no_anim = true,
})

-- La mascota sigue a Quick Settings moviendo el margen de su ventana en cada
-- fotograma. Hyprland animaba además cada uno de esos cambios (`layers`, ~380 ms)
-- y el lagarto iba a remolque del panel al abrirlo y cerrarlo.
hl.layer_rule({
    name  = "mascotas-sin-anim",
    match = { namespace = "gigishell-mascotas" },
    no_anim = true,
})

-- Al aparecer u ocultarse el teclado virtual, Orion se desplaza y Ajustes, Notificaciones y
-- Calendario cambian de alto. Hyprland animaba ese cambio (`layers`, ~380 ms) y los paneles iban a
-- remolque, con el contenido estirado. La entrada de todos la anima GTK. El propio teclado va
-- igual, para que no llegue más tarde que el hueco que se le abre.
hl.layer_rule({
    name  = "orion-sin-anim",
    match = { namespace = "orion" },
    no_anim = true,
})

hl.layer_rule({
    name  = "ajustes-sin-anim",
    match = { namespace = "settings-panel" },
    no_anim = true,
})

hl.layer_rule({
    name  = "notificaciones-panel-sin-anim",
    match = { namespace = "notification-panel" },
    no_anim = true,
})

hl.layer_rule({
    name  = "calendario-sin-anim",
    match = { namespace = "calendar-panel" },
    no_anim = true,
})

hl.layer_rule({
    name  = "teclado-virtual-sin-anim",
    match = { namespace = "osk" },
    no_anim = true,
})

-- La capa de la transición de fondo cubre a awww y awww cambia por debajo a los
-- ~130 ms; con el fundido de entrada por defecto (layersIn, ~180 ms) aún no es
-- opaca y se vería un destello del fondo nuevo. Su fundido lo lleva ella misma.
hl.layer_rule({
    name  = "transicion-fondo-sin-anim",
    match = { namespace = "gigishell-transicion-fondo" },
    animation = "none",
})

regla_acrilica({
    name  = "osd-acrilico",
    match = { namespace = "osd" },
    blur  = true,
    ignore_alpha = 0.1,
})

-- Ref https://wiki.hypr.land/Configuring/Workspace-Rules/
-- "Smart gaps" / "No gaps when only" — descomenta todo si lo quieres usar.
-- hl.workspace_rule({ workspace = "w[tv1]", gaps_out = 0, gaps_in = 0 })
-- hl.workspace_rule({ workspace = "f[1]",   gaps_out = 0, gaps_in = 0 })
-- hl.window_rule({
--     name  = "no-gaps-wtv1",
--     match = { float = false, workspace = "w[tv1]" },
--     border_size = 0,
--     rounding    = 0,
-- })
-- hl.window_rule({
--     name  = "no-gaps-f1",
--     match = { float = false, workspace = "f[1]" },
--     border_size = 0,
--     rounding    = 0,
-- })

--------------------------------
---- WINDOWS AND WORKSPACES ----
--------------------------------

-- See https://wiki.hypr.land/Configuring/Window-Rules/ for more
-- See https://wiki.hypr.land/Configuring/Workspace-Rules/ for workspace rules

hl.window_rule({
    -- Ignore maximize requests from all apps. You'll probably like this.
    name  = "suppress-maximize-events",
    match = { class = ".*" },
    suppress_event = "maximize",
})

hl.window_rule({
    -- Fix some dragging issues with XWayland
    name  = "fix-xwayland-drags",
    match = {
        class      = "^$",
        title      = "^$",
        xwayland   = true,
        float      = true,
        fullscreen = false,
        pin        = false,
    },
    no_focus = true,
})

-- Hyprland-run windowrule
hl.window_rule({
    name  = "move-hyprland-run",
    match = { class = "hyprland-run" },
    move  = "20 monitor_h-120",
    float = true,
})
