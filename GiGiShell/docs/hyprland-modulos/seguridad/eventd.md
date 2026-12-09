# Security monitor: `gigishell-eventd` (`eventd/`)

Daemon Rust que vigila eventos de seguridad: **seis monitores** en un solo proceso (kernel, sistema,
archivos, unidades, SMART y Descargas). Diseño y migración: [`../../rust-migracion.md`](../../rust-migracion.md);
guía de código: [`../../../eventd/CLAUDE.md`](../../../eventd/CLAUDE.md). Las reglas, por monitor:

- [Kernel y sistema](eventd-reglas.md) (journal) y el [silencio durante una actualización de paquetes](eventd-paquetes.md).
- [Archivos críticos](eventd-archivos.md) (inotify).
- [Descargas](eventd-descargas.md) (escáner con ClamAV). SMART y unidades, abajo.

Lo lanza `hypr/gigishell/autostart.lua` (`~/.local/bin/gigishell-eventd`). **Relanzar = volver a ejecutarlo**:
lleva un cerrojo (`$XDG_RUNTIME_DIR/gigishell-eventd.pid`, `flock`; la instancia nueva manda SIGTERM a la
vieja), así que `hyprctl reload full-reset` no duplica avisos. Pararlo: `pkill -x gigishell-event` (el
nombre se corta a 15 caracteres). Compilar e instalar: `eventd/instalar.sh` o `bash install.sh` (pasan los
tests antes; `preflight.sh --installed` falla si falta y avisa si es más viejo que `eventd/src`). Probar reglas
sin avisos: `gigishell-eventd --simular` (imprime por stdout lo que habría notificado y **no escribe estado en
disco**, así que puede correr junto a la instancia real; sí lanza `clamscan` sobre lo nuevo).

## Arranque: se escalona por dentro, y la asimetría es el diseño

No se retrasa entero desde `autostart.lua`. Los monitores que **siguen** (journal, que salta el backlog a
propósito, e inotify) no recuperan lo pasado: retrasarlos abriría una **ventana ciega** (un OOM, un `sudo`
fallido, un cambio en `/etc/shadow`). Los que **sondean** leen un estado que sigue ahí y son los caros:
**unidades a los 9 s** (su primera pasada solo siembra), **SMART a los 11 s** (despierta cada disco; el sondeo es
horario) y **Descargas a los 13 s** (recorre el directorio y, ante un fichero nuevo, lo hashea y lo pasa por
ClamAV, que recarga ~200 MB de firmas por invocación). Todo en pie a los 15 s (issue #367).

## Contrato y estructura

- **Mismo contrato de cara a AGS**: ids `x-gigishell-event`, títulos/cuerpos y agrupación (calma 4 s, tope
  20 s, lista de 8, cap 300) como [`lib/notif.sh` y `notif-agrupar.sh`](../notificaciones/README.md); en
  archivos, ventana ancha durante una actualización y «un texto repetido = un cambio». `cargo test` en
  `eventd/` fija los casos documentados. **Cada categoría tiene su propia ventana**: una ráfaga de NVRM no
  retrasa el aviso de un `sudo` fallido.
- **Dos procesos: supervisor + trabajador con cinco hilos.** Los monitores comparten proceso: un aborto en
  cualquier hilo (`panic = "abort"`) o un OOM tumba los seis, y **quedarse sin vigilancia sin saberlo** es el
  peor fallo. Si el trabajador muere, el supervisor lo relanza a los 5 s y avisa (`monitor.fallo`); tras **5
  caídas en 10 min** avisa en crítico («NO hay vigilancia de seguridad en esta sesión») y se detiene (no hay
  respaldo). El trabajador se relanza como `/proc/self/exe`, no por ruta (`instalar.sh` sustituye el fichero y
  la ruta vieja pasaría a «(deleted)») y muere con su supervisor por `PR_SET_PDEATHSIG` (el supervisor no lo
  pide: su padre, el `sh -c` del autostart, puede morir sin significar nada). No se usa `eprintln!` ni
  `thread::spawn` a pelo: hacen panic si fallan (stderr roto, sin hilos) y abortarían todo por una línea de
  diagnóstico.
- **Dentro del trabajador**: journal por sd-journal (FFI, `_TRANSPORT=kernel` OR los identificadores), inotify
  nativo, los dos sondeos con la [puerta de juego](../juegos/README.md) portada de `lib/gaming-gate.sh`
  (`eventd/src/sistema.rs`) y el escáner de Descargas. RAM: ~2,9 MB anónimos con 22 393 ficheros en Descargas
  (casi todo el índice, ~24 B por fichero); el resto del RSS (~21 MB) son páginas del journal mapeadas: caché
  compartida y reclamable.
- **Si el journal no se puede abrir, el proceso NO sale** (archivos y sondeos no dependen de él), pero avisa
  en crítico (`monitor.fallo`): sin journal no hay avisos de OOM, sudo, SSH ni errores de disco.
- **La línea que ven las reglas del journal no lleva fecha ni host**: `kernel: <msg>` o
  `<ident>[<pid>]: <msg>`. **El prefijo `ident[pid]:` hay que conservarlo**: la regla de sudo busca «sudo» en
  la línea y el mensaje de «3 incorrect password attempts» no lo contiene, solo el prefijo.
- **Se vigila también `sshd-session`**: desde OpenSSH 9.8 los «Failed password» salen con ese identificador.
- **Config**: cada categoría se activa con un booleano de `~/.config/gigishell/security.json` (lo escribe
  Ajustes > Seguridad; clave ausente = activada). **Se relee en caliente** (mtime, como mucho una vez por
  segundo): cambiar un interruptor no reinicia nada. Apagar `serviceHealth` y volver a encenderlo **resiembra**
  las unidades (lo que cayó mientras estaba apagado no llega de golpe como nuevo). El journal se sigue desde su
  final: un login nuevo no relanza avisos viejos. El escáner de Descargas lo lee en cada barrido.

## SMART y unidades

- **SMART**: `smartctl -H -A` cada hora a cada disco físico; avisa en cada `FAILED`/`FAILING_NOW`. Los discos
  salen de `/sys/block/*/device` (sin `lsblk | awk`): descarta zram, loop, dm y md (no tienen `device`) y los
  ópticos por prefijo. **Sin permisos SÍ avisa** (`disco.smart-sin-permisos`, una vez por sesión): sin root
  `smartctl` no sale vacío, imprime su cabecera y «Permission denied» en stdout. Sin `smartctl` no se sondea ni
  se avisa.
- **Unidades**: `systemctl --failed` (bus de sistema **y** de usuario) cada 120 s; la primera pasada solo
  siembra, para no avisar de fallos preexistentes. Tras un apagón o una actualización caen varias a la vez: **la
  pasada es el lote** (se encolan y se vuelcan al terminar, sin ventana de tiempo).
