# CLAUDE.md — inicializador

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

## Qué hace cada script

Los tres los lanza `hypr/gigishell/autostart.lua`, no se ejecutan solos.

| Script | Qué hace |
|---|---|
| `init.sh` | Repone el estado del hardware: brillo (`brightnessctl`), wifi (`nmcli`), bluetooth (`bluetoothctl`), volumen/mute y mute del micrófono (`wpctl`). Lee `~/.config/gigishell/{display,system_state,preferences}.json`, que escribe la interfaz de AGS, y usa valores por defecto cuando falta una clave. |
| `apps-inicio.sh` | Abre, una a una y en su escritorio, las apps de `~/.config/gigishell/apps-inicio.json` (Ajustes > Apps al inicio). Una sola vez por sesión: un `hyprctl reload full-reset` no las repite. La cabecera del script explica el porqué de cada decisión. |
| `desactivar-ahorro.sh` | Pone `forcePowerSave = false` en `~/.config/power-save/config.json` antes de lanzar AGS, para que el ahorro forzado no sobreviva al reinicio. Conserva el resto de ajustes. |

Si añades un script a esta carpeta, añade su fila aquí.

## init.sh: trampas medidas

**La luz nocturna NO la restaura `init.sh`, a propósito.** Antes lanzaba `hyprsunset` con el
`nightLightActive` guardado al cerrar sesión, y eso chocaba con el horario de AGS, que al entrar
reaplica el último disparo: con «desde 08:00 → Apagar», AGS ponía la luz apagada (Quick Settings
la mostraba así) y `init.sh` la encendía igual. Que pasara o no dependía de una carrera: AGS guarda
`display.json` con un debounce de 2 s, y si `init.sh` lo leía antes, se quedaba con el `true`
viejo. El único dueño de `hyprsunset` es `ags/servicios/pantalla/service.ts`; ver su `CLAUDE.md`.

El brillo **no se restaura en un sobremesa** y no hace falta que se restaure: `apply_brightness` sale
si `/sys/class/backlight` está vacío (solo el panel interno de un portátil publica esa clase), porque
allí el brillo lo guarda el **propio monitor** en su firmware y AGS se lo lee por DDC/CI al arrancar.
Cuando sí aplica, la llamada fija `-c backlight`: sin dispositivos de esa clase `brightnessctl` **no
falla** — cae al primer dispositivo `leds` y encendía el **LED de scroll-lock del teclado** en cada
login. Ver [`docs/hyprland-modulos/energia/brillo.md`](../docs/hyprland-modulos/energia/brillo.md).

El volumen espera antes (`wait_for_sink`, techo 10 s): init.sh sale de un `exec-once` de Hyprland
y puede ganarle la carrera al arranque de PipeWire/WirePlumber en la sesión de usuario. Hasta que
WirePlumber no publica un sink por defecto, `@DEFAULT_AUDIO_SINK@` no resuelve y los `wpctl`
fallan **en silencio** — el volumen/mute guardado simplemente no se aplicaba en los arranques que
perdían la carrera.

El `brightness` de `display.json` es la posición del slider (suelo `DIM_FLOOR`), no el porcentaje del panel: aplicarlo
tal cual subía el brillo en cada arranque.
