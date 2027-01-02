# Estructura de `hypr/`

Mapa de qué hay en `hypr/` y en qué orden se carga. Para el **porqué** de cada decisión (por qué el
arranque se escalona así, qué falla si tocas X sin saber Y) ver [`../hypr/CLAUDE.md`](../hypr/CLAUDE.md)
y las secciones de [`hyprland-modulos/README.md`](hyprland-modulos/README.md), que este documento no duplica.

El config es **Lua**: si existe `hyprland.lua`, Hyprland lo carga y no mira ningún `hyprland.conf`.
Los `.conf` que hay en `hypr/` son de **otros programas** (`hypridle`, `hyprlock`, `hyprtoolkit`), que
mantienen hyprlang a propósito.

## Árbol

```text
hypr/                        (symlink: ~/.config/hypr)
├── hyprland.lua             punto de entrada: carga los módulos en orden
├── gigishell/               los módulos del config
│   ├── util.lua             carga protegida, lectura de JSON, avisos en pantalla
│   ├── json.lua             decodificador JSON vendorizado (Hyprland no trae uno)
│   ├── variables.lua        nombres de app y rutas
│   └── gpu/                 un módulo por perfil de GPU
├── hypridle.conf            otro binario; los tiempos llegan por scripts/hypridle.sh
├── hyprlock.conf            pantalla de bloqueo, base sin meteorología
├── hyprlock-tiempo.conf     añade meteorología si hay ubicación permitida
├── hyprtoolkit.conf         paleta de todas las apps hyprtoolkit (polkit, guiutils)
├── fondo-predeterminado.jpg
├── shaders/                 filtros de daltonismo (`.frag`)
└── scripts/                 todo el scripting; `lib/` se carga con `source`, no se ejecuta
```

## Carga de `hyprland.lua`

Fija `render.cm_enabled = false` (la luz nocturna la gestiona `hyprsunset`) y carga los módulos de
`gigishell/` con `util.carga()` (`require` + `pcall`): **un módulo roto avisa en pantalla y no tumba
el resto**. La lista y su orden están en `hyprland.lua`, una línea comentada por módulo; este
documento no la copia para que no se desactualice. Por grupos:

| Grupo | Módulos |
|---|---|
| Entorno y pantalla | `env`, `monitores`, `pantalla`, `input` (con `redimensionar-touchpad`) |
| Aspecto | `ventanas`, `animaciones`, `reglas` |
| Funciones `GiGiShell.*` | `compactar`, `boton-apagado`, `tapa`, `daltonismo`, `orion`, `ancla-escritorio`, `vista-en-vivo`, `blur-suave`, `vista-escritorios` |
| Atajos y arranque | `keybinds`, `autostart`, `escaner-apps` |
| Colocación de ventanas | `reparto-ventanas`, `anclaje-temprano`, `limite-ventanas`, `traer-steam`, `avisos-steam` |
| Sistema y máquina | `permisos`, `gpu`, `gaming`, `userprefs`, `dispositivos`, `env-firefox` |
| Último | `nop-binds` |

**Qué orden importa:**

- `pantalla` pisa al comodín de `monitores`, y `dispositivos` pisa a `userprefs`.
- `anclaje-temprano` va antes que `limite-ventanas`: el tope tiene que ver la ventana ya colocada.
- `nop-binds` va el último: necesita saber qué combinaciones usó `keybinds`.
- Las funciones `GiGiShell.*` cargan antes de `keybinds` solo por claridad; el orden real no las ata.

Al final, `hyprland.lua` llama a `GiGiShell.daltonismo()` para que cada `hyprctl reload` reaplique el
filtro, no solo el arranque.

**Lo que AGS ajusta desde la UI llega por JSON.** `pantalla.lua` lee `~/.config/gigishell/display.json`,
`dispositivos.lua` lee `devices.json` y `env.lua` saca el idioma de `datetime.json`. AGS escribe el
dato y el config decide. Un JSON ausente o corrupto degrada al comodín (240 Hz → 60, escala 1.25 → 1)
sin tumbar la sesión: `util.leer_json` devuelve `nil` y el módulo sale sin aplicar nada. Hay más
ficheros del mismo estilo (`opacidad-ventanas.json`, `preferences.json` para la acción de la tapa).

## Perfiles de GPU: `gigishell/gpu/`

Cuatro módulos (`laptop-hibrida`, `sobremesa-nvidia`, `sobremesa-amd`, `integrada`). El perfil lo dice
`${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil`, un fichero local fuera del repo que escribe el instalador y que
nunca pisa. Cómo se elige, la tabla de hardware y cómo cambiarlo: [SETUP.md](SETUP.md#perfil-de-gpu).

- `integrada.lua` no configura nada **a propósito**: es la forma de decir «Intel o AMD sola, nada que
  ajustar». Con el fichero ausente `gpu.lua` no puede distinguir eso de «no lo he elegido» y avisa en
  cada inicio.
- Ausente o con un nombre inválido, no se aplica ningún perfil y sale un aviso; el compositor arranca
  igual.
- Tras cambiar de tarjeta, cierra sesión y vuelve a entrar: una recarga no quita las variables de
  entorno que el compositor y sus apps ya heredaron.

## `hypridle` y `hyprlock`

Son binarios `hypr*` aparte, en hyprlang.

- **`hypridle`** lo lanza `autostart.lua` a través de `scripts/hypridle.sh`, que traduce
  `~/.config/gigishell/inactividad.json` a las variables `$IDLE_*` del `.conf`. Es la única forma de
  lanzarlo: uno a pelo arranca con los valores por defecto. Sus `on-timeout` pasan por
  `scripts/idle-action.sh`, la puerta del Wake up.
- **`hyprlock`** nunca se lanza directo: `hypridle`, `idle-action.sh` y AGS pasan por
  `scripts/bloquear.sh`, que elige el fondo con `scripts/fondo-bloqueo.py` (avanza la cola sin repetir
  hasta agotar cada vuelta) y lleva la única guarda de instancia única. El widget del tiempo solo se
  añade si `datetime.json` permite una ubicación con coordenadas; entonces consulta Open-Meteo cada
  diez minutos mientras dura el bloqueo.
- **Primera tecla tras despertar:** con la pantalla apagada, Hyprland puede usarla para activar DPMS
  antes de entregarla al bloqueo, y tras suspender hay [un fallo abierto en hyprlock](https://github.com/hyprwm/hyprlock/issues/499)
  por el que la primera pulsación puede perderse con la pantalla ya visible. No simules teclas ni
  toques PAM para compensarlo. El campo mantiene los puntos visibles para que se vea cuántos
  caracteres se registraron.

## `hypr/scripts/`: qué los dispara

Cuatro disparadores.

**1. `autostart.lua`**, con un calendario escalonado. La tabla resume el reparto; los tiempos exactos y
el motivo de cada uno están en [`hyprland-modulos/config-lua/README.md`](hyprland-modulos/config-lua/README.md#arranque-escalonado).

| Cuándo | Qué |
|---|---|
| t=0 | Lo que se ve o no puede perder eventos: `wallpaper.sh`, `hypridle.sh`, el portapapeles, `tapa-inhibidor.sh`, `gigishell-eventd` (sus partes caras se escalonan por dentro) |
| t=0,5 | `updates-monitor.sh`: los iconos de actualizaciones salen con la barra (primera pasada local sin red; todo con `nice`/`ionice`) |
| t=1–3 | Monitores dirigidos por eventos: `bt-`, `usb-`, `wifi-`, `screencast-` y `camara-monitor.sh` |
| t=3,5 | Apps de inicio (`inicializador/apps-inicio.sh`) |
| t=4–5,5 | Sondeos de estado: `ram-`, `temp-`, `battery-` y `disk-monitor.sh` |
| t=5–10 | Lo caro: `boot-healthcheck.sh` (tras `esperar-arranque.sh 3 8`) y `actualizar-firmas.sh --auto` |
| t=15 | `limpieza-arranque.sh`: no es un daemon, lee un JSON, decide y sale |

El retardo es una propiedad del **arranque** y vive en la llamada, no en los scripts: AGS relanza
`updates-monitor` y `screencast-monitor` desde sus interruptores de Ajustes y un `sleep` interno haría
tardar el interruptor. Son `sleep N &&` y no `hl.timer` porque un `hyprctl reload` cancela los timers
pendientes.

**2. Atajos** (`gigishell/keybinds.lua`, que es la lista de verdad): lanzan `rofi-launch.py`,
`clipboard-history.sh picker`, `emoji-picker.sh`, `captura-pantalla.sh`, `grabar-pantalla.sh`,
`gestos.sh`, `abrir-terminal.sh` y `abrir-gestor-archivos.sh`; las teclas de brillo pasan por
`pedir-ags.sh` con `gigishell-brillo` de reserva.

- `gestos.sh` es el único que enciende y apaga un **daemon** que no sale de `autostart.lua`: abre la
  webcam y la deja ocupada, así que se pide a propósito. El trabajo vive en `scripts/gestos/`.
- Cinco atajos **ya no llaman a ningún script**: son funciones Lua dentro del config
  (`GiGiShell.toggle_gaps`, `compactar`, `boton_apagado`, `daltonismo`, `toggle_orion`). AGS invoca las
  que necesita con `hyprctl eval 'GiGiShell.<fn>(…)'`.

**3. Invocados por AGS:** `updates-monitor.sh` y `screencast-monitor.sh` (interruptores maestros, con
`pkill` + relanzado), `updates-monitor.sh --revisar` (búsqueda manual de Ajustes > Actualizaciones), `limpieza-arranque.sh --ahora`, `wallpaper.sh <ruta>` o `--random` (Orion),
`lanzar-anclado.py` (lanzador de Orion), `desinstalar-app.sh` y `usb-open.sh`. El análisis y
las limpiezas sueltas de Almacenamiento los hace el binario `gigishell-almacenamiento`.
`usb-monitor.sh` llama él mismo a `usb-eject.sh` (botón «Expulsar») y a `usb-repair.sh` (automático
ante un volumen sucio).

**4. Seguridad y sandboxing**, encadenados más que disparados desde fuera: `gigishell-eventd`
(`eventd/`) llama a `run-untrusted.sh` («Lanzar aislado») y a `scan-file.sh` («Escanear», también
usado desde Ajustes > Seguridad). `run-untrusted.sh` lanza la jaula a través de `jaula-wayland.py`
(el socket Wayland restringido). `scan-downloads.sh` es el escaneo forzado desde esa sección y
`borrar-cache-antivirus.sh` su botón «Borrar caché del escáner».

**Aparte:**

- `anclaje.py` no lo lanza nadie: lo importan como observador `rofi-launch.py` y `lanzar-anclado.py`.
- `amenazas.py` tampoco: lo importa `lanzar-anclado.py` para avisar antes de lanzar algo marcado por el antivirus
  (`docs/hyprland-modulos/seguridad/eventd-descargas.md` § «Aviso al lanzar»).
- `scripts/lib/` se carga con `source`. `gaming-gate.sh` congela los sondeos caros mientras juegas o en
  modo ahorro; lo usan `updates-monitor.sh` y `wallpaper.sh`, y los sondeos SMART y de unidades de
  `gigishell-eventd` aplican la misma regla en Rust. Su escáner de Descargas usa una pausa propia
  (`dlPauseWhileGaming`); ver [`../eventd/CLAUDE.md`](../eventd/CLAUDE.md).

## Ver también

- [`SETUP.md`](SETUP.md): instalación y perfil de GPU.
- [`hyprland-modulos/README.md`](hyprland-modulos/README.md), [`../hypr/CLAUDE.md`](../hypr/CLAUDE.md) y
  [`../CLAUDE.md`](../CLAUDE.md): el porqué detrás de cada script y cada decisión no obvia.
