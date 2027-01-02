# Protección de archivos (`guardian/` + `system/guardian/`)

El usuario marca desde Ajustes > Seguridad > Protección de archivos ficheros concretos (un `.env`, un PDF del
banco, un token) y a partir de ahí **ningún proceso, tampoco root,** puede leerlos, cambiarlos, borrarlos,
moverlos ni tocar sus atributos sin permiso. Abrir uno deja al proceso esperando en su `open()` y AGS pregunta
(Denegar / Permitir a este proceso / Siempre; 30 s y se deniega solo). Borrar, mover o `chmod` se deniegan al
instante y AGS avisa en rojo con un «Permitir siempre» para el reintento. Los metadatos (`ls`, `stat`, Dolphin
listando) no se tocan.

Piezas: el daemon Rust `guardian/` (root, `/usr/local/bin/gigishell-guardian`, compilado por
`guardian/instalar.sh`, que llama `install.sh`), la unidad `system/guardian/gigishell-guardian.service` (copiada a
`/etc/systemd/system/` con el UID del usuario sustituido, **nunca symlinkeada**) y en AGS
`servicios/seguridad/guardian.ts` (cliente del socket), `modulos/guardian/VentanaGuardian.tsx` (la pregunta) y
`modulos/ajustes/proteccion/`.

## Mapa del código

- [`main.rs`](../../../guardian/src/main.rs) es la entrada del daemon; `--tras-parada` limpia un anclaje huérfano y
  `--depurar` expone el camino de diagnóstico.
- En ejecución normal, [`daemon.rs`](../../../guardian/src/daemon.rs) multiplexa eventos y aplica los efectos de
  [`motor.rs`](../../../guardian/src/motor.rs), que decide sin hacer E/S. [`bpf.rs`](../../../guardian/src/bpf.rs)
  administra mapas y enlaces; [`fanotify.rs`](../../../guardian/src/fanotify.rs) responde a las aperturas pendientes.
- [`proceso.rs`](../../../guardian/src/proceso.rs) resuelve identidades. [`politica.rs`](../../../guardian/src/politica.rs),
  [`categorias.rs`](../../../guardian/src/categorias.rs), [`arranque.rs`](../../../guardian/src/arranque.rs) e
  [`historial.rs`](../../../guardian/src/historial.rs) manejan datos y reconciliación. [`ipc.rs`](../../../guardian/src/ipc.rs)
  y [`protocolo.rs`](../../../guardian/src/protocolo.rs) definen el límite con AGS. [`depurar.rs`](../../../guardian/src/depurar.rs)
  es la sonda de un fichero que ejercita [`pruebas/riesgos.sh`](../../../guardian/pruebas/riesgos.sh) por BPF/fanotify.

**Se instala APAGADO y apagado cuesta cero.** `instalar.sh` nunca hace `systemctl enable`; lo enciende el
interruptor de Ajustes con `pkexec systemctl enable --now` (y lo apaga con `disable --now`), **con contraseña a
propósito**: apagarlo sin ella sería la forma más fácil de saltárselo. Parado no hay ni un gancho en el kernel.

## Por qué BPF LSM + fanotify, y no uno solo

Un hook LSM corre dentro de la syscall y **no puede dormir**: deniega un `unlink`, un `rename` o un `chmod` (que
solo él ve), pero no puede esperar al usuario. fanotify con `FAN_OPEN_PERM` sí deja un `open()` en espera, pero no ve
borrar/mover/atributos ni distingue lectura de escritura. El BPF decide solo lo que puede y, en `file_open`, apunta
en el mapa `pendientes[tid]` qué se pidió y si ya estaba permitido; el daemon lo recoge al llegarle el evento de
fanotify. Se comprobó en este kernel que el LSM corre antes que fanotify (al revés el daemon leería una pendiente
vacía).

## Caída frente a parada

- `systemctl stop` (SIGTERM): el daemon deniega lo que esperaba respuesta, borra el socket y **desengancha** el BPF
  (`parar_limpio`): los ficheros quedan accesibles.
- Una **caída** deja los programas BPF enganchados (enlaces anclados en `/sys/fs/bpf/gigishell-guardian`).
  `ExecStopPost=… --tras-parada` pone `activo = 0` en el mapa `control` y **todo lo protegido se deniega** hasta que
  `Restart=on-failure` lo levante y retome los mapas anclados. Un error del daemon sale por este camino a propósito:
  nunca falla abierto.
- Anclaje huérfano sin servicio: `sudo gigishell-guardian --tras-parada` y `sudo rm -r /sys/fs/bpf/gigishell-guardian`.

## La política vive en `/var/lib/gigishell-guardian/` (root, 600), no en `~/.config/gigishell/`

Es la única excepción a la convención del repo y es deliberada: en `~/.config` cualquier proceso del usuario podría
añadirse a sí mismo como permitido. AGS no toca esos ficheros: todo pasa por el socket `/run/gigishell-guardian.sock`
(del usuario, 600, **un solo cliente**, y solo si es `/usr/bin/gjs-console` con un argumento `…/ags.js`).
`politica.json` corrupta ⇒ el daemon **no arranca** (arrancar vacío desprotegería todo sin avisar; sin arrancar, el
BPF anclado sigue denegando). El historial va aparte (`historial.jsonl`, 500 entradas por fichero).

## Trampas medidas (todas fueron fallos silenciosos)

1. **btrfs: `(dev, ino)` no identifica un fichero con el dev del superbloque.** Los subvolúmenes comparten
   superbloque y los inodos solo son únicos dentro de cada uno: proteger un fichero protegía a otro con el mismo ino
   en otro subvolumen, y un permiso a un ejecutable valía para binarios ajenos. La clave usa el dev que informa
   `stat()`: el BPF lo calcula en `clave_de_inodo()` (en btrfs lee `root->anon_dev` por CO-RE, con
   structs `btrfs_inode___guardian`/`btrfs_root___guardian` propias para compilar aunque btrfs sea módulo) y el userspace lo saca de `statx`
   (`fanotify::clave_de_fd`). Usar el dev del superbloque en los dos lados «casaba» entre sí, por eso ninguna
   prueba lo detectó; `pruebas/riesgos.sh` crea dos subvolúmenes con el mismo ino inicial y comprueba (con `chmod`,
   no con `cat`, que pasaba igual con el fallo) que proteger uno no afecta al otro.
2. **El dev anónimo de un subvolumen no es estable entre arranques**, así que no sirve para saber si un fichero
   ausente se borró o solo tiene el disco desmontado. Eso lo decide el `f_fsid` de `statvfs` (en btrfs sale del
   UUID y del id del subvolumen), guardado en la política: la carpeta existente más cercana con el mismo fsid ⇒ el
   disco está ⇒ se retira. fsid desconocido nunca retira (queda «no disponible»).
   **La firma de los hooks LSM cambia con el kernel**: entre 6.18 y 7.4 se añadió `mnt_idmap` a `inode_link` y, como `ret` va detrás
   del último argumento, el verificador rechazaba el objeto entero y el daemon no arrancaba. Hay un programa por
   firma y `bpf.rs` carga el que casa con el BTF; `tests/contratos/kernel.test.py` avisa si cambia otro hook.
3. **Tras una caída, los mapas anclados siguen diciendo `marcado = 1`** pero las marcas de fanotify murieron con el
   proceso: el BPF dejaba pasar aperturas esperando una respuesta que nunca llegaba. `Bpf::cargar` desmarca todo y
   vacía `pendientes` antes de nada; cada fichero vuelve a preguntarse cuando el daemon lo re-marca.
4. **La pendiente va por HILO, no por fichero**: una que un hilo dejó de otro fichero sin consumir respondería por
   este. Solo vale si su id de fichero es el del fd del evento.
5. **bpffs rechaza `.` en los nombres de anclaje** (`EPERM` sin más): los enlaces se anclan como
   `<prog>_<pid>_<sufijo>`.
6. **`inode_rename` de este kernel no trae `flags`** en su BTF (4 argumentos): un `ret` en la posición 6 leería fuera
   del contexto y el verificador rechazaría el programa entero. Sin `flags` no se distingue `RENAME_EXCHANGE`; se
   trata como guardado atómico (sobreprotege, no desprotege).
7. **El guardado atómico** (temporal + `rename` encima: nvim, VSCode, `sed -i`): el BPF hace que el inodo nuevo
   HEREDE la protección en el mismo `rename`, con `marcado = 0` (se deniega) hasta que el daemon lo marca en
   fanotify; si no se asienta en 2 s, queda denegado.
8. **Regla anti-interbloqueo: el daemon solo abre ficheros protegidos con `O_PATH`.** Un `open()` real le haría
   pedirse permiso a sí mismo por fanotify y esperar su propia respuesta. El daemon está además exento en el BPF
   (y los hilos del kernel); root no.
9. **La ventana de pregunta y Ajustes son capas OVERLAY**, y el diálogo de polkit y el `Gtk.FileDialog` de
   «Proteger archivo…» son ventanas normales: saldrían DEBAJO, invisibles. Los dos van dentro de
   `withPrivilegedPrompt` (`ags/estado/shell.tsx`), que baja Ajustes a la capa BOTTOM mientras duran.

## Decisiones

- **Intérpretes nunca reciben «siempre»** (`python*`, `node`, `electron`, `bash`, `sh`, `busybox`, `awk`, `perl`,
  `lua*`, `gjs`, `java`, `wine`…; la lista entera en `guardian/src/proceso.rs`, con espejo en
  `ags/servicios/seguridad/guardian.ts`): el permiso iría al binario del intérprete y valdría para cualquier script.
  La ventana enseña el script y ofrece solo «Permitir a este proceso», que caduca al morir el proceso (pidfd). Lo
  impone el daemon; AGS solo evita pintar el botón.
- **Límite: el permiso es del ejecutable, no de lo que se le mande hacer.** La lista va por nombre y no es
  exhaustiva. «Siempre» a una herramienta genérica (`cat`, `cp`, `tar`, un editor) deja que cualquier programa la
  use para leer el fichero, y a cualquier binario enlazado dinámicamente se le puede meter código con `LD_PRELOAD`
  (la regla BPF compara el inodo del ejecutable, no sus bibliotecas ni su entorno). Protege de programas que leen
  por su cuenta, no de malware hecho para esquivarlo.
- **`kioworker` no está en la categoría Miniaturas**: los programas se identifican por ejecutable y el `kioworker`
  de miniaturas es el MISMO binario que hace copiar, red, papelera… Permitirle leer para miniaturas se lo
  permitiría a Dolphin copiando el archivo a cualquier parte. Las rutas de `guardian/categorias.json` son
  candidatas: las que no existen en la máquina se ignoran.
- **Limitación abierta**: el daemon guarda un `O_PATH` de cada fichero activo para seguirlo si se mueve, y eso
  **impide desmontar** (EBUSY) un disco externo con ficheros protegidos mientras el servicio está encendido.

## Verificación

`sudo bash guardian/pruebas/riesgos.sh` (BPF + fanotify con `--depurar`: orden LSM/fanotify, caída/reenganche/parada,
guardado atómico, btrfs con mismo ino en dos subvolúmenes), `sudo bash guardian/pruebas/relevo.sh` (relevo del
daemon con mapas compatibles e incompatibles) y `sudo bash guardian/pruebas/servicio.sh` (daemon a mano y
servicio instalado: socket 600, rechazo de un cliente que no es AGS, reinicio tras `kill -9`, `stop` que
desengancha). Coste medido del LSM sobre ficheros que no son el protegido: unos 45 µs por apertura en el peor caso,
y solo con el servicio encendido.
