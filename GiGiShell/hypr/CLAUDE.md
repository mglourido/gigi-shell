# CLAUDE.md — hypr (Hyprland y sus scripts)

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

Antes de tocar un `.lua`: lee la sección «El config es LUA» de abajo.

Para el directorio, el orden de carga de módulos y qué script se dispara desde dónde, ver
[`docs/hypr-estructura.md`](../docs/hypr-estructura.md). Para el detalle y el porqué de cada módulo (GPU/pantalla/idioma por máquina, energía, ventanas, monitores,
cámara y gestos, USB, puntero, seguridad, almacenamiento, fondos y utilidades), ver
**[`docs/hyprland-modulos/`](../docs/hyprland-modulos/README.md): un documento por módulo, con su índice. Léelo antes de
tocar el script o módulo que nombra su título**, porque casi todos documentan un fallo silencioso
ya medido (efecto sin error visible) que se repite si no se conoce.

Puntos que conviene recordar sin abrir el documento:

- El **perfil de GPU** es machine-specific y lo elige `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil` (fichero local
  fuera del repo), no un comentario a mano. Lo escribe el instalador (paso `gpu`, detección por
  clase PCI en `/sys`) y **nunca pisa uno que ya exista**. `integrada.lua` es el perfil vacío a
  propósito de una Intel/AMD sola: con el fichero ausente, `gpu.lua` avisa en pantalla en cada
  inicio de sesión porque no puede distinguir «no hay nada que configurar» de «no lo he elegido».
  `laptop-hibrida.lua` tampoco exporta nada, así que sirve igual con la NVIDIA apagada por MUX/BIOS
  (desaparece del bus PCI): el preflight solo avisa si además falta el módulo `nvidia`. El perfil
  lo elige siempre el usuario; nada lo cambia solo según el estado de la dGPU.
- `gigishell/dispositivos.lua`, `gigishell/pantalla.lua` y `gigishell/env.lua` leen JSON de
  `~/.config/gigishell/` (dispositivos, pantalla, idioma) escrito por AGS — ausencia de clave = no se
  aplica nada, nunca un valor de fábrica que sorprenda en otra máquina.
- `render.cm_enabled` está deliberadamente **off**: `hyprsunset` posee la CTM de KMS para la luz
  nocturna, y el color management de Hyprland encima lava la imagen.
- El arranque (`gigishell/autostart.lua`) está **escalonado a propósito** (t=0 lo visible, t=1..3,5
  eventos, t=4..5,5 sondeos, t=5..10 lo caro y la autolimpieza t=15; eventd sale a t=0 y se escalona por dentro: todo en pie
  a los 15 s, issue #367) — no captures ese detalle sin leer el documento si vas
  a tocar los tiempos.
- **Nadie llama a `hyprlock` directamente**: los cuatro sitios que bloquean la sesión pasan por
  `hypr/scripts/bloquear.sh`, que sortea el fondo del bloqueo (un wallpaper al azar, vía un symlink
  sin extensión en la caché — hyprlang no sabe sustituir comandos) y lleva la única guarda de
  instancia única, que hyprlock no tiene. Ver
  [`docs/hyprland-modulos/energia/bloqueo.md`](../docs/hyprland-modulos/energia/bloqueo.md).
- **El modo gestos por cámara (SUPER+SHIFT+G) es el único daemon de `hypr/scripts/` que NO sale del
  autostart**: abre la webcam, cuesta medio núcleo y la deja ocupada para el resto de apps (no se
  puede hacer una videollamada con él encendido), así que se pide a propósito. Lo enciende y apaga
  `hypr/scripts/gestos.sh`; el trabajo está en `hypr/scripts/gestos/` y su entorno (venv con
  MediaPipe + modelo de manos) lo instala `install.sh` fuera del repo. **Antes de
  tocarlo lee su sección en [`docs/hyprland-modulos/gestos/README.md`](../docs/hyprland-modulos/gestos/README.md)**: documenta que
  **el pellizco NO saca la ventana del mosaico** (hacerlo movía bien pero la dejaba sin recolocarse
  nunca más: una tilada se recoloca por pasos con la secuencia `preselect`/`movewindow`/`preselect
  none`, y solo una que YA estaba flotando recibe coordenadas), que el arrastre nativo
  (`hl.dsp.window.drag`) **no sigue un cursor warpado** y además acepta cualquier argumento
  respondiendo `ok`, que `w.at` de `HL.Window` es de SOLO LECTURA pero un `pcall` alrededor de la
  asignación devuelve `ok=true, err=nil`, que `hl.dsp.window.move` responde `ok` sin mover nada
  sobre una ventana en mosaico, que un puño cerrado es geométricamente indistinguible de un
  pellizco por distancia pulgar-índice, que OpenCV 5 ya no abre la cámara por nombre **ni pasa de
  640x480 sin pedir MJPG explícitamente** (se acepta, se ignora y no da ningún error), y sobre todo
  que **UN SOLO frame sin mano mataba el gesto entero**: el motor lo trataba como «la mano ya no
  está», tiraba el trayecto y volvía a BUSCANDO con 0,40 s de rearme — y perder un frame es lo
  NORMAL al mover la mano deprisa, porque sale borrosa. Era la causa del «a veces va y a veces no».
  Y que **`num_hands=1` deja que una CARA detectada como mano TAPE la mano de verdad** (la cara
  puntúa 0,98: ocupa la única plaza y la mano no llega, que desde fuera se ve como «no detecta
  nada»); se piden dos y se elige por CONTINUIDAD, no por puntuación. Para medir qué ve la cámara
  sin tocar el escritorio: `gestos.py --diagnostico`, que mide en dos fases —primero SIN manos, para
  contar falsos positivos— porque la tasa de detección a solas no distingue una mano de una cara.

- **La TAPA del portátil no se le quita a logind desde `/etc`, y es a propósito.** Qué hace cerrar
  la tapa lo decide Ajustes > Energía (`accionTapa` en `preferences.json`, ejecutada por
  `gigishell/tapa.lua` desde `switch:on:Lid Switch`), pero para eso hay que desactivar
  `HandleLidSwitch`, que es de logind y de fábrica suspende. Con el botón de encendido eso se
  resolvió con un `ignore` permanente en `/etc`; con la tapa **no se puede**: valdría también para
  el saludador y para una sesión caída, y cerrar el portátil en la pantalla de login lo dejaría
  encendido dentro de la mochila, sin ningún síntoma hasta que quema. Se usa un **inhibidor** de
  logind (sin privilegios) que sostiene `hypr/scripts/tapa-inhibidor.sh` mientras Hyprland viva:
  si la sesión se cae, logind recupera la tapa y vuelve a suspender. Ver su sección en
  [`docs/hyprland-modulos/energia/tapa.md`](../docs/hyprland-modulos/energia/tapa.md) antes de tocar nada de esto — documenta
  también por qué el inhibidor se ata a un `tail --pid` y no a un `sleep`, y por qué «no hacer nada
  si hay una pantalla externa» tiene que reimplementarse a mano.
- **Puente con AGS.** Los requests se registran en `ags/puentes.ts`, y se buscan solo por el
  primer argumento. Un atajo sin reserva usa `ags request` directo. **Quien tenga reserva usa
  `hypr/scripts/pedir-ags.sh`**: `ags request` solo falla con AGS caído, espera sin límite con AGS
  congelado, y `unknown request` o `error: …` salen con código 0, así que un `||` no los ve. Límite:
  al agotarse los 2 s, AGS aún puede atender el request cuando se descongele.
- **Capturas y grabación.** `captura-pantalla.sh` oculta los avisos durante la captura.
  **`hyprshot` termina antes de que el PNG esté escrito** (captura en segundo plano): hay que esperar
  a que se cierre su salida; borrar o comprobar el fichero al volver pierde la captura o el aviso. `grabar-pantalla.sh` coordina el grabador y delega la selección de
  fuentes y códecs en `scripts/lib/grabar-pantalla-*.sh`. El monitor de privacidad publica bajo
  `XDG_CONFIG_HOME` mediante las bibliotecas `scripts/lib/screencast-*.sh`.
- **Un monitor que sondea no usa `sleep N`: usa `esperar_alineado N` de `scripts/lib/espera.sh`.**
  Despierta en los múltiplos de N del reloj de pared (con microsegundos, vía `EPOCHREALTIME`), así
  que todos los periodos que dividen a 60 caen juntos en el segundo :00, a la vez que el tic
  compartido de AGS (`ags/servicios/sistema/reloj.ts`); y espera con un `read -t` builtin, sin
  fork. Medido: RAM, temperatura, batería, screencast y AGS despertando en el mismo :00.0. Con
  `sleep`, cada uno contaba desde su arranque y despertaba la CPU en su propia fase del minuto. En
  AGS, lo equivalente es colgarse de `ticReloj` en vez de un `timeout_add_seconds(60)` propio.
- **Editar un `*-monitor.sh` no afecta al que ya está corriendo**: hace falta `pkill -f
  <script>` + relanzarlo, o `hyprctl reload full-reset` (que sí re-ejecuta el autostart; un
  `hyprctl reload` normal no).

## El config es LUA

Desde Hyprland 0.55 hyprlang está deprecado: **si existe `hyprland.lua`, Hyprland lo carga y no
mira ningún `hyprland.conf`** (la comprobación es una sola vez al arrancar). El config es
**`hypr/hyprland.lua`** + los módulos de **`hypr/gigishell/*.lua`**. Los `.conf` que siguen en
`hypr/` son de **otros programas** (`hypridle`, `hyprlock`, `hyprtoolkit`), que mantienen hyprlang a
propósito. Lo que no puedes dar por hecho al tocar un `.lua`:

- Un error de Lua deja la sesión **sin atajos** salvo `SUPER + Q` (abre kitty). Cada módulo se
  carga con `util.carga` (require + pcall) para que uno roto avise en pantalla y el resto siga. Si
  un arranque sale mal: TTY (`Ctrl+Alt+F2`) y `gigishell checkout -- GiGiShell/hypr`.
  `--verify-config` solo detecta errores de **parseo**, no de ejecución; `bin/preflight.sh` lo pasa
  sobre `hyprland.lua` y además valida los `util.carga()`, los perfiles de `gigishell/gpu.lua` y las
  rutas de `gigishell/autostart.lua`.
- **`hyprctl keyword` no existe** → `hyprctl eval 'hl.config({...})'`.
- **`hyprctl dispatch` con sintaxis legacy tampoco funciona** → `hyprctl dispatch
  "hl.dsp.exec_cmd('cmd')"`. Ninguna de las dos formas falla por código de salida en la sesión
  equivocada (`Invalid dispatcher` sale con rc=0): hay que mirar el stdout (`ok`), no el rc.
- **Un dispatcher conmutable con argumento de CADENA es un TOGGLE SILENCIOSO.**
  `hl.dsp.dpms('on')` NO enciende: `tableToggleAction()` sale por
  `if (!lua_istable(...)) return TOGGLE_ACTION_TOGGLE` y tira el `'on'`, respondiendo `ok`. La forma
  correcta es la TABLA: `hl.dsp.dpms({ action = 'on' })`. Vale para todo `eTogglableAction` (dpms,
  fullscreen, float, pin, lockgroups…). Costó el bug de la pantalla negra al salir de suspensión
  (ver la sección de suspensión en [`docs/hyprland-modulos/energia/salir-suspension.md`](../docs/hyprland-modulos/energia/salir-suspension.md)). Como
  el stdout es `ok` y el rc 0, ni la regla anterior lo detecta: el único síntoma es el estado
  invertido.
- **Desde 0.57 los dispatchers rechazan argumentos de más**, como error de runtime en pantalla y solo
  al ejecutarse: `configerrors` no lo ve si la llamada está dentro de un callback. Admiten 0
  `bring_to_top`, `drag`, `exit`, `no_op` y `toggle_swallow`.
- **Los callbacks tienen timeout** (`LuaCaller.hpp`, 0.57.0): 50 ms en `hl.on`, `hl.timer` y layouts;
  100 ms en binds con función. Nada bloqueante dentro; por eso los `*-monitor.sh` siguen en bash.
- `hyprctl binds -j` devuelve JSON válido desde 0.56.1; en 0.56.0 usa la salida de texto.
- **Todo atajo nuevo debe pasar por el envoltorio `bind()`** de `gigishell/keybinds.lua`, no por
  `hl.bind` directo: no da error, solo deja un bind sordo duplicado encima (los calcula
  `gigishell/nop-binds.lua` contra la tabla `usados` que llena el envoltorio). Los `bindm` van
  **sin opts**: `{ drag = true }` se come el primer arrastre de cada sesión (motivo en la cabecera
  de `keybinds.lua`).
- **La sección «Atajos» de Orion parsea `keybinds.lua` y `variables.lua` como texto**
  (`ags/servicios/escritorios/keybinds.parse.ts`). Un atajo cuyo bind llama a una función de `GiGiShell`
  necesita su etiqueta en `GIGISHELL_LABELS`, o sale como `GiGiShell: <función>`. El titular de una
  sección va en UNA sola línea, tras una línea en blanco y sin otro comentario debajo: un bloque de
  varias líneas no abre grupo y sus atajos se cuelan en la sección anterior sin error. El parser
  cuenta **combinaciones**, no llamadas a `bind()`: una combinación puede llevar varios binds
  (`SUPER + clic izquierdo` lleva tres) y gana el primero.
- Las funciones globales `GiGiShell.*` (`daltonismo`, `toggle_gaps`, `compactar`, `boton_apagado`) las
  llama AGS con `hyprctl eval 'GiGiShell.daltonismo("...")'`: `eval` comparte el estado Lua del config.
- AGS **no genera código Lua**: escribe JSON (`display.json`, `devices.json`, `datetime.json` …) y
  el config lo lee con `util.leer_json`. Un JSON ausente o corrupto degrada al valor por defecto sin
  tumbar la sesión. No hay decodificador JSON nativo en el intérprete embebido: usa el vendorizado
  `gigishell/json.lua` (solo lectura).
- **`size = "60% 60%"` no funciona**: `size` y `move` van al motor de expresiones (muParser), que no
  tiene `%`. La regla se registra sin error y el tamaño no se aplica. Se escribe
  `monitor_w*0.6 monitor_h*0.6`.
- `cursor:no_hardware_cursors = false` se descarta en silencio en 0.56 (queda en auto), por eso
  `gpu/laptop-hibrida.lua` no la pone.
- En `hl.dsp.window.move`, «silent» se dice `follow = false` (un `silent = true` se ignora), y el
  selector por string necesita el prefijo `address:`: un `'0x…'` a secas mueve **la ventana activa**.
  `hl.get_window("0x…")` devuelve `nil`; el objeto sale de `hl.get_windows()`.
