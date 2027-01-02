# CLAUDE.md — Indicadores de la barra

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../../CLAUDE.md)). Aquí: actualizaciones, micrófono y capturas, cadena de estado y captura de pantalla.

- `audio/Volumen.tsx` dibuja el indicador y la raya de auriculares; [`estadoIndicadorVolumen.ts`](../../../servicios/multimedia/estadoIndicadorVolumen.ts) sigue y controla la salida viva mediante [`predeterminadoAudio.ts`](../../../servicios/multimedia/predeterminadoAudio.ts). La detección e iconos puros viven en `servicios/multimedia/datosVolumen.ts`.
- `audio/Microfono.tsx` presenta el indicador; [`estadoIndicadorMicrofono.ts`](../../../servicios/multimedia/estadoIndicadorMicrofono.ts) sigue el hardware, las capturas y el mute mediante AstalWp. La clasificación de capturas y el motivo de no contar monitores de audio están en [`capturasMicrofono.ts`](../../../servicios/multimedia/capturasMicrofono.ts).

- `conectividad/Red.tsx` pinta el estado que lee de [`servicios/red/conectividad.ts`](../../../servicios/red/conectividad.ts).
  NetworkManager puede tardar varios minutos en detectar que se inició sesión en un portal cautivo.
  Se comprueba cada 10 s en `PORTAL` o `LIMITED` con un único sondeo compartido durante la sesión.
  Las suscripciones de cada barra se retiran al desmontar su monitor.

- `modulos/barra/indicadores/energia/Bateria.tsx` — el icono de batería. Tres cosas que no se
  deducen del código:
  - **Los dos `createState` de clases llevan `equals` por contenido** (`mismasClases` y
    `mismosSegmentos`, en `datosBateria.ts`). `sincronizar()` construye arrays nuevos y el `<For>`
    de los segmentos indexa por identidad, así que con el `Object.is` de fábrica cada señal de
    UPower destruía y rehacía las cinco cajas, con su `pulsar()`, en cada monitor, aunque no
    cambiara ni una clase. Es el mismo fallo que el `<For>` de los escritorios (ver
    `modulos/barra/CLAUDE.md`).
  - **Los colores de estado no salen del acento adaptativo.** Poca batería (`$bateria-baja`, rojo), aviso (`$bateria-aviso`, ámbar) y carga (`$bateria-carga`, verde) son tokens de `_colores.scss` derivados de `$red`/`$orange`/`$green` con más saturación y menos luminosidad, cada uno en su matiz (342°, 38°, 116°). Antes la carga usaba el turquesa adaptativo y los pasteles quedaban al nivel del violeta: con un fondo de escritorio rojizo, carga, normal y baja se confundían. Además de los segmentos, el **borde** del cuerpo toma el color del estado (rojo/verde), de modo que sigue delatándolo aunque el acento caiga cerca. El segmento que late al cargar se aclara respecto a los llenos. Sin `animation` CSS: el latido sigue siendo `pulsar()`.
  - **Las señales van en dos grupos.** `percentage`, `charging`, `state` e `is-present` cambian lo
    que se ve, y solo se atienden con `refrescar` activo: la suscripción a `refrescar` sincroniza
    al volver. `energy-rate`, `time-to-empty` y `time-to-full` solo alimentan el tooltip, y UPower
    los cambia en casi cada refresco descargando, así que se ignoran sin el puntero encima.
  - **La potencia instantánea** (`servicios/energia/potenciaBateria.ts`) solo se sondea con el
    puntero encima, cada 4 s, y se lee de forma **asíncrona**: en una batería ACPI, `power_now`
    evalúa `_BST` contra el controlador embebido y puede tardar, y eso bloqueaba el hilo de GTK. La
    ruta se resuelve una vez. Mientras llega la primera lectura, el tooltip usa el `energyRate` de
    UPower.
- `modulos/barra/indicadores/sistema/Actualizaciones.tsx` — renderiza dos iconos independientes: núcleo (Tux naranja) y controladores de GPU (verde). Cada uno solo aparece cuando su categoría tiene pendientes; el resto figura como contexto dentro del popover. No sondea: `hypr/scripts/updates-monitor.sh` escribe `~/.config/gigishell/updates.json` y un `Gio.FileMonitor` compartido alimenta ambos iconos. Cada popover retiene únicamente la barra de su monitor mediante `ControlVisibilidadBarra`. `Barra.tsx` lo condiciona con `updatesMonitorEnabled`.
- `modulos/barra/indicadores/audio/Microfono.tsx` + `servicios/multimedia/capturasMicrofono.ts`
  (lógica pura, con test) + `servicios/multimedia/origenCapturas.ts` (el `pactl`) — el icono de
  micro en uso. **`audio.recorders` NO es "quién usa el micrófono"**: son todos los nodos
  `Stream/Input/Audio`, y "entrada de audio" incluye capturar el *monitor* de un altavoz o la
  salida de otra app. Medido con Spotify reproduciendo había tres a la vez —`cava` (monitor del
  sink), `discord_capture` (la salida de Spotify) y `WEBRTC VoiceEngine` (el micro de verdad)— y
  los tres encendían el icono: **dar a play encendía el aviso de micrófono**, sin ningún error. El
  peor de los tres es `cava`, que lo lanza el PROPIO shell (`espectro.ts`, la onda de la barra) en
  cuanto Spotify suena — el bug parecía de Spotify y era nuestro.
  - **Se clasifica solo con DOS campos del propio stream**, ambos en la misma salida de
    `pactl -f json list source-outputs`: `stream.capture.sink == "true"` (graba la salida de un
    altavoz) y `source == 4294967295` (`PA_INVALID_INDEX`: no cuelga de ninguna fuente porque va
    nodo a nodo a la salida de otra app). `stream.capture.sink` la pone PipeWire tanto por su API
    nativa (cava) como por la de PulseAudio — comprobado con `parec -d <sink>.monitor`, que es
    como graba OBS—, así que **no hace falta cruzar con la lista de fuentes**: una primera versión
    leía `pactl list sources` para saber qué índice era un monitor, y ahí es donde se coló el bug
    de abajo. El emparejamiento con AstalWp es exacto: el `index` de un source-output **es** el
    `object.serial` del nodo, o sea `endpoint.serial`. Solo lo que esto no cace va a
    `microfonoAppsIgnoradas` (`preferences.json`), editable en Ajustes > Barra y escritorios
    (`modulos/ajustes/barra/CapturasMicrofono.tsx`), donde las capturas ya detectadas como sistema
    salen apartadas con su motivo y el interruptor insensible.
  - **Solo se pregunta por lo que no se sabe.** `sincronizarOrigenes(recorders)` no lanza nada si
    toda captura viva ya está clasificada o es de las que se ignoran siempre, y como la respuesta
    de `pactl` ES la lista de streams vivos, cada veredicto reemplaza el mapa entero y los seriales
    muertos se caen solos (ni caché que envejezca ni poda). Medido con el servicio en vivo: el caso
    del bug —dar a play en Spotify, o sea `cava` sola— pregunta por **cero** capturas y no gasta un
    subproceso; abrir el micro cuesta **uno**, y a partir de ahí nada.
  - **No se puede leer el nodo desde dentro del proceso, y por eso hay un `pactl`.** AstalWp expone
    `description`, `serial` y poco más: la propiedad `node` (el `WpNode`) está marcada
    `introspectable="0"` en el GIR. Abrir una conexión propia con `gi://Wp` (existe
    `Wp-0.5.typelib`) tampoco vale: **medido, `Wp.Core.connect_()` desde gjs mata el proceso**
    (rc=1, sin un solo mensaje) — dentro del shell eso es la barra entera cayéndose.
  - **`monitor_source` de una fuente real es la CADENA VACÍA, no `null`.** Ya no se usa (ver
    arriba), pero queda apuntado porque costó el peor fallo posible: comprobar solo el tipo daba
    por monitor a **todos** los micrófonos y el indicador se quedaba mudo con el micro abierto. Lo
    cazó la prueba en vivo, no el test, cuyo fixture llevaba `null` escrito de memoria. Las props
    de PipeWire llegan como **cadenas**, también los booleanos (`"true"`, no `true`).
  - **La clave manual es el `node.name` del stream** (lo que AstalWp publica como `description`;
    `name` es el `media.name`, descripción del momento y no identidad), **no la app**: Discord abre
    dos streams y apartar la app entera dejaría su micro sin aviso.
  - **`cava` se ignora además a pelo** (`CAPTURAS_IGNORADAS_SIEMPRE`) aunque la clasificación ya lo
    cace: conocer su veredicto de antemano es lo que hace que el caso del bug no consulte nada y no
    pueda parpadear. Por lo mismo, mientras hay un veredicto en camino lo aún sin clasificar
    **espera** (`"espera"`) en vez de contar.
  - `sincronizarOrigenes` va en el camino común de `sync` **porque es idempotente**: recibir un
    veredicto vuelve a llamarlo y esa segunda vez no pregunta nada, lo que además cierra la carrera
    de una captura que aparezca con la consulta anterior en vuelo. Que `origenCapturas` no publique
    un mapa nuevo si dice lo mismo (`mismosOrigenes`) es lo que impide que esa vuelta sea un bucle.
    El servicio es un **singleton de módulo** porque `Microfono` se instancia una vez por monitor.
  - Fail-open: sin `pactl`, con un JSON que no parsea o con la consulta fallando, no se clasifica
    nada y el indicador vuelve a avisar de todo. Avisar de más es tolerable; callar un micro
    abierto, no.
- **La cápsula de la derecha** (`.bar-status-pair`, en `Barra.tsx`): lo que hay entre la bandeja y el final de la barra —actualizaciones de kernel y de GPU, captura de pantalla, notificaciones, USB y, al final, quick settings—, unido **desde el reposo** en una sola pastilla (fondo `$fondo-boton-barra`, radio 8, 31 px). Los estilos viven al final de las pastillas en `estilos/_ajustes-rapidos.scss`.
  - **Cada botón se enciende por sí solo**, llenando su hueco entero, con el `:hover` de GTK vía el genérico `.bar-pill-btn:hover .bar-pill`. No hay banda hacia la derecha ni estado compartido. Eso sustituyó a `componentes/cadenaEstado.tsx` (índice del eslabón bajo el cursor, `SensorCadena`, `JuntaCadena`, clases `cadena-resaltada`/`cadena-continua`): existía solo para fingir una banda continua entre pastillas sueltas; con la cápsula ya unida no hace falta, y no hay que reintroducirla.
  - **Las esquinas las pone la cápsula, no los botones**: sus hijos van con `border-radius: 0` y la caja lleva `overflow={Gtk.Overflow.HIDDEN}` en `Barra.tsx`, así que el realce del primer y del último botón se recorta con el radio de la cápsula. Si quitas el `overflow`, el realce de los extremos sale cuadrado por encima de las esquinas.
  - **El margen vertical (4 px) es de la cápsula**, no de cada pastilla: con el margen en el hijo la cápsula mediría 39 px en vez de 31.
  - **Sin `transition`** (`transition: none`, decisión del usuario): el color cambia de golpe. No reañadas fundidos en `.nb-pill`/`.upd-pill`/`.usb-pill`/`.sc-pill` ni en `.qs-system-pill`. El `.nb-pill` de la cabecera de Quick Settings sí conserva el suyo.
  - **Raya entre los indicadores y quick settings** (1×17 px a la izquierda de `.qs-system-pill`, en `background-image` para que el hover de `background-color` no la pise). **Solo se pinta con indicadores a la vista**: sin ellos quedaría una raya suelta en el borde de la cápsula. GTK no avisa de «hay hijos visibles», así que cada indicador se registra con `registrarIndicadorCapsula` (`componentes/indicadorCapsula.ts`), que vigila su `map`/`unmap` y pone o quita `con-indicadores` en la cápsula. `map`/`unmap` cubre de una vez el `visible`, el montaje de la ranura y la barra oculta. **La raya se apaga (`raya-oculta`) con el cursor en el último indicador o en quick settings**, los dos botones que la rodean: lo calcula el mismo helper con `state-flags-changed` (`PRELIGHT`), que también salta con el `unset_state_flags` del reconciliador de hover. **Un indicador nuevo dentro de la cápsula tiene que registrarse**, o su aparición no encenderá la raya; quick settings se registra con `registrarCierreCapsula`.
  - **`.sc-pill` (captura de pantalla) no es un botón** y no se enciende con el cursor.
  - **Un `:hover` huérfano** dejaba un botón «conectado» con el puntero lejos y sin panel abierto (issue #330), porque GTK no siempre entrega el `leave` (salto del puntero, una superficie que se mapea debajo, la barra retrayéndose). `reconciliarRealces()` en `Barra.tsx` mira dónde está el puntero de verdad (`get_device_position` + `pick`) al mostrarse la barra, al abrirse o cerrarse un panel y al salir el puntero de la barra, y le quita `PRELIGHT` a cada `.bar-pill-btn` de la cápsula que no lo contenga. El realce legítimo con el panel de notificaciones abierto es la clase `panel-open`, un binding que no puede desincronizarse.
  - **Para PROBAR el hover no vale warpar el cursor** con `hyprctl dispatch "hl.dsp.cursor.move{…}"`:
    mueve el puntero pero **no entrega eventos de cruce** a la superficie, así que el widget no se
    entera y las capturas salen con estados viejos que parecen bugs. Hace falta input de verdad (un
    ratón virtual por `/dev/uinput`, que aquí es escribible por ACL).
- `modulos/barra/indicadores/sistema/CapturaPantalla.tsx` — icono rojo pulsante (glifo `󰑊`, clase CSS `recording`
  compartida con `Microfono`) **entre `Actualizaciones` y `BotonNotificaciones`** dentro de
  `.bar-status-pair`, visible solo mientras algo captura la pantalla. Va envuelto en su **propio
  `<box>`**: un `<With>` que se remonta en caliente (aquí lo hace el ajuste de Barra y escritorios) se
  inserta al **final** de su contenedor, no en su sitio — el icono acababa junto a Power. El box
  fija el hueco. Mismo remedio que ya lleva `Recursos` ahí al lado; si añades otro widget de barra
  conmutable, hazlo igual. Sin polling ni subprocesos:
  `hypr/scripts/screencast-monitor.sh` escribe `~/.config/gigishell/screencast.json` y esto lo
  observa con un `Gio.FileMonitor` (patrón `Actualizaciones`). Tooltip: «Compartiendo pantalla ·
  Discord» / «Grabando pantalla · wf-recorder», una línea por tipo. **Sustituyó a `Recording.tsx`**,
  que hacía `pgrep -x wf-recorder` cada 2 s *por monitor* y no veía los screencasts por portal
  (Discord, OBS, navegador). Condicionado en `Barra.tsx` por `screencastIndicatorEnabled`, cuyo setter
  en `preferences.ts` es **maestro y en caliente**: lanza o mata el script.
- `modulos/barra/indicadores/sistema/Usb.tsx` + `servicios/usb/` — **USB de almacenamiento
  conectados**, último botón de la cápsula de la derecha (siempre pegado a quick settings), visible solo con alguno enchufado (contador con dos o
  más). El menú es un `Gtk.PopoverMenu` con la clase `tray-popover`, el mismo aspecto que el de las
  apps en segundo plano: una fila por dispositivo y, al pasar el ratón, su **submenú lateral** con el
  espacio libre, Abrir (una por volumen), Reparar si está sucio y Expulsar. Cinco cosas que no se
  deducen del código:
  - **El submenú lateral es `Gtk.PopoverMenuFlags.NESTED`** (`new_from_model_full`): cada submenú es
    un popover hijo del principal que se abre al hover. Sin la bandera GTK los desliza dentro de la
    misma caja, como en la bandeja. Dos consecuencias: el marco de `tray-popover` se extiende al
    hijo con `popover.tray-popover popover` (`estilos/_barra.scss`), porque GTK no le pone la clase;
    y el modelo **solo se vacía si cambia alguna fila** (firma JSON), porque vaciarlo cierra el
    submenú abierto — la respuesta del espacio libre, que llega justo después de abrir, lo cerraba.
    **El autocierre cuenta superficies**: botón, menú y cada submenú son superficies distintas y
    cruzar de una a otra da un `leave` en la que se deja. Con un solo `panelAutoClose` el menú se
    cerraba al entrar al submenú; bloquearlo «si hay un submenú visible» lo dejaba abierto para
    siempre, porque al submenú no lo vigilaba nadie. Se lleva un conjunto de dónde está el puntero
    y solo se cierra con él vacío. Los submenús se vigilan al rellenar el modelo (GTK los crea en
    ese momento, comprobado), y su `closed` les da de baja, porque uno que se cierra con el puntero
    dentro no recibe `leave`.
  - **La fila del volumen sin montar es pulsable y lo monta** (`usb-open.sh --montar`, el mismo
    montaje y los mismos avisos de fallo que Abrir, sin abrir el gestor). Montado, vuelve a ser un
    dato insensible.
  - **La fuente es UDisks2 por D-Bus, no `usb-monitor.sh`** (`servicios/usb/udisks.ts`, un solo
    `DBusObjectManagerClient` para todas las barras). Las señales se agrupan en un `idle` y
    `mismosDispositivos` (`modelo.ts`, puro y con test) evita republicar, porque por el mismo gestor
    llegan los cambios de propiedades de los discos internos. Se filtra por `ConnectionBus == "usb"`
    y `MediaAvailable` (un lector de tarjetas vacío no cuenta). Razones y reparto de papeles con el
    monitor en `docs/hyprland-modulos/usb/README.md`.
  - **El espacio libre no se sigue**: se pide (statvfs asíncrono) al abrir el menú y cuando cambia un
    montaje con él abierto, y se tira al cerrarlo. El `Gio.Menu` se rellena **en sitio**, así que el
    menú abierto se actualiza sin recrear el popover.
  - **No se usa `limitarMenuBandeja`**: recorta las etiquetas a 24 caracteres y «MIUSB · 12,5 GiB
    libres de 31,9 GiB» quedaba cortado justo por la cifra.
  - Las acciones son los mismos `usb-*.sh` de los avisos (`servicios/usb/acciones.ts`), que notifican
    ellos el resultado. «Reparar» depende de una marca que deja el monitor
    (`hypr/scripts/lib/usb-sucios.sh`); sin ella no se ofrece.
