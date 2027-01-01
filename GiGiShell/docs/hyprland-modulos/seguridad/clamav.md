# Firmas de ClamAV desde la UI (`system/clamav/` + `servicios/seguridad/clamav.ts`)

Sin firmas no hay antivirus. Los tres consumidores de ClamAV (el [escáner de Descargas](eventd-descargas.md),
`scan-file.sh` y `run-untrusted.sh`) detectan la base ausente, y mientras tanto el barrido **no sella nada** (rc
2), así que la función queda parada esperando un gesto. Ajustes > Seguridad > Antivirus tiene la tarjeta **Base de
firmas**: fecha de la última actualización, el interruptor «Actualizar las firmas al iniciar sesión» y un botón que
actualiza **ahora**.

## Helper root (mismo esquema que [TLP](../energia/tlp.md))

`/var/lib/clamav` es de `clamav`, el log de freshclam está en `/var/log/clamav` y gestionar el servicio es de
root, así que AGS no toca nada y delega en `/usr/local/bin/gigishell-clamav-update` (root-owned, desde
`system/clamav/gigishell-clamav-update.sh`, instalado en el paso `sistema` de `install.sh`). Lo autoriza sin contraseña
`/etc/sudoers.d/gigishell-clamav` **solo** para tres verbos: `update`, `auto-off` y `purge`. No hay verbo que
*encienda* el servicio periódico. Ni helper ni regla se symlinkean (root apuntando a un árbol escribible por el
usuario sería una escalada silenciosa).

- **El helper PARA el servicio antes de actualizar.** `clamav-freshclam` mantiene `freshclam.log` bloqueado y un
  `freshclam` suelto con el demonio vivo aborta con «locked by another process». `systemctl restart` actualiza pero
  es **asíncrono**: sin código de salida ni salida, el botón no distinguiría «actualizado» de «sigue sin firmas».
  Se para, se actualiza en primer plano y se deja como estaba (segundos sin demonio). Sigue haciendo falta aunque
  ya no sea el actualizador: puede quedar corriendo de una instalación anterior.
- **`purge`** borra los ficheros regulares de primer nivel de `/var/lib/clamav` (también `freshclam.dat`) con
  `find -maxdepth 1 -type f -delete`, sin seguir enlaces (corre como root sobre un directorio de `clamav`). **Borra y
  no repone**, por decisión del usuario: desde ahí ClamAV sale con rc 2 y los escáneres avisan con botón hasta
  «Actualizar» o el siguiente inicio de sesión con el automático. Los dos botones son de doble pulsación
  (`modulos/ajustes/componentes/BotonConfirmar.tsx`). El helper instalado es una copia: uno anterior a `purge` ni
  lo conoce ni lo autoriza la regla, así que `clamavPurgeDisponible` lee el helper (world-readable) una vez y, sin
  el verbo, el botón cede el sitio a la orden de reinstalar.
- **`auto-off`** tiene un consumidor: si `clamav-freshclam` quedó corriendo (etapa anterior, reinstalación del
  paquete), `refreshClamavState` lo detecta y lo **apaga una vez, en silencio**; si no, habría un actualizador
  periódico invisible. `install.sh` **no habilita el servicio**: baja las firmas una vez con el helper y deja el
  resto al booleano.

## «Actualizar al iniciar sesión» es un booleano: no queda ningún temporizador de ClamAV

El interruptor es `clamavAutoUpdate` en `~/.config/gigishell/security.json` (activado por defecto). Quien
actualiza es **`hypr/scripts/actualizar-firmas.sh --auto`**, lanzado desde **un solo sitio**:
`gigishell/autostart.lua` (`sleep 10 && …`, detrás del healthcheck porque freshclam baja ~200 MB), una vez por
arranque de Hyprland.

- **Por qué basta con el arranque**: una sesión empieza casi a diario y para reconocer lo que importa sirve una
  base de menos de 24 h. Se gana que **durante la sesión no hay nada corriendo**: ni reloj, ni servicio, ni
  reintento por barrido. Un reintento a mitad de sesión sería un temporizador con otro nombre.
- **Los escáneres no actualizan por su cuenta**: convertiría un barrido de fondo en un disparador de 200 MB y
  reintentarlo barrido tras barrido sería el periodo que se quitó. Los tres consumidores solo **avisan con botón**
  (`firmas_aviso_con_boton`); a mitad de sesión actualizar es un clic del usuario.
- **En el arranque no se notifica NADA** (ni al empezar, ni al acabar, ni al fallar). **Tres guardas antes de
  descargar, sin red ni sudo**: (1) el booleano; (2) **antirrebote de 1 h** desde el último intento (marca
  `${XDG_CACHE_HOME:-$HOME/.cache}/gigishell/firmas-auto`, `<epoch> <rc>`: impide que `hyprctl reload full-reset`, que vuelve a ejecutar
  el autostart, reintente en cada recarga si el arranque anterior falló); (3) la **edad de la base**:
  `daily.{cld,cvd}` con menos de 24 h no se toca. Cuando no toca, sale en ~4 ms (un `jq` y un `stat`).

## Qué lee AGS del sistema

El estado del interruptor es nuestro y siempre se conoce; la fila se pinta salvo que **falte el helper root**
(ahí el texto dice qué instalar). Lo que solo sabe el sistema: la **fecha** de la base (mtime de
`/var/lib/clamav/daily.*`, world-readable, sin helper ni sudo) y si el **servicio periódico** heredado corre
(`systemctl is-active`; solo se pinta con `true`, `null` = no se pudo consultar y no afirma nada).
**AGS tampoco sondea**: `refreshClamavState()` se llama al montar la tarjeta y tras una orden del helper; no hay
`setInterval` ni `Gio.FileMonitor` en `servicios/seguridad/clamav.ts`. Si aparece uno, será el primer
temporizador de ClamAV del sistema y hay que justificarlo ahí.

**Sin el helper la tarjeta SE SIGUE PINTANDO** (a diferencia de TLP): en TLP «falta TLP» significa *no aplica a esta
máquina*; aquí significa *te falta un paso de instalación*, y ocultarla escondería el arreglo justo donde se
busca. Con `clamavHelperInstalled` en falso el botón cede el sitio a la orden que hay que ejecutar una vez. Solo la
oculta `clamavPresent` (sin ClamAV no hay firmas de que hablar).

## El aviso «no puedo analizar» lleva botón

Es el único fallo de la familia con cura de un gesto. Las tres notificaciones (el rc 2 del barrido de
`gigishell-eventd`, `scan-file.sh` y `run-untrusted.sh`) llevan `-A "update=Actualizar firmas"` →
**`hypr/scripts/actualizar-firmas.sh`**, el lado de usuario del helper. Se pulsa con **clic derecho** en el popup
([acciones D-Bus](../../../ags/modulos/notificaciones/CLAUDE.md)) y `calcularDuracionPopup()` lo acota a 60 s.

- **Lo emite `firmas_aviso_con_boton` (`lib/firmas.sh`) con techo de espera.** `notify-send --wait` espera a que el
  **daemon** cierre la notificación y con `-t 0` no la cierra nunca: a los 60 s el popup desaparecía y el
  `notify-send` quedaba colgado hasta el fin de la sesión (un zombi por arranque). Se manda con `-t 60000` y un
  vigilante mata el `notify-send` a los `FIRMAS_ESPERA_CLIC_S` (120 s). El `timeout` **no puede envolver la
  llamada**: `notificar` es una función de shell, no un binario, y un `timeout bash -c` perdería la función y
  el aviso saldría sin identidad (sin `x-gigishell-event`, inconfigurable desde Ajustes).
- **Por qué un script y no el helper directo en el `-A`**: hace falta notificar el resultado (el helper solo
  imprime por stdout y de una acción de `notify-send` no lee nadie) y que no se lance dos veces a la vez (`flock
  -n`: dos descargas de ~200 MB peleando por el lock del log). El botón de Ajustes **no** pasa por él (AGS llama
  al helper directo: tiene su `clamavBusy` y sus notificaciones). Sin la regla sudoers, `sudo -n` falla al
  instante y el script lo traduce a «ejecuta `install.sh`»: colgarse pidiendo contraseña sería lo peor, porque
  sale de un clic en un popup y no hay terminal donde teclearla.
- **El `--wait -A` espera en un hilo propio en `gigishell-eventd`** (en primer plano detendría el barrido entero
  hasta que alguien mire el popup) y en `run-untrusted.sh` (esperar retrasaría el lanzamiento que el usuario pidió).
  En `scan-file.sh` va en primer plano: su trabajo ya terminó al notificar.

## Borrar la caché del escáner

Lo sellado en falso (si el barrido corrió con la base vacía) no se reevalúa solo. El botón **«Borrar caché del
escáner»** (tarjeta Escáner automático) ejecuta `hypr/scripts/borrar-cache-antivirus.sh`: borra `download-index`,
`download-hashes`, `download-reintentos.json`, la marca `firmas-auto` y la lista de lote huérfana, y relanza
`gigishell-eventd`. **El orden es lo que importa**: índice y hashes viven en RAM y se reescriben tras cada barrido,
así que primero se **mata** el daemon (SIGTERM al pid de `$XDG_RUNTIME_DIR/gigishell-eventd.pid`; se esperan
supervisor, trabajador y el `clamscan` en curso, que no lleva PDEATHSIG) y **después** se borra; al revés, un barrido que
terminase en medio reescribiría la caché vieja. Por pid y no `pkill -x`, para no llevarse un `--simular` abierto.
Solo se relanza si estaba corriendo (un supervisor parado tras 5 caídas no se resucita desde un botón de caché).
`clamav-*.sha256` **no** se toca: es la caché de `bin/verify-files.sh`.
