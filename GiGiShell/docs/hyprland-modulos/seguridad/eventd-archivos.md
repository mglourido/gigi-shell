# eventd: monitor de archivos críticos (inotify)

Código: `eventd/src/archivos.rs`. Vigila los **directorios padre** de las rutas críticas, no los ficheros: así
una sustitución atómica (escribir y renombrar, como hacen `visudo` o `passwd`) también se ve.

**Qué vigila**
- Críticos: `/etc/passwd`, `shadow`, `group`, `gshadow`, `hosts`, `sudoers`, `ld.so.preload`, `ld.so.conf`,
  `nsswitch.conf`, `environment`, `ssh/sshd_config`.
- Persistencia: `crontab`, `profile`, `bash.bashrc` y las carpetas `sudoers.d/`, `pam.d/`,
  `ssh/sshd_config.d/`, `polkit-1/rules.d/`, `cron.{d,hourly,daily,weekly,monthly}/`, `/var/spool/cron/`,
  `systemd/{system,user}/`, `udev/rules.d/`, `pacman.d/hooks/`, `profile.d/` y `ld.so.conf.d/`.
- Persistencia de la sesión (`PersistenciaXdg`): `autostart/` y `systemd/user/` en `XDG_CONFIG_HOME`
  (por defecto `~/.config`), y el `autostart/` de `/etc/xdg` y de cada ruta absoluta de `XDG_CONFIG_DIRS`.
  Las dos variables se leen del entorno del daemon al arrancar. Con `XDG_CONFIG_HOME` movido,
  `~/.config` deja de vigilarse.
- Además `~/.ssh/authorized_keys` y `/boot/`.
- **`.bashrc`/`.zshrc` del usuario quedan fuera a propósito**: los edita el propio usuario a menudo y
  saturarían la categoría.

## Por eventos, con una revisión de respaldo

Parado consume 0 de CPU. Lo único periódico es la **revisión de 10 min** (`REVISION`, unos pocos `stat`), que
cubre lo que inotify no puede ver:

1. **Subcarpetas.** `systemctl enable` crea el enlace en `multi-user.target.wants/`, no en
   `/etc/systemd/system`. Los dos `systemd/` y `/var/spool/cron` se vigilan en árbol (hasta 4 niveles). Crear
   la carpeta no avisa; su contenido sí.
2. **Carpetas que aparecen después** (`~/.ssh`, `$XDG_CONFIG_HOME/systemd/user`): al descubrir una nueva, lo que ya
   tenga dentro **se avisa** (se escribió sin watch); lo que había al arrancar, no.
3. **Carpetas sin permiso de lectura** (`/etc/sudoers.d`, `/etc/polkit-1/rules.d`, 750 root): no admiten
   watch, pero `stat` ve su fecha (altas, bajas, renombrados; **no** una edición dentro de un fichero sin
   root). Como se mira hasta 10 min tarde, para saber si fue una actualización se busca esa fecha en
   `/var/log/pacman.log`: el intervalo `started`..`completed` ±`PKG_GRACIA` alrededor de cada línea `[ALPM]`
   (los hooks se registran fuera de él). **No se alarga el intervalo hasta la línea siguiente**: el hook previo de
   la próxima actualización abriría una ventana ciega de horas. Una transacción sin cerrar dura `PKG_TOPE`. Sin
   ese registro (otros gestores), margen de ±`PKG_TOPE` sobre la base de datos.

- **Cola de inotify desbordada → `archivos.vigilancia-incompleta`**: con la cola llena el kernel tira eventos
  (`IN_Q_OVERFLOW`). Repasar carpetas descubre carpetas nuevas pero no qué fichero cambió, así que sale un
  aviso (sin autocierre, como mucho uno cada 10 min) de que puede haber cambios sin avisar en `/etc`, `/boot` o
  `~/.ssh`.
- Una carpeta creada repasa al instante; una renombrada suelta su watch (seguiría informando con la ruta vieja).
- **Temporales de editor** (`.foo.swp`, `4913`, `.foo.kate-swp`, `.#foo`) se descartan: ningún lector de estas
  rutas carga un oculto. En cron **no** se filtra (cron sí ejecutaría un `4913`).

## Notifica por ráfaga, no por fichero

Las rutas de `/etc` son críticas con `-t 0`: un `pacman -Syu` dejaba decenas de tarjetas apiladas que se
despachan cerrándolas en bloque, el mismo resultado que apagar la categoría. Se agrupa vía
[`lib/notif-agrupar.sh`](../notificaciones/README.md) en cuatro categorías independientes (`archivos.critico-modificado`,
`archivos.persistencia`, `archivos.clave-ssh`, `archivos.boot`): una avalancha en `/boot` no se traga un cambio
en `/etc/shadow`. `create` + `close_write` del mismo fichero son dos eventos del mismo cambio y la deduplicación
los colapsa. **`fcrit`, `fpersist` y `fssh` son inmediatas**: el primer aviso sale en el acto (también fuera de
una actualización) y un resumen posterior lo sustituye (`-r`), así que una ráfaga sigue siendo una tarjeta. Solo
ese resumen espera a la ventana.

## Una actualización de paquetes NO es persistencia

Agrupar bajó el volumen pero no el fondo: `pacman -Syu` deja `.pacnew` en `/etc/pam.d`, reinstala units, toca
`/etc/passwd` vía sysusers y renueva kernel+initramfs, y cada actualización disparaba «Posible persistencia» con
`-t 0` sobre cambios que el usuario acababa de autorizar. Dos filtros (detección y ventana:
[eventd-paquetes.md](eventd-paquetes.md)):

1. Los **artefactos del gestor** (`*.pacnew`, `*.pacsave`, `*.pacorig`, `dpkg-*`/`rpm*`) se descartan
   **siempre**: un `.pacnew` es justo la prueba de que pacman **no** tocó tu fichero activo.
2. Con **transacción en curso** cada ruta cae en uno de tres sitios (`destino()`):
   - **Se calla** lo que los paquetes reescriben siempre: `/boot`, `profile.d`, `ld.so.conf.d`, `cron.*`
     y los `autostart/` globales.
   - **`archivos.actualizacion`** (`low`, autocierre 15 s) lo que un paquete rara vez toca: cuentas, PAM,
     sudoers, units. No se calla: si algo tocó `/etc` mientras actualizabas, consta.
   - **Crítico como siempre** lo que ninguna actualización debe tocar: todo `$HOME`, las rutas de usuario
     de `XDG_CONFIG_HOME` (aunque estén fuera de `$HOME`) y `/etc/ld.so.preload`.
     Es además una defensa: «hay una actualización» lo decide también un proceso llamado `apt`, y cualquiera
     puede fingirlo sin ser root.

   **Lo que se ignora fuera de una actualización también se ignora dentro** (`/etc/ld.so.cache`, `/etc/.updated`,
   `~/.ssh/known_hosts`), y la clasificación va **antes** de mirar si hay transacción, para no pagar esa
   comprobación por un `/etc/resolv.conf`.
