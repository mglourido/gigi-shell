# Notificaciones

GiGiShell recibe avisos por el servicio de escritorio D-Bus mediante AstalNotifd. Los scripts del sistema usan `notify-send` y adjuntan un origen y un id de evento estables; las apps normales pueden enviar notificaciones directamente. Cuando AGS no está disponible, los scripts que usan el respaldo guardan avisos pendientes para procesarlos al volver.

Cada aviso pasa por una única ingesta. Ahí se normaliza, se evalúan las reglas, se aplican los efectos, se agrupan duplicados y se actualizan el almacén activo y, si corresponde, el historial. Las reglas pueden filtrar por app, texto, origen, evento, urgencia y condiciones de ventana; también pueden cambiar estilo, duración, sonido, visibilidad, agrupación o texto.

## Dónde aparecen y cómo se configuran

- **Popup:** aviso transitorio, con acciones cuando el emisor las ofrece. Los avisos que se guardan siguen disponibles en el panel aunque el popup desaparezca.
- **Panel de notificaciones:** muestra los avisos activos y permite consultar, marcar, descartar o ejecutar acciones.
- **Ajustes > Notificaciones:** reúne las pestañas General, Apps, Sistema, Detectadas y Reglas. General contiene duración y sonido; Apps ajusta el tratamiento por aplicación; Sistema edita el catálogo de avisos de GiGiShell; Detectadas muestra avisos que aún no gestiona una regla; Reglas permite crear y ordenar reglas. Se puede abrir una notificación en su editor desde su tarjeta en el panel.
- **No molestar:** el control manual y las condiciones automáticas son independientes. La política automática se configura por juego, app y pantalla completa. Para cada ventana se aplica su condición más específica: juego, app marcada o pantalla completa. Solo silencia popup y sonido; los avisos se siguen procesando y guardando.

Los avisos de scripts se identifican con `x-gigishell-source:system` y `x-gigishell-event:<id>`. El origen activa una regla del sistema que aplica el estilo dunst, visible y editable en Ajustes; el evento permite configurar avisos concretos sin depender de títulos variables. Los avisos cubiertos por reglas no entran en Detectadas. El catálogo Sistema ofrece sus entradas incluso antes de que se hayan recibido.

## Popup: acciones, cola y duración

Las acciones visibles se reparten entre el clic derecho y botones. Con una acción se mantiene el gesto y se muestra una pista; con dos o tres se muestran botones y la primera acción sigue siendo la principal del gesto. El límite de tres evita ensanchar el popup.

La pila ordena de crítica o alarma a baja urgencia, con avisos que incluyen acciones entre medias. Si no caben más tarjetas, una crítica puede desplazar a la menos prioritaria. Avisos idénticos a uno visible o en cola no repiten popup ni sonido; los eventos repetidos y conversaciones se actualizan en su tarjeta. Los avisos no críticos que esperan más de 30 segundos se descartan de la cola, pero permanecen en el panel. Al volver de suspensión, los avisos no urgentes recibidos durante la pausa se resumen.

Los valores generales, del sistema y con acciones son suelos configurables (5,5 s, 10 s y 20 s de fábrica). Para avisos del sistema y con acciones se respeta el timeout del emisor dentro de esos límites, con un máximo de 60 s. Una duración `popupMs` configurada por regla prevalece sobre esos valores y el timeout del emisor, acotada entre 1 y 60 s. El skin dunst no afecta la duración. Cambiar una preferencia modifica los popups siguientes.

## Sonido e historial

El árbitro de sonido agrupa avisos que llegan en una ráfaga corta y reproduce el sonido de mayor prioridad; deja al menos dos segundos entre sonidos. El botón Probar de Ajustes reproduce directamente el sonido seleccionado.

Detectadas conserva hasta 100 avisos no gestionados por reglas, en orden de actividad reciente. Crear una regla hace que el aviso deje de formar parte de esa lista. Borrar el historial solo limpia Detectadas; no borra el panel activo, las reglas ni la configuración del catálogo.

## Emisores de scripts

Dos capas ortogonales en `hypr/scripts/lib/`: `notif.sh` da **identidad** al aviso y
`notif-agrupar.sh` decide **cuándo y cuántos** salen. El mapa de módulos y las trampas de edición de AGS están en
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

- **Dos relojes** (solo en `eventd`, que sigue flujos continuos). La calma (4 s) son los segundos sin eventos que cierran el grupo: un evento
  aislado sigue avisando casi al instante. El tope (20 s) es el máximo con la ventana abierta: sin él,
  una actualización que genera eventos durante minutos no cerraría la ventana nunca.
- **El recuento del título cuenta eventos, no líneas únicas**: cinco fallos de sudo son cinco veces el
  mismo texto, y colapsarlos a uno convertiría una fuerza bruta en un despiste. La lista se deduplica con
  multiplicidad (`· <texto> (×5)`). **Salvo** si el texto repetido es el mismo suceso visto dos veces
  (`inotifywait` emite `create` y `close_write` por un cambio): lo marca `eventd` en su categoría. Regla:
  ¿dos textos iguales son dos sucesos o uno contado dos veces? `NOTIF_LISTA=8` entradas antes del «… y N
  más»; `NOTIF_CAP=300` únicas retenidas (pasado el tope el evento sigue contando pero no se lista: la
  deduplicación es un barrido lineal).
- **Categorías inmediatas** (`Agrupador::marcar_inmediata`, solo en `eventd`): en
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
- **En bash, solo lote**: `notif_encolar` por evento y `notif_volcar` al acabar, sin reloj, porque el lote ya
  existe por otro motivo (`disk-monitor.sh` tras el barrido de `df`; `usb-monitor.sh` y `bt-monitor.sh` al vencer su espera).
- Lo usan `usb-monitor.sh`, `bt-monitor.sh` y `disk-monitor.sh` en bash, y `eventd` en Rust.
  **Excepciones deliberadas**: el kernel panic (4 s pueden ser más de lo que le queda a la sesión) y la
  tormenta de crashes (ya es un resumen con su propio límite).
- **Límite:** lo encolado y no volcado se pierde si el proceso muere (como mucho una ventana de calma). No hay
  `trap` a propósito: en un apagado el bus de notificaciones también se cae. Al recargar un monitor a
  mano se pueden perder los últimos segundos.
