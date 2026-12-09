# Notificaciones de los scripts

Dos capas ortogonales en `hypr/scripts/lib/`: `notif.sh` da **identidad** al aviso y
`notif-agrupar.sh` decide **cuándo y cuántos** salen. Las reglas y la UI viven en
[`ags/modulos/notificaciones/CLAUDE.md`](../../../ags/modulos/notificaciones/CLAUDE.md).

## Identidad: `notificar <id> …` (`lib/notif.sh`)

Todo `notify-send` de `hypr/scripts/` sale por `notificar <id> …`, que añade dos hints:

- `x-gigishell-source:system` — **qué clase** de notificación es.
- `x-gigishell-event:<id>` — **cuál** de ellas es. El `source` solo no bastaba para configurarlas por
  separado: «USB desconectado», «Disco casi lleno» y «Escalada de privilegios» eran indistinguibles para
  el motor de reglas, y el título cambia con el contenido. El id es estable y **dos ramas del mismo suceso
  lo comparten a propósito** (singular y plural de «ejecutable nuevo en Descargas»: quien silencia uno
  quiere los dos callados).

El fichero se sourcea con respaldo inline: sin la librería se pierde la identidad, nunca el aviso.

**El remitente (`notify-send -a`) es un seudónimo de la función emisora** que asigna `lib/notif.sh` por
evento, con el mismo mapa en `eventd/src/notif.rs` (Batería, Seguridad, Antivirus, Sistema,
Mantenimiento, Hardware, Memoria, Arranque, USB, Red, Bluetooth, Privacidad, Gestos, Energía, Juegos,
Escritorio). Las excepciones se resuelven antes que la familia (`kernel.oom` → Memoria,
`kernel.modulo-sin-firmar` → Seguridad, `archivos.actualizacion` → Sistema). **Al añadir una familia,
mantén ambos mapas alineados.** Una regla personal que filtre por un nombre de app anterior hay que
ajustarla.

**Al añadir un aviso, da de alta su id** en `ags/modulos/notificaciones/rules/catalogoSistema.ts`: sin eso
funciona igual pero no aparece en Ajustes > Notificaciones > **Sistema** (una fila por aviso; lo que el
usuario cambia va a `~/.config/gigishell/notif-sistema.json`).

### El hint pide el skin «dunst»

El hint no pinta nada por sí mismo: lo lee el motor de reglas (`match.source`) y la regla builtin
`builtin.system-dunst` (`ags/modulos/notificaciones/rules/defaults.ts`, visible y desactivable desde
Ajustes) aplica el skin (esquinas rectas, marco de 3 px, monoespaciada, fondo sólido por urgencia, sin
nombre de app ni icono). Una regla de usuario de más prioridad la pisa. **Un script que olvide el hint sale
con el diseño normal, sin error**: es el único modo de fallo. Se eligió el hint y no casar por nombre de
app porque casi todas las llamadas no pasan `-a` y llegan como `notify-send`: filtrar por ahí pondría el
skin a cualquier `notify-send` lanzado a mano.

- Consecuencia aceptada: al estar cubiertas por una regla, **no aparecen en el historial** («Detectadas»).
  La pestaña Sistema las enumera todas aunque nunca se hayan disparado.
- En AGS el hint se saca con `hints.lookup_value()` de la clave suelta, **no** con `extractHints()`, que
  hace `recursiveUnpack()` de todo el `a{sv}` (un `image-data` trae los píxeles en crudo).
- El monitor de actualizaciones no emite avisos: publica solo el estado de la barra.

### `-u warning` no existe

libnotify solo acepta `low`, `normal` y `critical`. Con otra cosa, `notify-send` escribe *«Unknown urgency
warning specified»* por stderr y sale con rc=1 **sin enviar nada**; como estas llamadas salen de daemons
cuyo stderr no lee nadie, el fallo es mudo y total. Usa `normal` (o rutina, o crítico: no hay escalón
intermedio). **Prueba cada notificación nueva ejecutándola**: la línea parece correcta.

## Agrupar ráfagas (`lib/notif-agrupar.sh`)

Una tarjeta por evento no es informar, es tapar: un `pacman -Syu` toca decenas de rutas vigiladas, una
GPU atragantada repite la misma línea NVRM cuarenta veces, un SSH expuesto recibe cientos de `Failed
password` por minuto. Como muchos avisos son críticos con `-t 0`, la pila se despacha en bloque sin leer:
**una alerta que satura enseña a ignorarla**. La librería acumula por categoría y emite **una**
notificación por categoría; **el resumen lleva el mismo id que el aviso individual**.

- **Dos relojes.** `NOTIF_CALMA` (4 s) son los segundos sin eventos que cierran el grupo: un evento
  aislado sigue avisando casi al instante. `NOTIF_TOPE` (20 s) es el máximo con la ventana abierta: sin él,
  una actualización que genera eventos durante minutos no cerraría la ventana nunca.
- **El recuento del título cuenta eventos, no líneas únicas**: cinco fallos de sudo son cinco veces el
  mismo texto, y colapsarlos a uno convertiría una fuerza bruta en un despiste. La lista se deduplica con
  multiplicidad (`· <texto> (×5)`). **Salvo** si el texto repetido es el mismo suceso visto dos veces
  (`inotifywait` emite `create` y `close_write` por un cambio): se marca con `notif_grupo_unico`. Regla:
  ¿dos textos iguales son dos sucesos o uno contado dos veces? `NOTIF_LISTA=8` entradas antes del «… y N
  más»; `NOTIF_CAP=300` únicas retenidas (pasado el tope el evento sigue contando pero no se lista: la
  deduplicación es un barrido lineal).
- **Categorías inmediatas** (`notif_grupo_inmediato` / `Agrupador::marcar_inmediata` en Rust): en
  autenticación (`ssudo`, `spriv`, `sssh`) esperar la calma era llegar tarde. El primer evento avisa al
  acto y el resumen **sustituye esa tarjeta** (`notify-send -p` para el id, `-r` para reemplazar). El id se
  recoge en segundo plano para que un demonio sin respuesta no cuelgue el monitor; sin id, el resumen sale
  como tarjeta nueva.
- **Lo que el usuario ya vio no avisa**: un sudo o `su` fallido en una terminal (se distingue por el
  `tty=` de PAM), un fallo dentro del diálogo de polkit y el «Not authorized»/«Request dismissed» de
  pkexec. Sí avisan el intento sin terminal, sudo rechazado por sudoers, pkexec denegado sin diálogo y el
  bloqueo de `pam_faillock`. Una contraseña incorrecta de sudo deja dos líneas (PAM y el resumen
  `N incorrect password attempt`): cuenta la de PAM, y el resumen solo si ese PID no dejó línea PAM.
- **Con un solo evento el texto es el de siempre**, palabra por palabra.
- **La ventana usa el timeout de `read`** (`notif_leer` → `read -t`) sobre la misma tubería: sin nada
  encolado el `read` bloquea sin timeout, así que en reposo no hay temporizador ni proceso extra.
  `rc > 128` es el vencimiento; otro fallo es fin de tubería → volcar y salir.
- **Sin ventana, solo lote**: cuando el lote ya existe por otro motivo se usan `notif_encolar` +
  `notif_volcar` y el reloj sobra (unidades al final de cada `systemctl --failed`, el escáner de Descargas
  tras leer `clamscan`, `disk-monitor.sh` tras el barrido de `df`).
- Lo usan `usb-monitor.sh`, `bt-monitor.sh` y `disk-monitor.sh` en bash, y `eventd` en Rust.
  **Excepciones deliberadas**: el kernel panic (4 s pueden ser más de lo que le queda a la sesión) y la
  tormenta de crashes (ya es un resumen con su propio límite).
- **Límite:** lo encolado y no volcado se pierde si el proceso muere (como mucho una `NOTIF_CALMA`). No hay
  `trap` a propósito: en un apagado el bus de notificaciones también se cae. Al recargar un monitor a
  mano se pueden perder los últimos segundos.
