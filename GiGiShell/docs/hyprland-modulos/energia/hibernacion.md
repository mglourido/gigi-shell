# Hibernación (`system/hibernacion/` + `ags/servicios/energia/hibernacion.ts`)

Ajustes > Pantalla > Suspensión enseña **un solo número** («Hibernar tras N min»), pero por debajo hay
**dos mecanismos**.

> **Durante una suspensión (S3) el userspace está congelado.** hypridle, AGS y los scripts no cuentan.
> Un `listener` de hibernación posterior a la suspensión **no se dispara jamás**: el equipo se duerme y
> ahí se queda, sin error. Solo sigue contando el reloj de la placa.

`planificar()` (`ags/servicios/energia/planHibernacion.ts`, puro y con tests) elige la ruta según el
total pedido y la suspensión vigente:

| caso | modo | quién cuenta |
|---|---|---|
| hay suspensión y el total es **mayor** | `retardo` | systemd: `suspend-then-hibernate` arma una alarma RTC a `HibernateDelaySec`; el equipo despierta solo y se hiberna. El listener de hypridle queda apagado. |
| no hay suspensión, o el total es **menor o igual** | `listener` | el listener `hibernate` de `hypridle.conf`, hibernando directo sin pasar por S3. |

- **El retardo es la resta, no el total**: `HibernateDelaySec` cuenta desde que se suspendió. Con
  suspensión a los 20 y hibernación a los 50, el retardo son 30; poner el total hibernaría 20 min
  tarde y nadie lo notaría (hay test).
- El modo `retardo` cubre también las suspensiones que no vienen de la inactividad (tapa, botón, menú
  de energía), porque hiberna systemd. `idle-action.sh` usa `suspend-then-hibernate` solo en la ruta
  de inactividad, y solo con `hibernacion.json` en modo `retardo`; si no está disponible, repliega a
  `systemctl suspend`.

## Quién guarda qué (solo uno es la autoridad)

- `~/.config/gigishell/hibernacion.json` — **autoridad**: `enabled`, `totalSeconds`, `modo`. Lo escribe
  AGS y lo lee `idle-action.sh`.
- Listener `hibernate` de `inactividad.json` (→ `$IDLE_HIBERNATE`) — **espejo** del total, encendido
  solo en modo `listener`. Su `enabled` no significa «¿hiberna el equipo?».
- `/etc/systemd/sleep.conf.d/99-gigishell-hibernacion.conf` — `HibernateDelaySec`, escrito por
  `/usr/local/bin/gigishell-hibernacion` (root, sudoers acotado). Se reescribe **siempre**, incluso a 0
  (que borra el drop-in): uno viejo haría que cualquier `suspend-then-hibernate` ajeno siguiera
  hibernando con el tiempo antiguo.

**El reparto se recalcula en cada escritura de tiempos**, no solo al guardar: el modo ahorro cambia la
suspensión sin que el usuario toque nada. Por eso `conHibernacion()` está acoplado dentro de
`inactividadAhorro.ts`: entrar y salir del ahorro replanifica con una sola escritura y un solo reinicio
de hypridle.

## Habilitarla en una máquina

Una máquina normal no puede hibernar y lo descubre tarde: solo hay `/dev/zram0` (vive en RAM) y el
kernel no lleva `resume=`. `sudo bash ~/GiGiShell/system/hibernacion/gigishell-hibernacion-setup.sh`
(también desde el instalador completo, que pregunta antes: crea un fichero de varios GiB y reescribe la
línea del kernel):

- swapfile persistente; en btrfs, **subvolumen propio** (dentro de `@` lo capturaría un snapshot de
  snapper y btrfs se niega a activar un swapfile con más de una referencia: `swapon` fallaría el día
  del primer snapshot);
- entrada en `/etc/fstab` con `pri=-2` (por debajo de zram: está para hibernar, no para paginar);
- `resume=`/`resume_offset=` en GRUB e initramfs regenerado. El script desanida
  `GRUB_CMDLINE_LINUX_DEFAULT` si estuviera anidado dentro de sí mismo: meter `resume=` en ese valor lo
  dejaría dentro de las comillas y el equipo arrancaría en frío perdiendo la sesión, sin mensaje.

Otras notas:

- **No hace falta el hook `resume` de mkinitcpio**: `HOOKS` lleva `systemd` y resume
  `systemd-hibernate-resume-generator` leyendo `resume=`.
- **NVIDIA**: sin `NVreg_PreserveVideoMemoryAllocations=1` y los servicios `nvidia-{suspend,hibernate,
  resume}` hibernar «funciona» y lo que falla es el despertar (pantalla negra o cuelgue).
  `NVreg_TemporaryFilePath=/var/tmp` no es cosmético: el defecto es `/tmp`, un tmpfs, y guardar la
  VRAM en RAM mientras se escribe la RAM al swap es lo contrario de lo que hace falta.
- **`resume=` solo entra al reiniciar.** Hasta entonces `gigishell-hibernacion estado` dice
  `disponible=no` y la fila de Ajustes sale apagada con su motivo. No es un fallo del paso.
- **Nada se asume: se pregunta.** `estado` consulta `CanHibernate` a logind (que mira swap y
  `resume=`); `preflight.sh` avisa del caso contrario (ajuste encendido en un equipo que dejó de poder
  hibernar), que fallaría de madrugada sin testigos.

## Preparar / quitar desde la UI

Si `CanHibernate` dice que no, la fila de Ajustes muestra **«Preparar hibernación…»**; si dice que sí,
**«Quitar hibernación…»**. Ninguno usa sudoers NOPASSWD, a propósito: crear o borrar un fichero de varios
GiB y reescribir la línea del kernel no debe poder hacerlo un clic silencioso. `abrirEnTerminal()`
(`ags/utilidades/abrirTerminal.ts`, compartido con el botón de Actualizaciones) abre una terminal y
`sudo` pide la contraseña dentro. Al cerrarla se vuelve a llamar a `comprobarHibernacion()`.

`gigishell-hibernacion-quitar.sh` es el simétrico del setup: `swapoff` primero (lo único que se nota sin
reiniciar: `CanHibernate` mira el swap activo, no fstab); borra el subvolumen `/swap` si solo contiene
el swapfile (si hay algo más, avisa y borra solo el fichero); quita `resume=` de GRUB; elimina el
drop-in `HibernateDelaySec`; desactiva solo `nvidia-hibernate` y `nvidia-suspend-then-hibernate` (no
`nvidia-suspend`/`nvidia-resume`, que conservan la VRAM en cualquier S3); regenera el initramfs. El
helper `/usr/local/bin/gigishell-hibernacion` y su sudoers se quedan instalados a propósito.
