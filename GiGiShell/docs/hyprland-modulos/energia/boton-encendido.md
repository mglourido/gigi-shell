# Botón de encendido: `gigishell/boton-apagado.lua` + `system/logind.conf.d/`

Ajustes > Energía decide qué hace la pulsación **corta** del botón (apagar, suspender, hibernar,
bloquear, apagar la pantalla, menú de energía, cerrar sesión, reiniciar o nada). La ejecuta
`GiGiShell.boton_apagado()` desde el bind `XF86PowerOff` de `gigishell/keybinds.lua`, con
**`{ locked = true }`** porque el botón debe responder también con hyprlock puesto.

**El shell no ejecuta la acción, solo guarda la elección** (`botonApagado` en `preferences.json`), y el
config la relee **en cada pulsación** (`util.leer_json`, no la caché de `util.prefs()`). Así el botón
funciona con AGS caído (acción de fábrica: `apagar`) y cambiar el ajuste no necesita recargar nada. La
única acción que pasa por AGS es `menu` (`ags request toggle-power-menu`) y bajo hyprlock **no se hace**:
el menú quedaría debajo del bloqueo y abierto al desbloquear.

## Cuenta atrás de confirmación

Las acciones drásticas (apagar, reiniciar, suspender, hibernar, cerrar sesión) abren un overlay de 5 s
(`ags/modulos/cuenta-atras/`): «Vuelve a pulsar el botón de encendido para cancelar». La acción sale al
llegar a 0; la segunda pulsación, Esc o «Cancelar» la anulan, y **cerrar la tapa durante la cuenta la
adelanta** (ejecuta la acción del botón, no la de la tapa). Se quita en Ajustes > Energía
(`botonCuentaAtras`; solo un `false` explícito la desactiva).

- **Estado y timer viven en Lua** (`pendiente` + `hl.timer`), no en AGS: la tapa y la segunda pulsación
  lo consultan dentro de los 100 ms de un callback. AGS solo pinta (`ags request cuenta-atras …` /
  `cuenta-atras-cerrar`); su «Cancelar» llama a `GiGiShell.boton_cancelar()` por `hyprctl eval`, no se
  cierra solo (la acción saldría igual con la ventana quitada).
- **Sin cuenta atrás con la sesión bloqueada** (hyprlock tapa el overlay: sería una espera invisible) **ni
  con AGS caído** (el request falla y su `|| hyprctl eval "GiGiShell.boton_confirmar()"` ejecuta al
  instante: un botón sin confirmación es mejor que uno que no hace nada).
- **Ni con el apagado bloqueado** por el [Wake up](inactividad.md#bloquear-apagado): sale el aviso del
  rechazo en vez de una cuenta de algo que no va a pasar.
- **La cancelación va fuera del `pcall` fail-open**: la reserva de ese `pcall` es apagar, y un fallo al
  cancelar no puede acabar apagando.
- Límite: un `hyprctl reload` a mitad de la cuenta cancela el `hl.timer` y la acción no sale; el overlay
  se cierra solo a los ~7,5 s.
- Para probar sin apagar: sustituir las acciones con `hyprctl eval
  'package.loaded["gigishell.boton-apagado"].acciones.apagar = function() … end'`, disparar
  `GiGiShell.boton_apagado()` / `GiGiShell.tapa_cerrada()` y `hyprctl reload` al acabar.

## Ceder la tecla a Hyprland: `HandlePowerKey=ignore`

`systemd-logind` maneja esa tecla por su cuenta (`HandlePowerKey`, `poweroff` de fábrica) a nivel de
asiento, sin pasar por el compositor. Sin cederla, las dos acciones ocurren a la vez, gana el apagado de
logind y el PC se apaga elijas lo que elijas, sin error. De ahí
`system/logind.conf.d/99-gigishell-powerkey.conf` (`HandlePowerKey=ignore`), que **no se symlinkea**: lo
copia `install.sh` y recarga con **`systemctl reload systemd-logind`** (no `restart`, que puede llevarse
la sesión). La pulsación **larga** se deja como está (`HandlePowerKeyLongPress`): es la salida de
emergencia del firmware y no debe depender del shell.

**La UI comprueba la propiedad real de logind**, no la presencia del fichero (`busctl --system
get-property … HandlePowerKey` en `ags/servicios/energia/botonEncendido.ts`). Solo avisa cuando la
elección de verdad no puede cumplirse: con `apagar` el resultado es el mismo, y un `null` (no se pudo
consultar) tampoco avisa.
