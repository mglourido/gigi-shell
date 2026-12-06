# CLAUDE.md — Quick Settings

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). Aquí: Wi-Fi, recorte de entrada y Bluetooth.

- `modulos/ajustes-rapidos/QuickSettings.tsx` — panel grande de controles (Wi-Fi, Bluetooth, audio, pantalla). Aquí quedan Wi-Fi, el recorte de entrada y Bluetooth; **el audio** (switch-on-connect, endpoints, presets de volumen, mezcla de aplicaciones) vive en [`servicios/multimedia/CLAUDE.md`](../../servicios/multimedia/CLAUDE.md).

  **El formulario de contraseña Wi-Fi va FIJO fuera del `<For>`, no dentro de la fila.** `QsWifiMenu` lo monta entre la cabecera y la `ScrolledWindow`, gobernado por `passwordTarget` (el SSID, o `null`) vía un `<With>` **metido en su propia `<box>`**. Esa caja es obligatoria: **un `<With>` cuyo valor cambia después de construirse añade su hijo con `append`, es decir, AL FINAL de su contenedor**, no en el hueco donde está escrito (solo el valor inicial sale en orden, porque se vuelca al construir el padre). Colgado a pelo de `qs-wifi-menu`, el formulario aparecía **debajo de la lista**. Envuelto, es el único hijo de su caja y el final es su sitio (medido en una ventana de prueba: cabecera y=0, formulario y=18, lista y=108). Metido dentro del `<For>`, cada refresco de APs lo rompía por dos vías, las dos sin error: (1) `For` hace `fragment.remove(child)` + `append(child)` de **todos** los hijos en cada re-evaluación del `each` para poder reordenar, así que el `Gtk.Entry` se reparentaba y perdía foco/cursor; (2) un `notify::access-points` —que NM emite **solo** al fluctuar la señal, cada pocos segundos, sin que nadie reescanee— cambia las referencias de los AP GObjects afectados y reconstruye esa fila entera, rehaciendo el `Entry`: al re-pedir el foco por código GTK **selecciona todo el texto** (`gtk-entry-select-on-focus`), y el reordenado de la lista lo desplazaba de sitio. Fijo y construido una sola vez (solo se rehace si cambia `passwordTarget`, nunca al teclear: `passwordStr` no entra en el `each`), el campo queda quieto. El `$` del `Entry` hace `grab_focus()` + `set_position(-1)` en un idle para deshacer esa selección total inicial. Y el `Gtk.EventControllerKey` que redirige teclas al buscador **se inhibe mientras `passwordTarget` no sea `null`** (si no, escribir la contraseña filtraba la lista y el foco saltaba al buscador). El `qsView.subscribe` **limpia `passwordTarget`/`passwordStr`/`passwordError` al salir de la vista**: `QsWifiMenu` no se desmonta (solo se oculta con `visible`), así que sin eso un intento de contraseña a medias seguía en pantalla al volver a entrar (y al cerrar el panel, que resetea `qsView` a `main`).

  **El recorte de entrada de QS va con `seguirAsignacion: true`** (`utilidades/inputRegion.ts`). Cuando el panel crece (el formulario, la ficha de info de una red, un desplegable), `notify::height` de la superficie llega **antes** de que GTK reasigne los hijos a la medida nueva: el tick+idle del helper medía el contenido con la altura vieja y ya no volvía a medir. Medido en una ventana de prueba: superficie a 288 px y región aplicada `330×198` tres veces seguidas. La franja nueva de abajo se quedaba **sin entrada**: el puntero, al pasar por ella, «salía» del panel y `handlePointerLeave` lo cerraba. La opción re-mide en el `after-paint` del reloj de frames (el layout ya está hecho) y solo reaplica si la silueta cambió; sin frames no corre (0 frames pintados en reposo, medido). Es **opt-in**: el lagarto se mueve cada frame y reaplicaría la región en cada uno, deshaciendo su holgura de recorte.

  **Auditoría del `<For>` sin `id` en este panel** (mismo fallo que en la barra; ver «Escritorios» en `modulos/barra/CLAUDE.md`): las listas cuyos elementos son **GObjects** —`endpoints` (`AstalWp.Endpoint`), los tres bloques de Bluetooth (`AstalBluetooth.Device`) y los puntos de acceso wifi— son **correctas tal cual**: filtrar y ordenar conserva la referencia, y sus filas ya son reactivas vía `createBinding`. Las de **strings** (barras de señal) se indexan por valor. Las dos que sí fabrican objetos nuevos son las que salen de un sondeo: las **pastillas de pantalla** (`hyprctl monitors -j` cada 2 s) ya van con `id={m.name}` y leen `focused` del state; y la **mezcla de aplicaciones**, que estuvo sin clave **a propósito** mientras se alimentaba de un sondeo `pactl` cada 2 s —era la reconstrucción de la fila lo que re-sembraba `currentVol` desde el valor real del sistema, así que ponerle `id` habría dejado el slider sordo a los cambios hechos fuera del panel—, hoy **va con `id`** porque su fuente es AstalWp: cada fila escucha el `notify::volume` de SU stream. Con esa inversión se fueron también los dos apaños que sostenían aquello: la firma `streamsSignature` (publicar solo si algo cambió) y el congelado de 2,5 s tras tocar el slider (`spkLastInteraction`, para que la vuelta siguiente del sondeo no pisara el arrastre). **Es el patrón general de este panel**: una lista de GObjects con `id` y filas reactivas; el sondeo era lo que forzaba la excepción.

  **Cabecera y pie (issue #330).** `TextoAcotadoQs` solo enseña su tooltip cuando el texto está cortado con elipsis: se decide en `query-tooltip` (al pasar el ratón) con `get_layout().is_ellipsized()`, sin medir por adelantado; un nombre que cabe entero no lleva tooltip. Las iniciales del avatar sin foto (`ProfileAvatar`, compartido con Ajustes) ya no son un `Gtk.Label`: `componentes/TextoCentradoPorTinta` pinta el texto centrando su rectángulo de TINTA, porque un label centra la caja lógica de la fuente y las mayúsculas quedaban ~1,5 px por encima del centro (medido con Adwaita Sans 10 px negrita; ningún `yalign`/`padding` lo arreglaba con estabilidad, el desfase depende de la fuente). Clic derecho en el reloj de la cabecera: ver «Segundos en los relojes» en `modulos/calendario/CLAUDE.md`.

  **Cambiar de Quick Settings a notificaciones (o al revés) va por relevo: la salida espera a la preparación del que entra (issue #330, `estado/relevoPaneles.ts`).** Los dos se animan a la vez, por decisión del usuario. El microcorte salía de que el panel que entra hace TODO su trabajo pesado en la fase de preparación —mapear la superficie, montar la lista de notificaciones (decenas de tarjetas, con sus iconos), el primer layout y el primer pintado— en el hilo principal, y la salida del otro arrancaba en ese mismo instante: sus primeros fotogramas caían encima. Ahora la entrada registra `iniciarPreparacion()` y la suelta en `cancelPrepare()` (arranque de la entrada, cierre a medias o reapertura), y la salida va dentro de `trasPreparacion()`: un idle de prioridad alta —así da igual que el llamante cierre antes de abrir, como `alternarPanelNotificaciones`, o al revés, como `openQuickSettings`— que espera a que nadie se esté preparando, con un techo de 160 ms. El panel que se va se queda quieto esos milisegundos (con el hilo ocupado no habría podido moverse igualmente) y después salen y entran juntos. Una reapertura antes de que la salida empiece la cancela (`cancelarSalidaDiferida`). Sin otro panel de por medio el coste es un idle. La otra mitad está en `modulos/notificaciones/panel/ListaPanel.tsx`: la lista se desmonta 1 s después de ocultarse la ventana, no en el acto, porque destruir las tarjetas caía justo al final de la entrada de Quick Settings; si el panel se reabre antes, se rehace de cero como siempre (no hereda respuestas abiertas, grupos plegados ni el desplazamiento). Que «mejorara al repetir a los pocos segundos» encaja con cachés calientes (glifos y texturas en GSK, iconos en disco), que esto no toca: lo que se quita es el solape del trabajo con la animación. **No está medido con un contador de fotogramas**: la causa se dedujo del código. Si vuelve a haber tirones, mide primero qué cae dentro de la animación antes de tocar el relevo.

  **La curva cóncava que une los paneles con la barra solapa medio píxel, no uno ni cero** (`curva-con-borde` en `estilos/_base.scss`, común a Quick Settings, notificaciones y calendario). Con un píxel, la franja compartida llevaba el alfa de la lámina dos veces y se veía una línea más oscura entre la curva y el panel; lado a lado, sin solape, la costura sale más clara. Medidas y motivo en el comentario del mixin.

  **Bluetooth — el "apagado" del usuario lo borraba el propio BlueZ, y el tile mentía.** Cuatro bugs
  con la misma raíz: *nadie puede distinguir "lo encendió el usuario" de "lo encendió
  BlueZ" si no se le da tiempo al adaptador*.
  1. **`AutoEnable` (activado por defecto en `/etc/bluetooth/main.conf`) enciende el controlador él
     solo en cuanto lo encuentra — y lo hace DESPUÉS de registrar el adaptador.** Queda una ventana
     en la que el adaptador ya existe y sigue apagado, indistinguible de "el usuario lo dejó
     apagado". `resolverRestauracionBluetooth` (`bluetooth/estadoInicio.ts`) daba la restauración
     por terminada ahí mismo, solo porque el estado coincidía con el objetivo; el power-on de BlueZ
     llegaba justo después, nadie lo corregía, y `guardarEstadoSistema` lo **adoptaba como decisión
     del usuario** reescribiendo `bluetooth: true` en `system_state.json`. Resultado medido con un
     A/B: con la lógica vieja, arrancar con el BT apagado y guardado como apagado terminaba con
     `Powered: yes` **y el `false` del disco pisado a `true`** — o sea que el apagado no sobrevivía
     ni a ese arranque, y menos al siguiente. Hoy "coincide con el objetivo" **no basta** para
     cerrar: hace falta el parámetro `asentado`, que se arma con `BT_SETTLE_MS` (5 s) contados
     **desde que el adaptador aparece**, no desde que arranca AGS — es un dongle USB (RTL8761 aquí)
     y puede tardar en enumerarse, así que una gracia contada desde el shell expiraría antes de que
     BlueZ llegue a verlo (mismo razonamiento que el gate de audio de `servicios/multimedia/CLAUDE.md`). Mientras no está
     asentado no se actúa, pero la restauración **sigue viva** y corrige el encendido automático.
     **Una acción explícita del usuario cierra la restauración en el acto**
     (`finalizarRestauracionBluetooth()` desde `toggleBluetoothPower`): sin eso, encender el BT
     dentro de esos 5 s haría que la restauración se lo volviera a apagar en la cara. Un encendido
     externo *pasada* la ventana sí se adopta y se guarda, como siempre.
  2. **Pero la ventana era de UN SOLO USO, y un dongle USB no es un adaptador estable.** El punto 1
     arregla el arranque; el mismo encendido vuelve a mitad de sesión y ahí no lo corregía nadie.
     Al volver de una suspensión el kernel **reenumera el dongle** (`Bluetooth: hci0: RTL: loading
     rtl_bt/rtl8761bu_fw.bin` en el log de esta máquina, en el mismo segundo que el `PM: suspend
     exit`), BlueZ lo registra **como si acabara de aparecer** y su `AutoEnable` lo enciende otra
     vez — solo que con `restauracionBluetoothCompletada` ya en `true`, así que
     `registrarEstadoBluetoothConfirmado` lo adoptaba como decisión del usuario y
     `guardarEstadoSistemaAhora` reescribía `bluetooth: true`. En la sesión siguiente ya no quedaba
     nada que restaurar: **el apagado no sobrevivía a una suspensión**, que es lo que se veía como
     "casi siempre lo apago y vuelve encendido". Hoy **la ventana se REABRE** con
     `reabrirVentanaRestauracion` (puro, con test) en las dos rutas que hacen falta y que no se
     cubren entre sí: (a) cuando el adaptador pasa de **ausente a presente** — se sigue con
     `habiaAdaptadorBluetooth`, y por eso `adapter-removed` también está conectado a
     `sincronizarEstadoBluetooth`: es lo único que baja esa bandera si el adaptador desaparece **ya
     apagado**, porque entonces `is-powered` no cambia y no se emite; y (b) al recibir
     `PrepareForSleep(false)` de logind, porque si el kernel recupera el dongle con `reset_resume`
     el objeto de BlueZ **nunca desaparece** y no hay alta que observar, pero el controlador sí ha
     pasado por un reinicio; y (c) al entrar el adaptador en **`PowerState: off-blocked`**, o sea un
     bloqueo de rfkill, que tampoco da de baja el objeto. Con reenumeración se solapan y la segunda
     reapertura es idempotente.
     **(c) es además el único reproductor sin privilegios, y con él está medido el A/B**: con
     `bluetooth: false` en disco, el BT apagado y la restauración ya cerrada, `rfkill block
     bluetooth` + `rfkill unblock bluetooth` terminaba en `Powered: yes` **y el fichero reescrito a
     `true`**; con el arreglo, la traza de `dbus-monitor` sobre `/org/bluez/hci0` enseña la
     secuencia completa — `off-blocked` → `off-enabling` → `on` (**lo enciende BlueZ**) →
     `on-disabling` → `off` (**lo corrige AGS**) — y el disco se queda en `false`. Se engancha a
     `off-blocked` y **no** al encendido posterior porque es lo único que distingue ese encendido de
     uno pedido a mano con `bluetoothctl` o blueman, que **sí** se adoptan: pelearse con ellos sería
     peor que el bug. `on-disabling`/`off-enabling`, por los que pasa cualquier apagado o encendido
     normal, se ignoran a propósito. De paso, `objetivoBluetoothInicial` (congelado en el arranque) y
     `ultimoEstadoBluetoothConfirmado` (el que se guardaba) se **fundieron en `intencionBluetooth`**:
     eran dos nombres de la misma cosa y en cuanto la ventana se reabre a mitad de sesión discrepan
     — la ventana nueva habría restaurado el valor del arranque en vez del último que pidió el
     usuario.
  3. **El tile tenía dos fuentes de verdad para el mismo hecho.** El CSS salía de
     `createComputed(() => btSupported() && btPowered())` sobre un `createBinding(bt, "isPowered")`,
     y el texto de un `createState` que escribía `syncBtInfo`. Los dos cuelgan de
     `notify::is-powered`, pero son **handlers distintos** y GObject los invoca en orden de
     conexión: `syncBtInfo` se conecta al construir el componente y el del binding al renderizar,
     o sea después — el CSS iba un handler por detrás y los dos se contradecían (medido:
     `CSS=ACTIVE` con `TEXTO="Desactivado"`). Ahora `getBluetoothTileInfo` devuelve también
     **`active`**, y el icono, el texto y el CSS salen del **mismo objeto y del mismo setter**:
     contradecirse es imposible por construcción (hay test). De paso se fue `btDevices`, que era
     código muerto. Y se escucha **`notify::is-connected`**: conectar unos cascos **ya emparejados**
     no cambia la lista, así que `notify::devices` no salta y el tile se quedaba en "Desconectado"
     con los cascos puestos.
     **Queda una asimetría que no cierra sola: el tile es una FOTO y el interruptor del submenú es
     un `createBinding`.** Una foto que se pierda una emisión miente el resto de la sesión; un
     binding relee la propiedad y se recompone. Eso es exactamente el segundo síntoma reportado —el
     texto en "Desactivado" con el interruptor encendido, o sea las dos lecturas del *mismo*
     `bt.isPowered` contradiciéndose— y por eso `syncBtInfo` (y el `btSupported` del submenú) se
     **resiembran al abrir Quick Settings**, igual que ya hacía el tile de red. No sustituye a las
     señales, las cubre: **no se ha aislado qué emisión concreta se pierde** (el ciclo
     quitar/poner adaptador de AstalBluetooth acaba siempre en un `sync()` que debería notificar),
     así que se ataca la clase entera en vez de un caso. Si vuelve a aparecer el síntoma **con el
     panel ya abierto**, ahí sí hay que buscar la emisión.
  4. **Entrar en el menú Bluetooth dejaba el BT «Desactivado» (y un instante «no compatible»), con
     `No se pudo iniciar el escaneo Bluetooth: …org.bluez.Error.InProgress` en el log.** No era un
     fallo del menú sino del dongle (RTL8761BU, `usb:v1D6Bp0246`): **a veces se cuelga en el
     primer comando HCI del escaneo** (`hciN: command 0x2005 tx timeout`, también `0x0401` con
     inquiry BR/EDR) y `btusb` lo reinicia por USB; vuelve como `hciN+1`. Es intermitente porque
     el cuelgue lo es, y se reproduce sin el shell con `bluetoothctl --timeout 4 scan on`
     (salió a la primera, con el mismo `Failed to start discovery: org.bluez.Error.InProgress`).
     **InProgress ahí NO significa «ya está escaneando»**: es la respuesta genérica de BlueZ
     (`btd_error_busy`) cuando el kernel no arranca el descubrimiento; llegó 2 ms después del
     timeout del kernel. Dos fallos silenciosos del shell lo convertían en el síntoma:
     - **El «apagado» lo decidía el shell.** Al reiniciarse el dongle, BlueZ emite `Powered: false`
       **con el adaptador aún registrado y `PowerState` todavía `on`**, y ~6 ms después
       `InterfacesRemoved` (medido con `dbus-monitor --system "sender='org.bluez'"`).
       `registrarEstadoBluetoothConfirmado` lo adoptaba como intención del usuario y guardaba
       `bluetooth: false`; al reaparecer el dongle, la restauración reabierta (punto 2) apagaba el
       BT que `AutoEnable` acababa de encender (traza: `off-enabling` → `on` → `on-disabling` →
       `off`). Reproducido dos veces con el shell vivo: `system_state.json` pasó a `false` sin
       tocar nada. Ahora un `Powered: false` solo se adopta si BlueZ confirma el apagado leyendo
       `PowerState` (`apagadoConfirmado` en `servicios/bluetooth/estadoAdaptador.ts`, con test):
       un apagado real (bluetoothctl, blueman, el shell) deja `off`; una baja deja `on` o el objeto
       ya no existe. Ningún error del escaneo toca `btSupported`/`btPowered`: salen solo de
       AstalBluetooth (el «no compatible» era el adaptador dado de baja de verdad unos segundos).
     - **Una instancia del menú por monitor y una sola conexión al bus**: cada instancia llamaba a
       `start_discovery()` y BlueZ, que admite un descubrimiento por cliente, contestaba
       InProgress a todas menos a la primera. El escaneo tiene ahora **un único dueño**,
       `servicios/bluetooth/descubrimiento.ts` (estado compartido `escaneandoBt`/`volcandoCacheBt`,
       un vigilante, un reintento); las instancias solo `pedir`/`soltar`. InProgress se toma por
       «ya en marcha» **solo si además `discovering` es verdadero**. Las llamadas van **asíncronas**
       por D-Bus: `adapter.start_discovery()` de Astal es síncrono y con el controlador colgado
       bloqueaba el hilo principal los ~2 s del timeout HCI.
     - **Tras un fallo del escaneo, el automático se pausa hasta una acción del usuario** (entrar
       en la vista o refrescar, `rearmarDescubrimiento`). Sin eso, con el BT ya conservado
       encendido, el menú abierto volvía a escanear en cuanto reaparecía el dongle y podía
       reiniciarlo en bucle.
     **Trampa de la ruta D-Bus:** `adaptador.object_path` devuelve `undefined` en GJS aunque la propiedad `object-path` exista y sea legible (medido con AstalBluetooth). Con él `StartDiscovery` fallaba al instante con «Expected type string for argument 'object_path'» y la lectura de `PowerState` se daba por una baja, así que tampoco se guardaba un apagado hecho a mano. Se lee con `rutaAdaptador()` (`servicios/bluetooth/descubrimiento.ts`, `get_property` con un `GObject.Value`); no uses `.object_path`.

  **Wi-Fi: las barras de señal del menú y el velocímetro (issue #340).** Dos fallos de foto, sin error visible:
  1. **El `each` de un `<For>` tiene que ser un accessor.** Las barras de cada fila del menú iban con `each={() => wifiSignalBarClasses(ap.strength)}`: `For` lo evalúa dentro de un `createEffect`, pero `ap.strength` es una propiedad GObject y no se rastrea, así que la fila se quedaba con la intensidad del momento en que se creó —sin barras si nació con el AP recién visto— mientras el tile, que lee `estadoWifi`, sí la seguía. Hoy cada fila sale de un `createComputed` sobre `createBinding(ap, "strength")`, y **la fila conectada lee la misma fuente que el tile** (`servicios/red/estadoWifi.ts`, libnm directo), independiente del icono de la barra. Además, con varios AP de la misma red (bandas, malla) el comparador devolvía −1 para los dos y la fila podía quedarse con un BSSID débil: `puntosAccesoVisibles` (`listaWifi.ts`, con test) elige el AP activo y, si no está, el más fuerte.
  2. **El velocímetro descartaba toda interfaz con «lo» en el nombre** (`includes("lo")`), o sea también `wlo1`, la Wi-Fi integrada de muchos portátiles Intel: con esa interfaz el contador no veía el tráfico Wi-Fi. Hoy `sumarBytesInterfaces` (`servicios/red/velocidadRed.ts`, con test) excluye solo `lo` exacto y una interfaz que desaparece entre muestras da 0, no una velocidad negativa. Se lee `/proc/net/dev` con `GLib.file_get_contents` en vez de lanzar `bash -c cat` cada segundo. El tile y la fila conectada pintan el **mismo** estado `netSpeed`; en el tile el subtítulo se acorta con elipsis, así que con cifras largas la parte de subida puede quedar oculta y parecer parada (el tooltip la enseña entera).

  **Sección de red: Wi-Fi y Ethernet, y textos en lugar de lista (issue #330).** Las conexiones por cable salen de `servicios/red/estadoEthernet.ts` (libnm directo, como `estadoWifi`): **`network.wired` de AstalNetwork es UN solo dispositivo** y no dice si el equipo tiene más puertos, que es justo lo que decide el diseño. Cuenta los dispositivos `NM.DeviceType.ETHERNET` reales (los veth de contenedores tienen tipo propio y no cuentan) y lista los `ACTIVATED`. Casos: sin dispositivo Wi-Fi, con **un** puerto, una frase en blanco con la red («Conectado por Ethernet a …»); con **varios**, una píldora por conexión (`componentes/FilaEthernetQs.tsx`: glifo de cable, sin barras de señal ni candado, no es botón); sin Wi-Fi ni Ethernet, el texto de compatibilidad; con la red de NM apagada, «La red está desactivada». Con Wi-Fi, las conexiones Ethernet activas van **arriba de la lista, antes de la Wi-Fi conectada**, y con la radio apagada sale «El Wi-Fi está desactivado» (la lista de AP se vacía a propósito). En Bluetooth, con el adaptador apagado se ocultan las tres listas y sale «El Bluetooth está desactivado»: antes la lista vacía decía «No se encontraron dispositivos». Todos esos textos son `componentes/AvisoListaQs.tsx`, que **envuelve** en vez de cortarse con elipsis (con `TextoAcotadoQs` la frase del cable salía cortada).

  **Los deslizadores de audio (aparatos y apps: `.qs-audio-item` y `.qs-audio-app-item`) comparten el mixin `deslizador-qs` de `estilos/_ajustes-rapidos.scss`**: pista de 4 px y tirador circular de 10 px con un halo (`box-shadow`, no cambio de tamaño) al pasar el ratón y al arrastrar; el margen negativo del tirador (-3 px) evita que la fila crezca. La regla general de `scale.qs-slider` lo oculta (`opacity: 0`), así que el tirador va dentro del mixin, más específico. **El tema da a todo `scale` `padding: 12px` (24 px de hueco muerto por fila, medido con `measure()`: 30 px de escala para una pista de 6)**; `scale.qs-slider` lo compensaba con un margen negativo, pero en estas filas el mixin lo quita de raíz (`padding: 0`), y con el botón de silencio sin el alto mínimo del tema la pastilla de aparato pasa de 76 a 66 px. Texto e iconos de esas filas, 2 px mayores (nombre 12, subtítulo 10, icono 14, porcentaje 11); **el nombre de las apps va a 11 px** (el usuario probó 12 y 9; 11 es lo que dejó). **La fila de app es ~40 % más baja de aire (relleno 3 px arriba y abajo, 6 px entre el nombre y la barra), a petición del usuario.** **El icono y el nombre de la app bajan 3 px con `transform: translateY(3px)` (`.qs-audio-app-nombre`), no con un margen: el `transform` no entra en el layout y no mueve el porcentaje ni la barra.** **La sección Pantalla (brillo y luz nocturna) usa el mismo mixin `deslizador-qs`** (`.qs-display-panel scale.qs-slider`): pista de 4 px, tirador circular con halo, sin el relleno de 12 px del tema; la temperatura lleva en la pista un degradado FIJO de calor a frío (1500 K rojo anaranjado → ámbar → gris cálido → azul 6000 K, tonos apagados para que no brille, que no depende del acento del fondo; sin pasar por morado) y su relleno va transparente. **La marca del 100 % del volumen (aparatos, micrófono y apps) y la del brillo se dibujan con `conMarcaEnPista`**, ENCIMA del relleno; el degradado de la pista que se usaba antes quedaba tapado en cuanto el valor pasaba de 100. **Y el slider de brillo lleva una raya donde empieza la atenuación por software** (`conMarcaEnPista(escala, DIM_FLOOR)`, un `Gtk.Overlay` con un `DrawingArea` que no recibe el ratón): va ENCIMA del relleno porque una marca en el degradado de la pista queda tapada en cuanto el valor la pasa, y la del brillo casi siempre está por debajo. Cae donde estaría el centro del tirador (recorre el ancho menos su diámetro, 10 px). **Bluetooth: las entradas llevan relleno y borde propios** (`.qs-bluetooth-menu .qs-wifi-item`: sobre el fondo casi negro del panel la píldora normal no se veía y solo destacaba la que tenía el ratón; `.qs-wifi-item` lo comparten Wi-Fi y la mezcla de apps, por eso se acota), y **«Otros dispositivos (MAC)» es un botón a todo el ancho** (`.qs-bt-otros`) con el número de dispositivos en una cápsula y el chevron a la derecha. **Silenciado = clase `silenciado` en el `scale`** (aparato con `ep.mute` y app con `stream.mute`, conmutadas desde `notify::mute`). **Las apps se pueden silenciar**: botón de silencio a la izquierda de la barra (mismo mixin `boton-silencio` que las pastillas de aparato) y **clic derecho en toda la fila**; el mute no se guarda en los presets (solo el volumen). **La mezcla de apps solo lista apps que suenan** (streams vivos de AstalWp): antes había filas «en silencio» (apps con cliente de Pulse y sin stream) que exigían `pactl -f json list clients`, un refcount y enganches a Hyprland y AstalWp; se quitó todo, y una app aparece al empezar a sonar y desaparece al dejar de hacerlo. Hoy la mezcla no lanza ningún subproceso: relleno en azul oscuro fijo `#1f4585`, sin brillo. **En GTK4 el relleno de un `Gtk.Scale` es el nodo `highlight`, no `progress`**: las reglas `scale.qs-slider … progress` heredadas (morado del micrófono, naranja amplificado…) no se aplican nunca, y por eso el azul oscuro no se veía hasta moverlo a `highlight`. `makeScale` añade y quita solo `amplificado` (no reasigna `cssClasses`), porque si no borraría `silenciado`. El campo de edición del porcentaje usa el mismo tamaño, fuente y color que el número y va centrado (`centrado` en `InlineEditableValue`). **Las casillas de Pantalla (brillo y temperatura) son `InlineEditableValue`**, como las de audio, y comparten el mixin `casilla-porcentaje`: antes eran un botón y un `Gtk.Entry` sueltos con `visible` alternado, y al pasar a editar el campo medía distinto que el número (el `Gtk.Stack` homogéneo de `InlineEditableValue` les da el mismo ancho y alto; el ancho mínimo es 28 px en brillo y 40 en la temperatura, que lleva «K»). La casilla del porcentaje (`InlineEditableValue`) tiene esquinas de 4 px y 6 px de relleno lateral (7 se veía demasiado ancha), con anchos mínimos de 28 px en aparatos y 24 en apps. Para probar CSS de GTK en `gjs`: cada declaración necesita su `;` final (sin él el parser avisa y descarta la regla) y el proveedor debe añadirse **antes** de crear el widget.
  **Las listas de sección crecen con su contenido (`componentes/ListaDesplazableQs.tsx`).** Era la causa común de «las cosas se quedan cortadas»: Wi-Fi, Bluetooth y audio ponían cada uno su `Gtk.ScrolledWindow` sin `propagateNaturalHeight`, y un visor así mide **solo** su `min-height` de CSS (180 px en `.qs-wifi-list-scroll`) por mucho sitio que haya: la última píldora salía partida, la ficha de info de una red se abría fuera de la vista y las filas de audio (cuatro deslizadores) no cabían ni una. Ahora propagan el alto natural hasta `ALTO_MAXIMO_LISTA` (360 px) y solo ahí desplazan; los 180 px quedan como suelo. Medido con `measure()` en GTK 4: 1, 3, 6 y 12 filas de 40 px → 180, 180, 240 y 360. Una lista nueva de QS usa este componente, no su propia `ScrolledWindow`. El panel cambia de alto al llegar redes; el recorte de entrada ya lo sigue (`seguirAsignacion`).
