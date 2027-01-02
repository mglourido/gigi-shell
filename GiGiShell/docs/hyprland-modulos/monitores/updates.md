# Update monitor (`updates-monitor.sh`)

Comprueba actualizaciones pendientes y publica solo las **importantes** como iconos de la barra
(`ags/modulos/barra/indicadores/sistema/Actualizaciones.tsx`): **un icono para el kernel y otro para los
drivers de GPU**, cada uno visible solo si su categoría tiene algo. Las actualizaciones ordinarias no
muestran icono (eran ruido): solo salen como contexto («Otros: N paquetes») en el popover. No emite avisos.

Se lanza desde `autostart.lua` a t=0,5 (`sleep 0.5 && …`), junto a AGS, para que los iconos estén cuando
aparece la barra: la primera pasada es local (BD temporal de la sesión anterior, sin red) y la
sincronización por red va detrás; ambas con `nice -n19 ionice -c3`, así que apenas compiten con el
arranque. Antes iba a t=5 y los iconos tardaban segundos. El retardo vive en la llamada porque el toggle
maestro de AGS lo re-ejecuta en caliente y ahí se quiere inmediato.

## Qué hace

Todo el sondeo es **de solo lectura y sin sudo**, una rama por familia de distro (`/etc/os-release`):
Arch/CachyOS → `checkupdates` (pacman-contrib; BD temporal en la caché del usuario, nunca la del sistema;
respaldo `pacman -Qu`), Fedora → `dnf -q check-update`, Debian/Ubuntu → `apt list --upgradable` **sin
`apt update`**. Cada paquete cae en un cubo: *GPU* (fabricante presente según sysfs), *kernel* (`linux`,
`linux-*`, `kernel`, `kernel-*`; `util-linux` no casa) o *sistema* (solo contado). Resultado atómico (tmp +
`mv`, construido con `jq` para escapar) en `~/.config/gigishell/updates.json`:
`{checkedAt, distro, updateCmd, system, kernel: [{name, from, to}], gpu: […], systemSample: [≤20 nombres]}`. El
widget lo vigila con `Gio.FileMonitor`; ausente o corrupto = «sin actualizaciones». Sin `jq` sale sin
escribir. Un error de consulta conserva el último JSON (no se confunde con «ninguna pendiente»).

- **Detección de GPU una sola vez**, leyendo clase y fabricante en `/sys/bus/pci/devices` (mismo criterio
  que el instalador; sin `lspci`/`grep`). Solo cuentan las clases `0x03`: un procesador AMD no convierte una
  NVIDIA en una Radeon. Se admiten ambas marcas a la vez y dispositivos sin driver. El filtro por hardware
  evita avisos de paquetes NVIDIA que queden tras cambiar a Radeon; los patrones de paquetes (Mesa/RADV,
  firmware, libs multilib/multiarch…) están en el script.
- **Una sola ejecución de `jq`** para generar el resultado; solo se acumulan los 20 nombres que muestra
  `systemSample` (el contador incluye todos).

## Retirar el aviso al actualizar por fuera

Un único `inotifywait -m` está activo desde antes de la primera consulta (también durante consultas y
pausas), con los eventos por un pipe anónimo, sin ficheros auxiliares. Recrear el vigilante en cada espera
perdía una instalación terminada durante `run_check` y dejaba `updates.json` obsoleto.

- En Arch se observa el **borrado de `db.lck`** en `pacman-conf DBPath`: vigilar solo `/local` y esperar 5 s
  de calma no garantiza el fin (los hooks pueden tardar minutos). Debian y Fedora vigilan `/var/lib/dpkg` y
  `/var/lib/rpm`. Los eventos se agrupan hasta 5 s sin actividad; si arranca otra transacción, se espera
  también.
- El refresco por cambios locales **no sincroniza repositorios** (`checkupdates --nosync`, `dnf
  --cacheonly`, caché de APT). El arranque y el intervalo mantienen sus consultas completas, y antes de la
  primera se refresca localmente el estado de la sesión anterior. Sin `inotify-tools` o si falla la
  vigilancia queda el respaldo periódico; con `updatesPeriodic` apagado, el proceso sale.
- **`pacman -Qu` sale con 1 tanto sin pendientes como al fallar**; se distinguen por stderr. Tratar todo 1 como
  error dejaba el icono puesto tras instalarlo todo. Además, en un refresco local (p. ej. al arrancar, con `/tmp`
  vacío) la BD del sistema puede ser más vieja que la de `checkupdates`: si no ve pendientes, el aviso solo se
  retira cuando ningún paquete con icono sigue en la versión `from` publicada.
- **`blocking()`** (hijo en segundo plano + `wait`) envuelve la lectura del pipe y los `sleep`: un `read`
  directo tenía una carrera (un SIGTERM justo antes de entrar a leer quedaba pendiente hasta otro evento).
  Al salir se cierra el descriptor y se mata y recoge el vigilante: desactivar el monitor no deja un
  `inotifywait` huérfano.

## Revisión a petición (`--revisar`)

La lanza el botón «Buscar actualizaciones» de Ajustes > Sistema > Actualizaciones. Es el mismo script para
que la clasificación (kernel, GPU, vigilados) no se duplique: hace **una** pasada por red, imprime en stdout
los pendientes del sistema, de AUR (`yay`/`paru -Qua`) y de GiGiShell (`fetch` del repo bare y commits de
`origin/<rama>` que faltan) y sale. No espera al gate de juego y funciona con el monitor apagado; si está
encendido, pone al día `updates.json` con la misma consulta.

- Cada origen lleva su `estado` (`ok`, `error`, `no_disponible`): sin red no puede parecer que todo está al día.
- `yay`/`paru -Qua` salen con 1 tanto si no hay nada como si falla la red; se distinguen por stderr.
- Aquí se marcan **todos** los vigilados; el monitor se queda en el primero porque para el icono basta uno.
- Los paquetes `-git` solo salen si cambió su versión en AUR, no por cada commit de su proyecto.

## Gate de juego/ahorro

El [gate](../juegos/README.md) retiene **solo la búsqueda por red** (`comprobar_pendientes` lo consulta antes
de una consulta de red); su durmiente `esperar_mantenimiento` aprovecha el mismo pipe para refrescar los
avisos tras una instalación externa aunque las búsquedas sigan pausadas. Sin esa separación, `powerSaveFreeze`
conservaba avisos indefinidamente. No se desactiva el monitor ni se tocan preferencias.

## Config

`~/.config/gigishell/preferences.json`: `updatesMonitor` (maestro), `updatesPeriodic`,
`updatesIntervalHours` (3 por defecto). Como `batteryMonitor`/`tempMonitor`, el bash los lee **una vez al
arrancar**, pero el maestro lo aplica en caliente su setter de AGS (`pkill` + borrar el JSON al apagar,
re-exec al encender): solo periodic/interval piden reiniciar el script.

Pruebas sin red ni instalaciones: `python3 tests/hypr/scripts/updates-monitor.test.py -v` (eventos durante
consultas, transacciones largas y seguidas, SIGTERM, respaldo sin vigilancia, refresco local, generación del
JSON, aplazamiento por juego con archivos ausentes y pids muertos; formatos y códigos de salida de Arch/Fedora,
incluido `checkupdates` sin actualizaciones, error remoto y respaldo local con `pacman`). `bash tests/hypr/scripts/updates-monitor.test.sh`
comprueba la detección de Debian/Ubuntu, el filtro de GPU y las preferencias de arranque.
