# CLAUDE.md — Orion (el lanzador)

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). Aquí: secciones, búsqueda, lanzamiento anclado, desinstalar y Temas.

- `modulos/orion/` — **the Orion launcher**. Bottom-slide panel with tabs, search, and sections. Toggle: `SUPER+ALT+Space`. `state.ts` holds its `SectionId` union and reactive state; `components/sections/` holds each section; `search/` is the fuzzy-search engine; `ProfileManager.ts` persists sessions.
  **Todo lanzamiento de app pasa por `data/launch.ts` (`launchApp`), no por `sh -c` a pelo.** Los
  cuatro sitios que abren apps (Apps, Inicio, buscador y el panel derecho, que reciben el `launch`
  como closure) hacían cada uno su propio `execAsync(["sh","-c",exec])`, y por eso las apps abiertas
  desde Orion aparecían en el escritorio donde estuvieras al terminar de cargar y no en el que las
  lanzaste — al revés que rofi, que sí ancla desde hace tiempo. `launchApp` delega en
  `hypr/scripts/lanzar-anclado.py`, que lanza con `hyprctl dispatch exec [workspace N silent] …`
  —la ventana **nace** en su escritorio, no se mueve después— y además observa el socket de eventos
  de Hyprland con el motor compartido `hypr/scripts/anclaje.py` (el mismo de `rofi-launch.py`:
  identidad por la primera ventana nueva, 15 s de observación, rama `urgent` para single-instance).
  La regla cubre **solo la primera ventana** (medido), así que el observador sigue siendo la red de
  los splash y los multiventana. Detalle en `docs/hyprland-modulos/ventanas/anclaje.md`.
  **`lanzar-anclado.py` puede no lanzar**: si el comando toca algo marcado por el antivirus, pregunta
  antes con un diálogo de rofi (`hypr/scripts/amenazas.py`), también en «Ejecutar como root». Abrir
  algo desde Orion por otro camino se salta ese aviso.
  **El panel derecho (`components/shell/RightPanel.tsx`) puede DESINSTALAR la app**, además de
  abrirla, editar su config y fijarla. Lo que decide y ejecuta es
  `hypr/scripts/desinstalar-app.sh` (pacman/AUR, Flatpak, Steam o borrado de ficheros, con `pkexec`
  para el diálogo gráfico de contraseña); aquí solo hay E/S (`data/uninstall.ts`) y la lectura del
  desenlace (`data/uninstall.parse.ts`, **puro y con test**). Detalle del script en `docs/hyprland-modulos/almacenamiento/desinstalar-app.md`.
  - **Se confirma UNA vez, nunca dos.** Cuando hay diálogo de contraseña de polkit, ese diálogo es la
    confirmación (no se puede saltar) y no se pregunta antes. Cuando no lo hay —Flatpak de usuario,
    borrado manual dentro de `$HOME`, o una regla de polkit que concede sin contraseña— el clic
    borraba sin más, así que `desinstalarApp` llama antes al verbo `detectar` del script, lee su
    `confirmar` (`interpretarDeteccion`, fail-safe: lo que no se entiende pregunta) y enseña la
    tarjeta de `modulos/confirmacion/` (la de la cuenta atrás). Rechazarla vuelve como `cancelado` y
    Orion se repone tal cual. **La tarjeta se pide DESPUÉS de `esperarOrionOculto()`**: también es
    OVERLAY con teclado exclusivo; la detección sí corre en paralelo con la animación de salida.
  - **`desinstalar()` APARTA ORION ANTES DE LANZAR NADA, y no es cortesía.** El diálogo de polkit es
    una ventana normal y Orion es una layer-shell **`OVERLAY`**, capa que va por encima de todas las
    ventanas normales por definición del protocolo (y con keymode `ON_DEMAND`, peleando además por el
    teclado): con Orion en pantalla el diálogo salía **debajo** y había que cerrarlo a mano para
    escribir. Cerrarlo antes **no basta** — la salida son ~280 ms de animación más un par de frames
    hasta que la superficie se desmapea —, así que `esperarOrionOculto()` (`data/uninstall.ts`)
    **sondea el estado real de la ventana** (`app.get_windows()`, nombre `orion` + `visible`) en vez
    de dormir una constante copiada de `Orion.tsx`, que se desincronizaría en silencio en cuanto
    alguien la retocara. Techo de ~1 s: si la animación se atasca se sigue adelante, porque lo peor
    que pasa entonces es el comportamiento de antes.
  - **Se aparta con `suspenderPanel()`, NO con `hidePanel()`, y al terminar vuelve donde estaba.**
    Cerrar de verdad es una salida: `finalizarCierrePanel` vacía búsqueda, resultados y panel
    derecho, y la sección regresa a Inicio salvo que el usuario tenga `orionRecordarUltimaSeccion`.
    Correcto cuando cierras tú, **incorrecto cuando Orion se aparta por obligación** — ahí nadie
    pidió salir de ningún sitio. `suspenderPanel()` guarda una foto (sección, origen, consulta,
    resultados, ficha del panel derecho), cierra **sin** `recordarSeccionAlCerrar()` —apuntar la
    sección aquí ensuciaría el "volver a la última" de la próxima apertura de verdad— y
    `finalizarCierrePanel` **corta al principio mientras haya foto**, que es lo que salta la
    limpieza. Tres reglas que no se deducen del código:
    1. **Si el usuario reabre Orion por su cuenta mientras tanto, la foto se descarta sin tocar
       nada**: lo que él acaba de hacer manda sobre lo que había.
    2. **La ficha del panel derecho solo se suelta con `soltarApp`** (tras un `ok`): reponer una app
       recién desinstalada dejaría una ficha fantasma con un «Abrir» que no abre nada. Y si había una
       búsqueda escrita, **se repite la consulta** en vez de reponer los resultados congelados — con
       el catálogo ya invalidado devuelve la lista sin ella, el mismo fantasma que evita
       `data/catalogo.ts` en la rejilla. Tras `cancelado`/`error` se repone todo tal cual.
    3. **`externo` llama a `descartarSuspension()`, no se limita a no reanudar.** Una foto olvidada
       deja `finalizarCierrePanel` cortocircuitado **para siempre** y Orion no volvería a limpiar su
       estado en ningún cierre posterior. `descartarSuspension()` la tira y aplica la limpieza que se
       había saltado, porque a esas alturas sí es un cierre normal.
  - **El fail-safe es al revés que el resto del shell**: `interpretarSalida` trata como `error` todo
    lo que no sea una palabra conocida (`ok`/`externo`/`cancelado`). Dar por buena una salida que no
    se entiende borraría el favorito de una app que quizá sigue instalada. **`externo` (Steam) no
    puede colapsarse a `ok`**: ahí no se ha desinstalado nada todavía —lo decide el usuario en la
    ventana de Steam y no vamos a enterarnos—, así que ni se toca el favorito ni se repone Orion,
    que taparía justo ese diálogo.
  - **El script es el único que notifica el resultado** (`pkexec` tarda lo que tarde el usuario en
    teclear, y para entonces Orion lleva rato cerrado). La excepción es "falta el script": ahí
    notifica AGS, porque si no el usuario se queda mirando un escritorio donde no ha pasado nada.
  - **`AppContextItem` lleva `desktopFile`** porque `pacman -Qoq` sobre el `.desktop` identifica el
    paquete mucho mejor que sobre el binario: un `Exec` con `sh -c`/`env` resuelve al intérprete. Lo
    rellenan los cuatro sitios que abren el panel; los favoritos lo resuelven con
    `Gio.DesktopAppInfo.new(id)` porque guardan el id, no la ruta.
  - **Un favorito lanza el `Exec` de su `.desktop`** (`comandoDeFavorito`, `data/appResolver.ts`), al
    pulsarlo y al abrir su ficha; lo guardado en `favorites.json` es solo la reserva si ya no hay
    `.desktop`. El guardado fue un día solo el nombre del binario, y un Flatpak se lanzaba como
    `flatpak` a secas y «Desinstalar» sobre un juego de Steam apuntaba a Steam: **no volver a
    reducir un `Exec` a su primera palabra** para lanzar, ejecutar como root o desinstalar.
  - **`data/catalogo.ts` existe porque había hasta CUATRO cachés de `.desktop` que no caducaban**:
    `_appCache` en `AppsSection.tsx`, `_cache` en `search/handlers/apps.ts`, `_iconCache` en
    `favoritosFlow.tsx` y (esta sin cachear siquiera) el escaneo de `appResolver.findInGioApps`. Se
    poblaron pensando en un catálogo que solo cambia entre sesiones, cosa que dejó de ser cierta al
    poder desinstalar: sin invalidarlas, la app recién borrada seguía en la rejilla y en la búsqueda
    hasta reiniciar el shell y, al pulsarla, no se abría nada **sin dar ningún error**. Es solo el
    punto de encuentro (y no importa GTK a propósito): así `RightPanel` avisa sin depender de la
    sección ni del buscador, que es lo que habría creado un ciclo de imports entre los tres.
    **`data/appsInfo.ts` es la caché compartida de la lista CRUDA de `Gio.AppInfo.get_all()`** (con
    su propio invalidador registrado aquí): los cuatro sitios de arriba la consumen en vez de
    escanear cada uno por su cuenta, y cada uno sigue quedándose con su propia transformación
    derivada (tiles de `AppEntry`, filas puntuadas, mapa de iconos) porque esas sí son distintas
    entre consumidores. La sección **no fuerza su carga perezosa** al invalidar: repintar una
    sección que el usuario aún no ha abierto pagaría el parseo
    de los ~161 `.desktop` para nada. Un consumidor nuevo del catálogo debe registrarse aquí.
  - **Quien avisa de una INSTALACIÓN es el `Gio.AppInfoMonitor` de `appsInfo.ts`, y sin él el único
    disparador era desinstalar**: o sea, el único cambio de catálogo que Orion provoca él mismo.
    Una app instalada por fuera (pacman, Flatpak, un `.desktop` en
    `~/.local/share/applications/`) no aparecía en la rejilla ni en la búsqueda hasta reiniciar el
    shell, **sin dar ningún error**. Y el monitor tiene una trampa propia, medida con un gjs suelto
    en esta máquina: **`Gio.AppInfoMonitor.get()` creado ANTES del primer `Gio.AppInfo.get_all()`
    no emite nunca** — GLib no vigila los directorios de `.desktop` hasta que alguien los ha
    escaneado una vez. Instalar, modificar y borrar un `.desktop` dio **0 señales** con ese orden y
    **5** con el `get_all()` primero; no falla, se conecta bien y simplemente no llega nada. Por eso
    se arma dentro de `getAppInfos()`, justo después de poblar la caché, y por eso tras invalidar se
    vuelve a llamar a `getAppInfos()` (los consumidores son perezosos: la rejilla no relee si su
    sección nunca se abrió, y ese escaneo es lo que mantiene viva la vigilancia). Los otros dos
    detalles tampoco son adorno: la referencia al monitor vive en el módulo porque sin guardarla
    **se la lleva el GC** y la señal deja de llegar en silencio, y hay rebote de 600 ms porque la
    señal llega en ráfaga (dos avisos por escritura en la prueba).
  - **«Desinstalar» va la última y separada por `.rp-action-sep`, sin rojo en reposo**: es la única
    acción del panel sin vuelta atrás y quedaba a un píxel de «Fijar en inicio», que es trivial y
    reversible. El rojo entra al apuntarla — teñirla siempre convertiría el panel en una alarma
    permanente y, a fuerza de verla, dejaría de significar nada.
  - Tras un `ok` se quita el favorito si lo había: `appResolver` no lo salvaría (buscaría una
    variante del binario y ya no hay ninguna) y quedaría un tile que no abre nada.

  **El fondo del botón activo del índice (`components/shell/SectionIndex.tsx`) no se pintaba al
  abrir Orion, y la culpa es de que `compute_bounds()` NO FALLA sobre un widget sin asignar.** Ese
  fondo no es un `background` del botón —`.section-index-btn.active` lo tiene `transparent` a
  propósito— sino una caja aparte (`.section-index-indicator`) que se desliza por un `Gtk.Overlay`
  con `get-child-position`, o sea que su posición y su tamaño los pone este código a mano. La
  medición devolvía `[true, {origin: -8,-3, size: 16x6}]` **con el botón todavía sin asignar**
  (medido; su `get_width()` era 0 y el de la fila también): la caja CSS a secas, borde y relleno.
  Así que un `if (!valido || width <= 0) return null` da la geometría falsa por buena y el indicador
  se asignaba a **16x6 px en un origen negativo** — no desaparecía, se encogía a una astilla
  invisible, que es justo por qué parecía intermitente y no roto. **Lo único que dice si el widget
  está asignado es `get_width()/get_height()`**, y es la guarda que lleva `medir()` ahora.
  - **Pasaba sobre todo la PRIMERA vez de la sesión** porque a partir de la segunda apertura la
    asignación anterior sigue puesta (la ventana alterna `visible`, no se reconstruye) y la medida
    sale buena en el mismo `map`. Medido: primera apertura, un frame sin geometría y el indicador
    colocado en el tick siguiente; aperturas 2..N, colocado ya en el `map`.
  - De ahí las dos piezas que lo sostienen: `esperarGeometria()` **reintenta por frame**
    (`add_tick_callback`, techo de 90 frames visibles) en vez de rendirse en un único `idle_add`, y
    el `map` recoloca **sin animar**, que además cubre la sección cambiada mientras Orion estaba
    oculto — `preparePanelOpen()` corre ANTES de volver a mostrar la ventana, así que el `subscribe`
    de `activeSection` llegaba con el widget desmapeado y animaba sobre una medida no fiable,
    dejando el fondo bajo el botón anterior.
  - **El deslizamiento interpola los DOS bordes de la asignación** (tick callback por tiempo
    transcurrido, desde donde se ve el indicador en ese momento), **no un `transform` CSS.** Antes
    era `translateX() scaleX()` con `transform-origin` a la derecha al ir hacia la izquierda, y
    escalar desde el borde derecho solo cuadra si los dos botones miden igual: de «Temas» a
    «Aplicaciones» el indicador arrancaba ~40 px fuera de sitio y parecía salir de un extremo.
    Encima recargaba un `CssProvider` con un `@keyframes` nuevo por cambio y esperaba 32 ms.
  - **Temas no rehace su rejilla en cada `map`**: lo hacía siempre (41 botones y sus miniaturas
    releídas del disco) en el mismo frame en que arranca el indicador, y eso eran los tirones al
    entrar. Ahora solo si cambia `firmaRejilla()` (config, ficheros, franja vigente, modo edición)
    o si la carpeta avisó estando oculta; si no, basta `syncHighlight()`. Lo que cambie lo que
    pinta la rejilla tiene que entrar en esa firma, o no se verá hasta el siguiente cambio.

  **La franja de Inicio (`components/sections/home/franjaInicio.tsx`) va en dos pisos**, fuera del
  viewport como las métricas: arriba **Sonando** y **Jugando ahora** (tarjetas separadas, el piso solo
  existe si hay reproductor o juego; **Jugando ahora** sola ocupa el ancho entero, pero **Sonando**
  nunca pasa de la mitad: si va sola, la otra mitad es un `hueco` vacío reservado) y abajo **Tema
  actual** + el carrusel (**Notificaciones**, **Reciente** y **Abiertas**, según los datos disponibles).
  - **Todo tiene TAMAÑO FIJO, y no es estética.** Las filas son homogéneas (cada mitad pide el
    natural de la más ancha) y una `Gtk.Picture` pide de natural el tamaño de su textura aunque tenga
    `set_size_request`: sin las cajas fijas, un nombre de fondo largo ensanchaba y alargaba la layer
    entera de Orion, que **no vuelve a encogerse sola**, y un piso con una fila de más le quitaba
    píxeles al otro y lo cortaba por abajo. Las etiquetas de ahí se recortan con elipsis por defecto.
  - **El alto es estado (`alturaFranjaInicio`) y `NavSections` lo resta del viewport de Inicio**: al
    aparecer el piso de arriba crece la franja y encogen las apps favoritas, pero la layer mide lo
    mismo.
  - **La caja fija es una subclase de `Gtk.Box` sin layout manager y SIN `vfunc_dispose`.** Los dos
    intentos anteriores fallaron, y los dos están medidos: con `vfunc_dispose` en JS, el GC tenía que
    ejecutarlo al finalizar las cartas que se rehacen (GJS lo bloquea: "Attempting to run a JS
    callback during garbage collection"); con `Gtk.CustomLayout` y la medida en JS, **GJS aborta el
    proceso** al abrir Orion (aserción de `CairoContext` en `cwrapper.h`; el core dump tiene el marco
    dentro de `gtk_layout_manager_measure`). No uses `Gtk.CustomLayout` desde JS.
  - El **historial** (`data/historial.ts`, lógica pura con test en `historial.modelo.ts`, en
    `~/.local/share/orion/historial.json`) solo apunta lo que se HIZO: `launchApp` cuando recibe la
    identidad de la app, `addFavorite` y el clic en un atajo de los resultados — una búsqueda que no
    acaba en nada no deja rastro.
  - **Jugando ahora** sale del registro de `servicios/juegos/` sin llamar a
    `iniciarRegistroJuegos()` (ya lo arranca `gamingState` a los 4 s), y la duración es la edad del
    proceso (vía `servicios/aplicaciones/procfs.ts`), de modo que sobrevive a reiniciar el shell.
    Las tarjetas usan `servicios/ventanas/acciones.ts` para enfocar y deciden en Orion cuándo cerrarlo.
    **Sonando** sale del servicio MPRIS compartido y se muestra
    también en pausa: ocultarlo al pausar lo haría desaparecer bajo el cursor.
  - **Sonando (issue #330) es carátula + UNA columna**: cabecera (estado · app · dónde suena, y
    ‹1/N› a la derecha), título, artista, progreso y, debajo, controles con el volumen en la misma
    fila. Antes iba texto a la izquierda y controles a la derecha, y con la tarjeta a todo el ancho
    quedaba un hueco enorme en medio. El piso de arriba mide 96 px por esa columna (~81 px); la
    caja del piso **recorta** lo que sobresalga, así que si se añade una fila hay que subir
    `ALTO_PISO_AHORA`. El deslizador de volumen **rellena el hueco que dejan los controles** (mínimo
    50 px): la tarjeta nunca pasa de la mitad (≈212 px de columna), así que no se va lejos de ellos.
  - **El ancho de Orion es fijo (660 px de panel; la layer mide 1150 con reservas y curvas) y las
    métricas de `estadisticasSistema.tsx` se ADAPTAN a él.** `ContenedorTarjetaMetrica` mide 0 de
    ancho mínimo y natural: con los 120 px fijos de antes, cada GPU que aparecía acercaba la fila al
    límite y la layer, que no vuelve a encogerse sola, podía ensancharse. Las tarjetas visibles se
    reparten el ancho; las ocultas (GPU suspendida o inexistente) no cuentan.
  - **«Jugando ahora» pasa de un juego a otro con la rueda** del ratón (y el chip pasa de «+N» a
    «i/N»). La selección es por **dirección de ventana**, no por índice, y se limpia al abrir Orion
    y al cambiar el foco: el juego en foco manda sobre lo que se eligiera antes.
  - **El volumen por app vive en `home/volumenApp.ts` y lo comparten «Sonando» y «Jugando ahora»**
    (`crearVolumenApp(filtrar)`: fila persistente que conserva su sitio con opacidad 0 cuando no hay
    stream), con una **raya en el 100 %** dibujada ENCIMA del relleno (`conMarcaEnPista`, de `ajustes-rapidos/componentes/`, un `Gtk.Overlay` con un `DrawingArea` que no recibe el ratón; ni un `add_mark`, que se dibuja debajo de la pista, ni el degradado de la pista, que el relleno tapa en cuanto el volumen pasa del 100 %) y un globo con el número del porcentaje mientras se mueve (un `Gtk.Popover` con la clase `titulo-barra`, que reutiliza el estilo de los títulos de la barra; se esconde 700 ms tras el último cambio). El icono del volumen va centrado por la tinta (`TextoCentradoPorTinta`, que admite cambiar `texto`), porque un `Gtk.Label` con glifo Nerd Font sale más bajo que el deslizador. **Mientras se arrastra el deslizador nada externo lo toca** (`GestureDrag` en CAPTURE que solo escucha): los avisos tardíos del stream devolvían el tirador atrás («pillado») y rehacer la tarjeta lo reparentaba a mitad de gesto («se suelta»); `reconstruir` espera con `volumenApp.alSoltar`. «Jugando ahora» casa los streams con `streamEsDeJuego` (`servicios/multimedia/
    streamDeReproductor.ts`): primero el **PID** de la ventana contra `application.process.id` y, si
    no coincide, la clase o el nombre. **La tarjeta es una caja, no un botón**: el deslizador no puede
    ir dentro de un `Gtk.Button` (pulsarlo activaría también la tarjeta), así que el botón es solo la
    fila de arriba.
  - **«Sonando» son DOS tarjetas, una por mitad** (`TarjetaSonando("izq" | "der")`, reparto en
    `repartoSonando()`): sin juego, **Spotify en exclusiva a la izquierda** y el resto de reproductores
    a la derecha; con un juego abierto, «Jugando ahora» se queda la derecha y los demás reproductores
    pasan al paginador ‹1/N› de la tarjeta de la izquierda, detrás de Spotify; si solo hay uno de los
    dos grupos, una única tarjeta a la izquierda y la derecha libre (`hueco`). El reparto **no se
    guarda**: se calcula al momento desde los reproductores y `clientesJuego` (ambos en las
    dependencias de la reconstrucción), porque guardarlo dejaba una tarjeta reconstruyéndose con el
    reparto de antes. Cada tarjeta tiene su propia selección del paginador.
  - **La tarjeta «Sonando» mide SIEMPRE lo mismo, tenga el reproductor lo que tenga.** Barra de
    progreso, volumen y línea de artista se **reservan con opacidad 0** (y `can_target` en falso) en
    vez de quitarlas con `visible`/`remove`: un reproductor sin duración (Chromium, un directo), sin
    stream de audio todavía o sin artista dejaba la columna más corta y, al ir centrada, el
    contenido bailaba al cambiar de reproductor con ‹1/N›.
  - **Un solo acento por tarjeta: el de la carátula, como variable CSS `--fs-acento`.** La barra de
    progreso iba con la carátula y el play y el volumen con el acento del tema, y no casaban. La
    tarjeta lleva un `Gtk.CssProvider` propio (`* { --fs-acento: rgb(…) }`) que solo se recarga
    si el color cambia; los hijos **heredan** la variable y `orion.scss` la usa con el acento del
    tema de respaldo (`var(--fs-acento, …)`). No es un `css=` por widget: esas reglas van con dos
    clases (`.Orion .fs-control.principal`) y le ganarían por especificidad al proveedor inline.
  - **Dónde suena** sale de `servicios/multimedia/dispositivoActual.ts` (regla en
    `servicios/multimedia/CLAUDE.md`). La tarjeta lo pide (`pedirDispositivo`) solo con Orion
    abierto **y en Inicio**, y `connectSpotify` está entre las fuentes de su reconstrucción.
  - **La rueda del ratón cambia de página del carrusel en TODA la tarjeta.** Antes solo sobre la
    cabecera (`contains_pointer()` de un controlador de movimiento en una franja de 18 px): sobre
    las filas de «Reciente», casi toda la tarjeta, no hacía nada, y por eso «a veces» funcionaba.
    La página que se desplaza («Abiertas») se queda la rueda del ratón mientras su lista no quepa,
    **bordes incluidos**, para no saltar de página a quien solo bajaba por la lista; el touchpad sí
    sale por los bordes. Una página desplazable nueva debe hacer lo mismo.

  **Métricas de Inicio (`components/sections/home/estadisticasSistema.tsx` + `data/gpus.modelo.ts`,
  puro y con test): GPU integrada y dedicada, de cualquier fabricante, cada una solo si existe y
  está EN USO.** Antes había una iGPU Intel (RC6 de i915) y una NVIDIA y nada más: en un sobremesa
  con una AMD dedicada la tarjeta «iGPU» se quedaba en 0 % y la dedicada no salía nunca. Ahora se
  recorren los dispositivos PCI de clase `0x03` (sysfs, **nunca `lspci`**, que despierta una GPU en
  D3cold) al empezar cada sondeo y se clasifican por fabricante y driver (`clasificar`: una AMD es
  la dedicada junto a una Intel y la integrada junto a una NVIDIA; entre dos AMD decide la VRAM).
  Uso: `gpu_busy_percent` + `mem_info_vram_*` (amdgpu), delta de RC6 (i915) o de `gtidle` (xe),
  `nvidia-smi` (un tic de cada dos). **Regla de no despertar**: antes de leer nada del aparato se
  mira `power/runtime_status` del dispositivo PCI, que no lo toca; `suspended` = ni se lee ni se
  muestra (`nvidia-smi` la sacaría de D3cold siempre, y `gpu_busy_percent` en kernels sin
  `pm_runtime_get_if_active`). Antes una NVIDIA dormida se pintaba a 0 %; la decisión del usuario
  es ocultarla.

  **La sección Temas (`components/sections/RiceSection.tsx` + `sections/rice/`) gestiona franjas
  horarias y grupos de fondos.** Cuatro vistas en un `Gtk.Stack` (rejilla, franjas, grupo, fondo).
  Puntos que no se deducen del código:
  - **La rejilla lista ENTIDADES, no ficheros**: un grupo ocupa **una** tarjeta y sus imágenes no
    aparecen además sueltas, igual que en el sorteo — lo que ves es lo que puede tocarte.
  - **Dos carpetas, una lista de formatos.** `listWallpapers()` (`servicios/fondos/carpetasFondos.ts`)
    junta `Wallpapers/` y la carpeta de vídeos, con un nivel de subcarpetas, y las vigila (las
    extensiones salen de `formatosFondo.ts`, que lee `hypr/scripts/lib/formatos-fondo.json`: no las
    copies aquí). La carpeta solo se enseña en la ficha del fondo. Un vídeo lleva la marca ▶ en la esquina (no se
    oculta al apuntar, a diferencia de la de apagado) y su miniatura sale del fotograma de muestra de
    `preparar-fondo.py` (`generarDeVideo` en `services/wallpaperThumbs.ts`); la clave de la miniatura
    sigue siendo la del vídeo. Ver `docs/hyprland-modulos/fondos/README.md`.
  - **Lo que no sale a esta hora se ATENÚA, no se oculta.** Esconderlo dejaría media biblioteca
    invisible de noche sin nada que explicara la ausencia; atenuado se sigue pudiendo aplicar a mano,
    porque el filtro es para el **sorteo**, no una prohibición.
  - **El modo edición es un botón visible (lápiz), no un clic derecho**: un menú contextual salía
    gratis, pero un clic derecho solo vale como atajo si lo que hace se ve (es la lección del
    cronómetro del reloj de la barra: ahí el gesto se conserva, pero con la pastilla teñida, tooltip
    de estado y vuelta atrás con el mismo botón). Entrar en un modo de edición sin ninguna de esas
    tres cosas no cumple nada de eso.
  - **Cada subvista, y cada repintado de la ficha, va en su propio `createRoot`**: se construyen desde
    un clic, fuera del ámbito de la sección, y el `Interruptor` de «Énfasis» (JSX con enlaces) no se
    soltaba nunca: solo se veía un `out of tracking context` en el registro. Lo vigila
    `tests/contratos/orion-real.test.py`.
  - **Ninguna de estas vistas usa `<For>`, y no es un olvido**: son listas que se reconstruyen
    enteras al editarlas y `<For>` indexa por identidad de objeto. **Editar una hora o un nombre NO
    reconstruye la lista**: los campos confirman al perder el foco, y reconstruir ahí destruiría el
    `Gtk.Entry` enfocado desde su propio manejador de foco — el SIGSEGV documentado en
    `servicios/pantalla/`. Solo reconstruyen los botones.
  - **`data/wallpaperSchedule.ts` (puro, con test) NO decide qué fondo se aplica**: eso es
    `hypr/scripts/lib/seleccion_fondos.py`, y tiene que seguir siendo el único dueño porque la
    elección también la dispara el arranque de la sesión, en bash y antes de que AGS exista. Aquí se
    reimplementa solo la aritmética cíclica **para pintar** (qué franja rige, qué variante está
    vigente, qué se atenúa) — el peor fallo posible por esa duplicación es una etiqueta equivocada,
    nunca un fondo equivocado. Si tocas la regla de vigencia, tócala en los dos sitios; los casos
    límite están probados en ambos ficheros a propósito.
  - **Las tarjetas de tramo del editor de grupo son PERSISTENTES y se reordenan en su sitio.** Editar
    una hora no puede reconstruir (el SIGSEGV de arriba, también con Enter), y antes tampoco
    reordenaba: la tarjeta seguía atada a la hora con que nació, así que **la segunda edición de un
    mismo tramo llamaba a `moverTramo` con una hora que ya no existía y no hacía nada, sin error**
    («Enter no aplica»). Ahora `sincronizar()` mueve las tarjetas con `reorder_child_after` (no
    destruye: el foco del campo sigue, medido con un gjs suelto) y refresca rango, icono y «ahora»; la
    tarjeta guarda su hora ACTUAL. `campoHora` tenía el mismo fallo en pequeño (comparaba con la hora
    original: volver a teclearla tras un cambio no hacía nada) y ahora normaliza lo tecleado
    (`normalizarHora`: `7`, `730`, `7.30`), revierte y marca `.invalida` con Enter si la rechazan, y
    `moverTramo` rechaza una hora que ya usa otro tramo (dos a la misma hora dejan uno inalcanzable);
    `editarFranja`, igual con las franjas.
    Los botones sí reconstruyen todo. Un grupo recién creado (un solo tramo) ofrece **plantillas**
    (`plantillasDeTramos`: día/noche, día/tarde/noche y las franjas del usuario si difieren): el primer
    inicio conserva las imágenes y los demás nacen **vacíos**, a propósito —clonar la imagen obligaría a
    quitarla en cada tramo—; el coste es que ese grupo no sale en los tramos vacíos hasta que se les
    ponga imagen, y la tarjeta lo dice. **La × de cada imagen va en un overlay propio**, no en el de
    `miniatura`: la imagen se añade a ese al terminar de cargar y tapa lo que hubiera.
  - **Añadir imagen a un tramo abre `SelectorFondo.ts` en lugar del editor, no dentro de la
    tarjeta**: con su propio `ScrolledWindow`, en pantallas pequeñas solo asomaba una franja de
    miniaturas. El editor se **oculta** (no se destruye) y se desplaza con el scroll de la sección,
    que se pone arriba al abrir y se repone al cerrar, al segundo frame (antes GTK recorta el valor).
  - **La ficha de un fondo tiene un apartado «Énfasis» (`rice/FichaEnfasis.ts`) y se abre también
    para cada imagen de un grupo** (pulsar la miniatura en su tramo; la × es un botón aparte encima,
    con `.Orion button.rice-quitar` contra el reset). En modo grupo (`EditorFondo(…, grupo)`) sobran
    franjas, «Aplicar» y «Variantes» y vuelve al grupo. `sinEnfasis` y `acentos` viven en
    `fondos[ruta]` de `wallpapers.json` y **sobreviven a agrupar y desagrupar**: `sinRuta` y
    `alternarEnTramo` quitan solo `franjas` (`sinFranjasDe`); antes borraban la entrada entera, que
    con el énfasis dentro habría tirado los colores del usuario al agrupar. Una entrada sin campos
    no se escribe (`conAjusteDe`). Los colores salen **rellenos con los que se ven** (propios >
    fijados en Ajustes > calculados, `paletaCalculada` de `servicios/fondos/acento.ts`) y el
    apartado **no se reconstruye al editar**: el `notify::rgba` llega del propio
    `Gtk.ColorDialogButton` y destruirlo en su manejador es el SIGSEGV de las listas; se actualiza
    en su sitio, con una guarda para que rellenarlo no guarde los calculados como propios.
  - **Apartados «Imagen» y «Vídeo» de la ficha (`rice/FichaAjustes.ts`)**: deslizadores que salen de
    `ags/config/ajustes-fondo.json` (reglas puras en `servicios/fondos/ajustesFondo.ts`, con test, que
    normalizan igual que `hypr/scripts/lib/ajustes_fondo.py`). Se guardan **400 ms después del último
    movimiento** (cada valor con el fondo puesto es una copia nueva por ffmpeg) y entonces
    `refrescarSiPuesto` pide `wallpaper.sh --refrescar` y la ficha cambia su miniatura. **La firma de la
    corrección entra en la clave de la miniatura** (`firmaImagenDe`) y, con corrección, la miniatura sale
    de la `muestra` de `preparar-fondo.py` como la de un vídeo (`generarDePreparado`).
  - **La miniatura de la ficha de un fondo suelto lleva `halign START`.** Un `Gtk.Overlay` hijo de una
    columna se estira al ancho entero aunque tenga `set_size_request`, y la imagen salía recortada en
    una franja de lado a lado.
  - **`wallpapers.json` se escribe SÍNCRONO**, no con el guardado diferido del resto del shell: en
    cuanto se edita, la UI dispara `wallpaper.sh` para enseñar el resultado y ese script relee el
    JSON **desde otro proceso**. Es la misma razón que `saveMonitorPref` → `saveDisplayConfigNow()`.
  - **`loadThumbnails` PODA la caché de todo lo que no esté en la lista que le pasas.** La rejilla le
    pasa la lista completa a propósito; pedir un subconjunto (un chip del editor) sin `podar: false`
    borraría las 41 miniaturas restantes en silencio.
  - El reparto de escritura de `wallpaper.json` sigue igual (bash es dueño de `current`/`currentGroup`,
    AGS de `randomOnStart`), y ahora se **observa con un `Gio.FileMonitor`**: el planificador cambia
    el fondo por su cuenta al cruzar una franja, y sin eso la rejilla seguiría resaltando el anterior.

  **Búsqueda de ficheros por extensión (`data/ejecutables.ts` + `ejecutables.modelo.ts`, puro y con
  test; handler `search/handlers/ejecutables.ts`).** Teclear una consulta que acabe en una extensión
  (`.pdf`, `.png`, `.jar`…: alfanumérica, ≤ 8 caracteres y con al menos una letra, para que `v1.2` no
  cuente) busca ficheros con ella en `~` (primer nivel), Documentos, Documents, Descargas, Downloads
  y las carpetas de `orionRutasEjecutables` (Ajustes > Orion > Carpetas de búsqueda de archivos, 4
  niveles). Lo de antes del punto se compara con el nombre del fichero y también con las apps, que
  salen **detrás**: el handler marca `primero` en su `HandlerMatch` y el motor pone esas filas delante
  en vez de intercalarlas. **El handler de apps puntúa con la consulta entera Y con la base y se queda
  con la mejor**: como cualquier `.algo` ya cuenta como extensión, `org.gnome` o `node.js` llegan
  partidos, y quedarse solo con la base empeoraría la búsqueda de apps normales. Lo que no se deduce
  del código:
  - **El índice es POR EXTENSIÓN y no se recorre en cada tecla**: un `find -iname "*.<ext>"`
    asíncrono por carpeta (podando ocultos, `node_modules`, `venv`, `site-packages`, `__pycache__`;
    techo de 4000 líneas y `timeout 5`; la extensión va como argumento posicional, nunca
    interpolada) lo rellena cuando caduca (30 s), y `state.ts` repite la consulta al terminar **solo
    si sigue escrita esa misma extensión** — al teclear `.p`, `.pd`, `.pdf` terminan escaneos de las
    anteriores. La primera búsqueda de cada extensión enseña primero solo las apps y un instante
    después suben los ficheros. El icono es el del tipo MIME (`Gio.content_type_guess` por nombre,
    sin leer el fichero).
  - **SIN extensión también se buscan ficheros** (≥ 2 caracteres), contra un índice más, sin filtro
    (`ejecutablesIndexados(null)`, clave `""`, patrón `*`). Es lo que permite encontrar **binarios**,
    que no tienen extensión que teclear. `find` imprime además los permisos (`%m`), así que saber si
    algo es ejecutable no cuesta un `stat` por fichero. **El nombre a comparar (sin extensión y en
    minúsculas, `nombreBusqueda`) se calcula al parsear el escaneo, no en cada tecla**, y se compara
    con `fuzzyNormalizado` (`search/fuzzy.ts`, puro): recortar y pasar a minúsculas cada nombre en
    cada tecla era la mayor parte del coste. Medido con 40 000 nombres sintéticos en GJS: 6-9 ms por
    tecla antes, 1,5-4 ms después, a cambio de ~45 B por entrada (~1,8 MB con 40 000). Usa
    `fuzzyNormalizado`, no `fuzzy`, para cualquier corpus grande que se compare por tecla. El reparto:
    - **Con prioridad** (filas de `build` con `primero`, delante de todo): solo los programas
      (`tienePrioridad`: bit de ejecución y, o sin extensión, o una de las cuatro de `EXTENSIONES`;
      un `.png` con el bit, típico de un USB en FAT, no cuenta) cuyo nombre **EMPIEZA** por lo
      tecleado (≥ 1800 en `fuzzy`). Con «contiene» bastaría teclear `te` para el terminal y que
      encima saliera cualquier binario con `te` en medio.
    - **Sin prioridad** (`filas` de `HandlerMatch`): el resto de ficheros cuyo nombre **contiene**
      lo tecleado. Una subsecuencia suelta no vale aquí: el corpus son miles de ficheros y `fx`
      casaría con medio disco. Estas filas **compiten por parecido con las apps**: el motor junta las
      `filas` de todos los handlers, las ordena por `similitud` (escala de `fuzzy()`, 2000 =
      idéntico) y esa lista única ocupa UN turno de la intercalación (`mezclarPorSimilitud`). Las
      apps devuelven `filas` con `scoreApp / PESO_NOMBRE`, o sea en la misma escala: una app y un
      fichero que se llaman igual empatan y gana la app (sort estable, apps encabezan las fuentes:
      el handler de ficheros puntúa 0.6 sin extensión, por debajo de su 0.75); un fichero que se
      llama exactamente como lo tecleado sale antes que una app que solo empieza así.
    - Un binario sin extensión con el bit se ejecuta tal cual desde su carpeta (`case null` de
      `comandoEjecutable`), cuenta para `seEjecuta` (ofrece «como root»), se pinta con
      `application-x-executable` (por nombre saldría `octet-stream`) y su ficha dice `BINARIO`.
      Sin el bit, `xdg-open` como cualquier otro fichero.
    - Las carpetas son las mismas que con extensión: **no se busca en el `PATH`**. `/usr/bin` son
      miles de binarios que ya tienen su `.desktop` cuando son apps, y pondría `/usr/bin/firefox`
      delante de Firefox.
  - Los cuatro **ejecutables** (`EXTENSIONES`) se lanzan con su intérprete **desde su carpeta**
    (`python3`, `java -jar`; un `.sh` sin bit de ejecución va por `bash`; a un `.AppImage` sin bit se
    le pone con `chmod +x`); **cualquier otro fichero se abre con `xdg-open`**, o sea con la app
    predeterminada de su tipo. Todo por `launchApp`, así que también se ancla al escritorio.
  - **El usuario puede cambiar cómo se abre una extensión** (`orionComandosArchivo`, Ajustes >
    Orion > Cómo abrir cada extensión: `{ext, comando, terminal}`), y su regla **gana a todo**,
    intérpretes de fábrica incluidos. `comandoPersonalizado` sustituye `{archivo}`, `{nombre}` (sin
    extensión) y `{carpeta}` **ya entrecomillados** —así `gcc {archivo} -o {nombre} && ./{nombre}`
    funciona con espacios en la ruta—, añade `{archivo}` al final si la plantilla no lo nombra y
    corre desde la carpeta del fichero. Con `terminal` va dentro de `kitty --hold sh -c …`: sin
    ventana, la salida (o el error de compilación) de un `gcc` no llega a ningún sitio. Las filas de
    la lista **no tienen controles que editen en sitio**: cambiar la regla crea un objeto nuevo y el
    `<For>` destruiría el control desde su propio manejador; se edita con el lápiz, que copia la
    regla al formulario.
  - **«Mostrar ubicación» sale en la ficha de toda app y todo fichero; «Ejecutar como root», en las
    apps, en los cuatro ejecutables y en las extensiones con regla del usuario** (`seEjecuta`;
    abrir un PDF con su visor como root no es lo que nadie busca).
    Root es `pkexec env DISPLAY=… WAYLAND_DISPLAY=… XDG_RUNTIME_DIR=… XAUTHORITY=… sh -c …`
    (`pkexec` arranca con el entorno vacío y una app gráfica no encontraría la sesión) y espera con
    `esperarOrionOculto()` igual que desinstalar, por la misma capa OVERLAY. Ubicación abre
    `dolphin --select` (anclado; `utilidades/mostrarUbicacion.ts`, el mismo que la acción «Abrir
    ubicación» de las notificaciones) sobre el binario real del `Exec`, o sobre el `.desktop` si el `Exec` es un
    envoltorio (`flatpak`, `steam`, `env`…) — señalar `/usr/bin/flatpak` no diría nada.
  - La ficha de un fichero (`rutaEjecutable` en `AppContextItem`) **no ofrece editar config,
    fijar ni desinstalar**: no hay `.desktop`, y los favoritos se resuelven por id de `.desktop`.
  - La carpeta bajo el nombre la acorta `carpetaCorta` (principio + `…` + final, con techo de
    caracteres) **y** lleva `maxWidthChars`: una ruta larga no puede ensanchar la layer, que no
    vuelve a encogerse sola.

  **Explorador de rutas (issue #366: `data/rutas.ts` + `rutas.modelo.ts`, puro y con test; handler
  `search/handlers/rutas.ts`).** Una consulta que empiece por `/`, `~/` o sea `~` lista esa carpeta,
  como el Tab de una terminal: con `/` final (o si lo tecleado es exactamente una carpeta) sale la
  propia carpeta y debajo su contenido; a medias (`~/Descargas/jue`) sale lo de la carpeta de arriba
  que empieza por, o contiene, lo tecleado. Los ocultos solo si lo tecleado tras la última `/`
  empieza por `.`. **No hay lista de rutas permitidas**: se lista lo que el usuario pueda leer, y lo
  que no (necesita root) dice «No tienes permisos para buscar en esta ruta». **Sin contenido que
  enseñar (permisos, no existe, carpeta vacía, nada coincide, cargando) no hay fila sino texto**, el
  mismo de «Sin resultados» de la lista (`SearchResult.soloTexto`): sin selección ni clic, y debajo
  de la carpeta actual si esa fila sale. Lo que no se deduce del código:
  - **Mientras la consulta es una ruta, el explorador es el ÚNICO handler** (`search/index.ts`):
    `~/doc.pdf` dispararía si no la búsqueda por extensión y las apps casarían por subsecuencia.
  - **El listado es asíncrono y se cachea por carpeta (2 s)**, como el índice de ficheros: el
    handler corre síncrono en cada tecla. Al terminar, `state.ts` repite la consulta **solo si el
    contenido cambió** (firma de nombres): repetirla reabre la ficha del primer resultado y un
    reescaneo idéntico pisaría la que el usuario tenga abierta. Saber si lo tecleado es una carpeta
    sale del listado del padre, sin un `stat` síncrono por tecla.
  - Las filas de carpeta llevan `meta.rutaCarpeta` y `mantieneAbierto`: clic = ficha, doble clic o
    Intro = **entrar** (escribir su ruta en el buscador, con `~` si se venía escribiendo así), sin
    cerrar Orion. El buscador se registra en `data/rutas.ts` (`registrarBuscador`) para que ni el
    motor ni `state.ts` importen el componente (ciclo de imports).
  - **La excepción es la carpeta que ya se está listando** (la primera fila, `filaCarpetaActual`):
    «entrar» repetiría la misma búsqueda, así que Intro o doble clic la **abren en el gestor de
    archivos** y cierran Orion, y su ficha no ofrece «Abrir». Así, Intro sobre una ruta a medias
    entra y un segundo Intro abre. Lleva **id propio (`ruta-actual:`)**: con el `ruta:` de la fila
    hija, `ReactiveSection` reutilizaría tras entrar la fila vieja con su acción de entrar. Si la
    carpeta no existe (o aún se está listando), esa fila no sale: no hay nada que abrir.
  - Ficha de carpeta: Abrir, Abrir en el explorador (`xdg-open`, respeta el gestor predeterminado),
    Renombrar y Mover a la papelera. Los ficheros listados aquí tienen la ficha de siempre **más**
    esas dos últimas (`enExplorador`), y **con un id propio (`ruta-f:`)**: con el `exe:` de la
    búsqueda por extensión, la lista y el panel reutilizarían la fila o la ficha sin ellas. En la
    búsqueda por extensión no se ofrecen: su índice tarda 30 s en caducar y enseñaría el nombre viejo.
    Las dos se ocultan si GIO dice que no se puede (`access::can-rename`/`can-trash`) y nunca salen
    en `/` ni en la carpeta de casa.
  - **Renombrar y borrar apartan Orion** (`components/shell/accionesRuta.ts`) con la misma pareja que
    desinstalar —`suspenderPanel` + `esperarOrionOculto`—, porque la tarjeta (`PedirNombre.tsx` o
    `Confirmacion.tsx` de `modulos/confirmacion/`) es otra OVERLAY con teclado exclusivo. Al volver,
    si la consulta estaba dentro de lo renombrado o borrado se corrige (`consultaTrasCambio`) para no
    volver a una ruta que ya no existe. Renombrar **nunca pisa**: comprueba el destino y usa `move`
    sin `OVERWRITE` (un `rename()` a pelo sobrescribiría en silencio). Borrar es `trash_async`,
    recuperable, tras la tarjeta de confirmación.
  - **Reanudar vaciaba el buscador**: `SearchBar` ponía `entry.text =
    ""` en cada apertura y su `changed` resolvía la consulta vacía, tirando los resultados que
    `reanudarPanel` acababa de reponer (también tras desinstalar). Ahora escribe `searchQuery` sin
    resolver; en una apertura normal ya llega vacía por `preparePanelOpen`.
  - **Hay un Orion por monitor, así que el estado de un widget no puede ser de módulo** (la última
    instancia montada se lo queda y en las demás no pasa nada, sin error): el arrastre de favoritos va
    por `HomeSection` y `SearchBar` guarda todas las entradas y escribe en la de la ventana activa.
  - **La ficha de una ventana se rehace si cambia lo que pinta** (título, escritorio, maximizada),
    no solo la dirección: si no, tras «Maximizar» volvía ofreciendo «Maximizar».
  - **Suprimir da el carácter 127** en `Gdk.keyval_to_unicode`: el «teclear sin foco» lo excluye. Y
    enfoca con `grab_focus_without_selecting()`: `grab_focus()` selecciona todo y la tecla siguiente
    se come la primera.

  Un `execAsync` nuevo con `sh -c` para abrir una app es el modo de fallo aquí: no da error, solo
  deja de anclar. El interruptor es `anclarVentanasRofi` y lo lee el script, no este lado — dos
  lecturas del mismo ajuste podrían discrepar. Si el script falta, `launchApp` cae al `sh -c` de
  siempre: degradar a "se abre sin anclar" es preferible a "no se abre".

- **La ventana va con `exclusivity` NORMAL, no IGNORE**: así Hyprland la apoya encima del teclado
  virtual (que reserva 240 px abajo) en vez de taparlo. Sin teclado queda pegada al borde, igual que antes.
- **Esquinas de Orion = las de Ajustes y Quick Settings (diciembre de 2026).** Todo lo no redondo
  de dentro del panel (índice de secciones, buscador, tarjetas, chips, botones, miniaturas, menú
  contextual…) usa `c.$radius-ajustes` (4 px, `estilos/_colores.scss`), no un número suelto: un
  componente nuevo parte de ahí. Excepciones a propósito: el panel exterior (`.orion-panel`,
  `$j-radius`: cuelga del borde inferior), las píldoras/círculos (`99px`: barras de progreso,
  puntos, insignias, tirador del volumen) y los radios de dentro de una tarjeta con borde, que
  restan su grosor (`c.$radius-ajustes - 1px` en `.fi-carta-img`). Ya no existen
  `$j-radius-md/sm/xs`.
- **El borde del fondo puesto en Temas (`.rice-thumb.wp-current`) lleva 1 px de separación.** Es un
  `box-shadow` doble: un anillo de 1 px con `$j-bg-shell-opaco` (el negro de Orion) debajo del
  acento de 1 px. El acento sale del propio fondo de escritorio, así que pegado a la miniatura se
  confundía con imágenes de su mismo tono; la separación lo hace legible con cualquier imagen y
  mantiene el énfasis. Cabe en el hueco de 8 px de la rejilla y en el padding de `.rice-content`.
