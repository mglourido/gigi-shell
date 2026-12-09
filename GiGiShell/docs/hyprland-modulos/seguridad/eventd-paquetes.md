# eventd: silencio durante una actualización de paquetes

`pkg_tx_activa` (`eventd/src/sistema.rs`) no es solo cosa del monitor de archivos: una actualización hace ruido
en casi todos los monitores, y **solo se silencia lo que una actualización provoca por definición**. Siguen
avisando durante una actualización: OOM, errores de E/S, MCE/ECC, kernel panic, throttling, sudo/pkexec/SSH.

## Detección

- **El lock, no el proceso**: `/var/lib/pacman/db.lck` existe exactamente durante la transacción, **incluidos
  los hooks** (cuando llega la mayoría de los eventos), y mirarlo es un `stat` por evento. Para gestores cuyo
  lock es un fichero permanente con `flock` (dpkg) se cae a un `pgrep -x` limitado a uno cada 2 s.
- **`PKG_GRACIA` = 90 s tras soltarse el lock**: `paru`/`yay` lo sueltan y retoman entre repos y AUR, y hooks
  (dkms, mkinitcpio) escriben justo después. Es una **ventana ciega de 90 s por operación de paquetes, aceptada
  a sabiendas**: quien puede correr pacman como root no necesita esconder nada en `/etc`.
- **Un `db.lck` no siempre es una transacción**: si pacman cae, el fichero se queda y todo `/etc` se trataría como
  actualización en silencio. `lock_vigente` lo descarta si es anterior al arranque o si tiene más de
  `LOCK_ANTIGUO` (1 h) y no hay ningún gestor vivo (`PKG_GESTORES`, lista aparte de `PKG_PROCS`: un `pacman -Q`
  no es una transacción). Uno reciente se cree sin mirar procesos (un `pacman -Syu` que lleva horas en
  «¿Continuar?» sigue valiendo). Límites: un gestor fuera de la lista con una transacción de más de 1 h daría
  críticos desde ese momento, y si pacman cae sin reiniciar esa primera hora sigue ciega.
- Durante la transacción la ventana de agrupación de archivos se ensancha (`PKG_CALMA` 30 s / `PKG_TOPE` 900
  s) y se restaura al acabar: con el tope normal, una actualización de tres minutos daría quince resúmenes.

## Qué se descarta en cada monitor

| Monitor | Evento silenciado | Por qué es ruido |
|---|---|---|
| kernel | `gpu.error`, `kernel.modulo-sin-firmar` | reemplazar el `.ko` de nvidia bajo una sesión viva escupe NVRM/`nvidia_drm` *ERROR*; dkms recompilando loguea «loading out-of-tree module» |
| kernel | `app.crash` (segfault) | cambiarle las `.so` a un proceso vivo lo tumba; se descarta **antes** del cooldown para no gastarlo |
| sistema | `servicio.fallo-arranque`, coredumps y tormenta | las units se reinician con los binarios a medio reemplazar |
| unidades | la pasada **entera** | se salta el barrido sin tocar `_known`: una unidad que quede rota se reporta en la siguiente (filtrando solo el aviso se habría sembrado como «preexistente» y no avisaría nunca) |

## La GPU necesita algo más que la ventana de la transacción

Al actualizar `nvidia`/`linux` los módulos del disco se reemplazan pero el cargado sigue siendo el viejo **hasta
reiniciar**: cada acceso a la GPU suelta un `*ERROR*` de `nvidia_drm` horas después. `pkg_sesion_desincronizada`
lo detecta sin preguntar al gestor: `/usr/lib/modules/$(uname -r)` desaparecido, o `/sys/module/nvidia/version`
≠ `modinfo -F version nvidia`. Una vez positivo no se recomprueba (sin reiniciar no puede dejar de ser cierto) y
calla GPU y módulos hasta el reinicio. **No calla en silencio**: la primera vez emite
`sistema.reinicio-pendiente` («Reinicio pendiente», `normal`, autocierre), que es la explicación del silencio y
la acción que lo arregla.
