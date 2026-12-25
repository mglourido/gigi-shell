# USB (`usb-monitor.sh`, `usb-open.sh`, `usb-eject.sh`, `usb-repair.sh`) + `system/udev/`

Reparto fijo: **el monitor notifica** (tiene que funcionar con AGS caído) y **AGS pinta**. El menú USB de la
barra (`ags/modulos/barra/indicadores/sistema/Usb.tsx`) no habla con `usb-monitor.sh`: escucha las señales de
UDisks2 por D-Bus (`ags/servicios/usb/udisks.ts`), que ya lleva la cuenta de qué hay montado y dónde. Sus
acciones llaman a los mismos `usb-open.sh`, `usb-eject.sh` y `usb-repair.sh` que los botones de los avisos
(`usb-open.sh` acepta también una partición, `sdb2`: una fila «Abrir» por volumen).

Notificaciones y agrupación: [notificaciones](../notificaciones/README.md). El aviso de «extracción insegura» lo
emite el [security monitor](../seguridad/eventd.md).

## La raíz del problema: `vm.dirty_ratio`

Linux acepta hasta el 10 % de la RAM en páginas sucias (~1,5 GB aquí) antes de forzar el volcado, así que una
copia a un pendrive lento «termina» en segundos con cientos de MB sin bajar al dispositivo. Al retirarlo, el
kernel suelta `Buffer I/O error … lost async page write` y los datos **se pierden de verdad** (un volumen NTFS
quedó `Mark volume as dirty`). Solo aparece al mover archivos.

La cura es `system/udev/99-gigishell-usb-writeback.rules`: baja `bdi/max_bytes` a 16 MiB y pone `strict_limit=1`.
La instala `install.sh` con `install -Dm644` en `/etc/udev/rules.d/` (en una máquina ya montada, a mano con
`sudo`). **No es un symlink y no puede serlo**: udev lee `/etc` antes de montar `$HOME`, y apuntarlo a un
directorio escribible por el usuario sería una escalada silenciosa. Medido, no supuesto:

- El `bdi` cuelga del **disco entero** (`/sys/block/sdb/bdi`); las particiones no tienen `bdi` ni `removable`
  propios → la regla apunta al disco.
- Se filtra por **`ID_BUS=="usb"`** y no solo por `removable=="1"`: los discos duros USB externos reportan
  `removable=0` (lo extraíble es la carcasa) y se habrían quedado fuera los que más datos mueven. Una segunda
  regla cubre `removable=="1"` (lectores de tarjetas).

## Un enchufe, un aviso

`usb-monitor.sh` escucha dos subsistemas en un solo stream (`usb` + `block`). Un pendrive genera eventos de
ambos: sin cuidado, **dos popups** por enchufe.

**Conexión: se retiene el aviso genérico y se cancela si llega el de bloque.** Deducir la clase del evento
del `usb_device` no basta: llegan bloques con propiedades a medias («dispositivo desconocido») y hay
dispositivos que se enganchan a `usb-storage` por una interfaz de clase propietaria (`ff…`: lectores,
algunas carcasas) sin ningún `:08`. La señal es el hecho **observado** de que el dispositivo acabe
exponiendo un bloque: el genérico se retiene `DEFER_SECS` (3 s) y se cancela si llega un evento de bloque de
*ese* dispositivo. El enlace es **`DEVPATH`** (el del bloque cuelga del `usb_device`: el del padre es prefijo
del hijo): relación exacta, **no correlación por tiempo**, así que dos dispositivos enchufados a la vez no se
cancelan. El diferido cubre también tirar del pendrive antes de 3 s. `ID_USB_INTERFACES` y `bInterfaceClass`
son **atajos** (un pendrive normal se calla al instante); si dicen que no, no se concluye nada, se difiere
(coste aceptado: un teclado tarda 3 s en anunciarse). Las interfaces no siempre existen cuando llega el
`add`.

**Desconexión: se fusiona.** Un dispositivo compuesto o tras un hub expone varios `usb_device` anidados con un
`remove` cada uno, y no hay evento posterior que sirva de prueba, así que los removes emparentados por
`DEVPATH` colapsan en uno con el mejor nombre. **Regla asimétrica a propósito** (vale llegue el padre antes o
después): si el entrante **desciende** de un pendiente lo absorbe y se queda con **su** `DEVPATH` (el más
profundo, la función real); si es **antecesor** se descarta, y solo cede su etiqueta si el hijo venía sin
nombre. Guardar el más profundo evita colapsar **hermanos**: un hub con tres pendrives da tres avisos.

**Los hermanos ya no son tres popups**: vencen en el mismo instante, así que el volcado del temporizador es el
lote natural y sale un «3 dispositivos USB conectados» con los nombres (`lib/notif-agrupar.sh`).

**El reloj vive en el bucle principal**, no en un subshell por pendiente: el `read` del bucle lleva un
timeout hasta el próximo vencimiento (`pending_at`, epoch en memoria; sin pendientes bloquea sin timeout) y
quien dispara es el único proceso que lo ve todo (sin carreras entre reclamar y cancelar, sin subshells).
`pending_orden` conserva el orden de llegada (un array asociativo de bash recorre en orden de hash).

Los pendientes son un fichero por aviso en `$XDG_RUNTIME_DIR/gigishell-usb-pending/` (`c.*` conexión, `r.*`
desconexión: mismo directorio, distinto glob). Quien dispara **reclama el suyo con un `mv`** (atómico, falla si
ya no está) a `.fired.*`, fuera de ambos globs, para que no reaparezca y falsee una cancelación. El directorio
se **borra al arrancar** (un proceso muerto a mitad deja huérfanos que nadie reclamaría).
`GIGISHELL_USB_PENDING_DIR` lo redirige para probar sin pisar al monitor en marcha.

### El nombre al desconectar sale de una caché

Cuando llega el `remove` el dispositivo ya no está en sysfs: la única forma de nombrarlo es haberlo guardado al
enchufar, indexado por `DEVPATH` (el puerto): `$XDG_RUNTIME_DIR/gigishell-usb-cache/`
(`GIGISHELL_USB_CACHE_DIR` para probar y para pre-sembrar el estado). Decisiones no obvias:

- **No se borra al arrancar ni entra en el `trap … EXIT`** (por simetría con los pendientes sería el error
  más fácil): recargar el monitor dejaría sin nombre la desconexión de todo lo ya enchufado. Una entrada
  huérfana es solo un nombre que quizá no haga falta. Vive en `XDG_RUNTIME_DIR` y no en `~/.cache` porque los
  `DEVPATH` se reutilizan entre arranques. `prune_cache()` quita huérfanas al arrancar: el path ya no existe o
  su `idVendor:idProduct` ya no coincide (otro pendrive en el mismo puerto con el monitor parado).
- **La búsqueda casa por prefijo en las dos direcciones, y un descendiente solo vale si es ÚNICO**: con ≥2 son
  hermanos (hub con tres pendrives) y quedarse con cualquiera nombraría a un dispositivo con el de otro sin
  error visible.
- **Se resuelve al ingerir el `remove`**, no al vencer el temporizador (si el `remove` del hub llega antes
  que el del pendrive, este heredaba la etiqueta del hub).
- **Se borra la entrada exacta, nunca el subárbol** (el `remove` del hub se llevaría los nombres de sus tres
  pendrives); el kernel emite un `remove` por cada `usb_device`.
- **Manda el evento cuando trae nombre; la caché es respaldo.** El evento de **bloque** enriquece la entrada del
  `usb_device` del que cuelga pero no pisa un nombre usb bueno (su `ID_MODEL` sale de un INQUIRY SCSI
  truncado a 16 caracteres). A quién enriquecer se sabe por el antecesor cacheado más profundo, no parseando el
  path: `${d%/*:*.*/*}` está mal (en expansión de parámetros `*` cruza `/` y el corte llega al puente PCI).

## Acciones del aviso

- **Abrir** (primera acción: AGS trata la primera visible como principal; también la dispara el clic derecho) →
  `usb-open.sh <disco>`: elige la partición (la montada; si no, la mayor con fs reconocido, descartando
  swap/LUKS/LVM/RAID, incluido el disco pelado sin tabla de particiones), monta con `udisksctl` y abre Dolphin
  (`xdg-open` de plan B) con `setsid`. La ruta se relee de `/proc/mounts` (desescapando el octal: `\040` en
  etiquetas con espacios) y no del «Mounted … at …», cuyo texto cambió entre versiones de udisks. Sin
  `sudo`/`pkexec`.
- **Expulsar** → `usb-eject.sh <disco>`: desmonta todo lo montado de `lsblk -lnpo NAME` (incluidos el propio disco, si no
  tiene particiones, y los volúmenes LUKS de `/dev/mapper/`) y hace `power-off`. El unmount de
  udisks hace flush y espera. Si `power-off` falla (hubs que no lo soportan) no es error: ya está volcado.
- **Volumen sucio** → en cada partición USB nueva `Filesystem.Check` (solo lectura); si no está limpia, se
  **repara sola** (`usb-repair.sh` → `Filesystem.Repair`), sin botón ni pregunta, porque es conservadora: en
  NTFS udisks ejecuta `ntfsfix`, **no un chkdsk** (repara lo fundamental, resetea el journal y programa la
  comprobación real para el primer arranque de Windows). El instante del enchufe es la única ventana con el
  volumen sucio y sin montar, que es lo que `Repair` exige. Se recomprueba `/proc/mounts` justo antes: si el
  gestor de archivos lo montó en ese hueco, no se desmonta por la cara y se cae al aviso con botón.
  - **Por qué udisks y no `fsck`/`ntfsfix` directos**: el dispositivo es `root:disk 660`, y escalar con pkexec
    desde un script de `~/.config` (escribible por el usuario) sería la escalada silenciosa contra la que avisa
    `system/CLAUDE.md`. Con udisks trabaja `udisksd` y autoriza polkit, **sin prompt**: `modify-device` es
    `allow_active=yes` para dispositivos no del sistema (un disco interno sí pediría contraseña). `Check`/`Repair`
    exigen el volumen desmontado; cualquier error (fs no soportado, falta la herramienta) es silencio: es una
    comodidad, no una fuente de ruido.
  - Reparar **NTFS** necesita `ntfsfix`, del paquete **`ntfsprogs`** (no `ntfs-3g`, que solo trae el driver
    FUSE; `pacman -F` puede decir lo contrario por su base desfasada).
- **«Reparar» en el menú solo sale si el volumen está sucio**, dato que udisks no publica (exige el fsck de
  `Check`). Lo apunta quien lo averigua en `$XDG_RUNTIME_DIR/gigishell-usb-sucios/<UUID>`
  (`hypr/scripts/lib/usb-sucios.sh`): `check_volume` marca (y quita la marca si sale limpio), `usb-repair.sh`
  desmarca si queda limpio y marca si queda incompleta. Va por **UUID del sistema de ficheros**, no por `sdb1` (el nombre pasa al siguiente
  pendrive). Un volumen >64 GiB nunca se comprueba solo y nunca tendrá marca.

## `Check` es un fsck completo y secuestra el USB mientras corre

El síntoma no apunta a ningún sitio: **al enchufar un pendrive, Dolphin no lo abre y se queda «pensando»; al
quitarlo y volverlo a meter, abre bien.** `Filesystem.Check` no consulta el bit de «sucio»: udisks lanza
`fsck.exfat -n`/`e2fsck -fn`/`fsck.fat -n`, que recorre toda la metainformación y deja el volumen ocupado
(un pendrive exFAT de 239 GB pasó de 1 min 40 s). Mientras corre, el USB no se monta ni por «Abrir» ni desde
Dolphin.

La intermitencia era una carrera: la guarda «si ya está montado me callo» miraba `/proc/mounts` una sola vez
tras `sleep 2`. La **primera vez** en la sesión la partición aparece a t≈2 s (carga de `usb-storage` en frío) y
se monta a t≈4 s → el vistazo la ve sin montar y arranca el fsck; la segunda (módulo caliente) se monta a t≈1 s.
Tres arreglos, hacen falta los tres:

- **Tope de tamaño** (`CHECK_MAX_BYTES`, 64 GiB; `GIGISHELL_USB_CHECK_MAX_BYTES`): el coste del fsck crece con
  el volumen y el beneficio no (un volumen sucio se monta bien). Por encima se comprueba a mano:
  `usb-repair.sh /dev/sdXN`.
- **Ventana de asentamiento** (`CHECK_SETTLE_SECS`, 25 s): se **sondea** `/proc/mounts` en vez de mirar una vez,
  y montar gana siempre. 25 s cubre la vida del popup con «Abrir» (20 s).
- **`busctl --timeout=` explícito**, aquí y en `usb-repair.sh`. El de DBus son 25 s y un fsck los pasa; al
  vencer, el error caía en `|| exit 0` y el volumen se daba por **limpio** mientras `udisksd` seguía con el
  dispositivo bloqueado. En `usb-repair.sh` la reparación se daba por fallida y se avisaba aunque udisks la
  terminara bien (usa `--timeout=1800`).

Consecuencias que se arrastraban:

- **`usb-repair.sh` desmontaba y no volvía a montar en ningún camino de error**: ahora `remontar()` se llama en
  todas las salidas, y solo remonta **si el desmontaje fue nuestro** (en el camino automático el volumen nunca
  estuvo montado; montarlo cambiaría el escritorio sin pedirlo).
- **El aviso de «extracción insegura» mentía**: el monitor de seguridad clasificaba cualquier `i/o error` en un
  extraíble como «se quitó con escrituras pendientes». Al tirar del pendrive mientras nuestro fsck lo leía, el
  kernel suelta decenas de `op 0x0:(READ)` y se afirmaba que podía haber archivos incompletos sin haber
  escrito nada. Ver [eventd](../seguridad/eventd.md).
