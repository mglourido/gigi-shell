# eventd: reglas del journal (kernel y sistema)

Las reglas viven en `eventd/src/reglas.rs` y las fija `cargo test`. Aquí, las decisiones que no se ven en el
código. Cada tipo de evento es su propia categoría agrupada ([notificaciones](../notificaciones/README.md)).

## Kernel (solo el journal del kernel, sin logs de apps)

Cubre OOM, panic, hung tasks, errores de E/S, errores de hardware (MCE/ECC/EDAC), módulos sin firmar/fuera de
árbol, errores de GPU, throttling de CPU y segfaults.

- **Cooldown y agrupación son capas distintas**: el cooldown decide **qué se encola** (un disco agonizando no
  aporta nada nuevo cada 200 ms) y la agrupación **cómo se presenta**; sin cooldown, agrupar solo cambiaría «40
  popups» por «un popup cada 20 s para siempre». **El kernel panic no se agrupa** (la calma puede ser más de lo
  que le queda a la sesión).
- **Cada suceso cuenta una vez, aunque el kernel lo cuente en varias líneas.** OOM: solo la línea `Killed
  process N (x)` (ni `X invoked oom-killer`, que es quien pidió la memoria y no quien muere, ni `Kill process`
  de kernels viejos ni `oom_reaper`). Cuelgue: solo `blocked for more than` (la palabra `hung_task` solo sale en
  la pista `echo 0 > …/hung_task_timeout_secs`), con la tarea como texto y **30 min de enfriamiento por tarea**
  (`ENFRIAR_TAREA`: mientras siga bloqueada el kernel reinforma cada 120 s hasta agotar `hung_task_warnings`).
  Módulo: por su nombre (`marcar_unica`), porque uno de fuera del árbol y sin firma escribe `loading
  out-of-tree module` y `module verification failed`; las dos líneas salen solo con el **primer** módulo de
  cada tipo del arranque.
- **`systemd-oomd` también cuenta como OOM** (`oomKiller`): mata por presión de memoria antes que el kernel y
  sin línea de kernel; su identificador está entre los seguidos y `Killed <cgroup> due to …` avisa con el
  nombre de la unidad.
- **`hwErrors` no casa `mce:` a secas ni cualquier línea de EDAC** (`es_error_hardware`): `mce:` es el prefijo de
  todo el subsistema (los avisos térmicos de Intel iban a error de hardware crítico) y EDAC escribe líneas de
  carga (`EDAC MC: Ver: 3.0.0`). Los errores reales llevan `[Hardware Error]`/`Machine Check`, o `CE`/`UE` en
  EDAC.
- **`gpuError` es una lista blanca** (`fallo_gpu`), no subcadenas sueltas: la regla vieja avisaba en crítico del
  `NVRM: loading …` de cada carga del módulo, contaba las líneas `GPU at PCI…`/`Board Serial` que acompañan a
  cada Xid y se tragaba cosas reales. Avisa de: Xid de NVIDIA (el 45 se ignora: limpieza tras otro error), «fallen
  off the bus», `RmInitAdapter failed`, `nvidia-modeset: ERROR` (menos «display engine channel state», que sale al
  reanudar una GPU sin pantalla), cuelgues con reinicio en amdgpu (timeout de ring, «GPU reset»), radeon, i915 y
  xe, y en AMD `Fatal error during GPU init`, `resume/suspend of IP block … failed` y firmware sin responder
  (`MES failed to respond`, SMU; `Failed to send message … 0xfffffffe` es un mensaje desconocido y no cuenta).
  AMD no tiene códigos Xid: cada frase se reconoce una a una. Los **fallos que provoca una app** (Xid 13, 31, 43,
  page fault de amdgpu, `GPU fault detected` de tarjetas viejas) van a otra categoría, `normal` y con el nombre del
  proceso. **Enfriamiento de 300 s por suceso** (`ENFRIAR_GPU`), con clave compartida entre redacciones del mismo
  hecho (Xid 79 y «fallen off the bus»; «GPU reset begin» y «succeeded»). Ninguna regla lee la GPU, solo el
  journal: no despierta una dGPU dormida.
- **`diskError` también cubre la corrupción de Btrfs** (`disco.corrupcion-btrfs`, crítico sin autocierre,
  `es_corrupcion_btrfs()`): Btrfs no escribe «i/o error» sino `csum failed`, `checksum error`, `corrupt
  leaf/node`, `parent transid verify failed` o `forced readonly`. **No** se casa el contador `bdev … errs: …
  corrupt N` (saldría detrás de cada error y también al montar). Es corrupción del disco, no seguridad: de una
  escritura maliciosa se ocupa el monitor de archivos.
- **`diskError` clasifica el dispositivo antes de alarmar.** Arrancar un pendrive sin expulsarlo suelta un
  `Buffer I/O error on dev sdb1 … lost async page write` por página, y disparaba una crítica «Error de disco» por
  línea. Se saca el dispositivo (`_io_dev`), se resuelve a su disco padre (`_disk_base`: las particiones no tienen
  `bdi`/`removable`) y solo es «Error de disco» si `_disk_is_internal` (el nodo **sigue existiendo** y
  `removable=0`; no basta con existir: sobrevive unos ms al desconectar). Extraíble o ya desaparecido → aviso
  normal «Extracción insegura». Una línea sin dispositivo **sí** alarma (fail-safe). Cooldown de 30 s.
  - **Se mira si la E/S era lectura o escritura** (`_io_es_escritura`): «se quitó con escrituras pendientes,
    puede haber archivos incompletos» es una afirmación sobre datos del usuario y era falsa la mitad de las
    veces (tirar del pendrive mientras [nuestro `fsck`](../usb/README.md) lo leía llenaba el log de
    `op 0x0:(READ)`). La lectura tiene su id (`usb.extraccion-en-lectura`, silenciable aparte) y un texto que no
    habla de archivos incompletos. **El cooldown es por dispositivo Y tipo**: en una extracción a mitad de copia
    llegan lecturas (más readahead) y escrituras entremezcladas, y con una sola clave la primera línea, casi
    siempre lectura, ocultaría las escrituras. Una línea que no dice el tipo cuenta como lectura (la ambigüedad
    se resuelve a favor de no alarmar).

## Sistema (journal filtrado por identificador)

Identificadores: sudo, sshd/sshd-session, su, pkexec, polkitd, systemd, systemd-coredump. Cubre fallos de
arranque de servicios, fallos de autenticación sudo/su/polkit, SSH aceptado/fallido, coredumps y un detector de
tormenta de crashes (≥3 coredumps en <60 s).

- **Agrupado por tipo**: un SSH expuesto recibe cientos de `Failed password` por minuto y una unidad rota
  reintenta cada pocos segundos. El aviso de sudo **no lleva dato variable a propósito** (no se filtra la línea
  del journal al popup): encola texto vacío y lo que informa es el recuento. **La tormenta de crashes no se
  agrupa** (ya es un resumen, con límite de uno por minuto).
- **Crashes: una tarjeta por crash, contados por PID.** systemd ≥ 257 escribe dos líneas por volcado
  (`terminated abnormally with signal 6/ABRT, processing...` y `dumped core.`) y la regla casa con las dos; en un
  volcado grande la segunda llegaba fuera del cooldown por nombre y repetía la tarjeta, y la tormenta contaba
  líneas. Se avisa con la primera línea (inmediata, trae la señal) y el PID, recordado 5 min, descarta la
  segunda; la tormenta cuenta PIDs distintos. El cooldown por nombre sigue (app en bucle). El nombre sale de
  `/proc/<PID>/exe` cuando el `comm` llega truncado a 15 bytes, solo si prolonga el `comm` (el exe de un script
  es el intérprete). La tarjeta dice la señal y de quién es el proceso si no es del usuario.
- **La línea `segfault` del kernel calla si `core_pattern` es `|…systemd-coredump`**: el coredump ya cubre todas
  las señales con el nombre del proceso, y la del kernel trae el del hilo (`QSGRenderThread`) y daba una segunda
  tarjeta. Coste asumido: el crash de un proceso no volcable (setuid, `PR_SET_DUMPABLE=0`) no avisa. **No se
  filtran los crashes del apagado** (AGS ya está cayendo y `app.crash` lleva `clearOnBoot`).
- **Escaladas de privilegios (`privEsc`): solo avisa de lo que NO se autorizó con contraseña.** pkexec emite dos
  líneas por escalada: la de PAM (`session opened`, no dice qué se ejecuta; se descarta siempre) y `Executing
  command … [COMMAND=…]`, que significa que el propio usuario acaba de teclear su contraseña en el diálogo de
  polkit (notificarla es ruido). Nació como allowlist para GameMode (escala por pkexec al abrir y cerrar cada
  juego) y se generalizó a todo `COMMAND=`. **Sigue avisando** la escalada que no pasó por una contraseña
  válida: un pkexec denegado no abre sesión PAM ni loguea `COMMAND=`, pero sí `Not authorized`, igual que los
  fallos de `su` y de polkit. Supuesto: todo pkexec de este repo pide contraseña (`auth_admin*`); un pkexec para
  una acción `allow_active=yes` callaría también (por eso UDisks, que va así, [no pasa por pkexec](../usb/README.md)).
- **Lo que el usuario ya vio no avisa** (sudo/su fallido en una terminal, fallos dentro del diálogo de polkit):
  ver [notificaciones](../notificaciones/README.md#agrupar-ráfagas-libnotif-agruparsh).
