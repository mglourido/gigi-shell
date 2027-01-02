# Franjas horarias y grupos de fondos (`wallpaper-select.py` + `lib/seleccion_fondos.py`)

El sorteo de fondos no es «uno cualquiera de la carpeta»: primero se mira **qué fondos están permitidos a esta hora** y
solo entre esos se sortea (que no salga un fondo claro de madrugada; permite atardeceres a su hora). Todo se gestiona
desde Orion > Temas ([`ags/modulos/orion/CLAUDE.md`](../../../ags/modulos/orion/CLAUDE.md) para la UI); solo **añadir
imágenes** a `Wallpapers/` se hace por el explorador de archivos. Config: `~/.config/gigishell/wallpapers.json`
(`{version, franjas, grupos, fondos}`), escrita solo por Orion. **Ausente o vacía = el comportamiento de siempre** (todo apto,
sorteo plano). `fondos[ruta]` lleva también el énfasis de la ficha de cada fondo (`sinEnfasis`, `acentos`): eso lo lee el
acento de AGS ([`ags/servicios/fondos/CLAUDE.md`](../../../ags/servicios/fondos/CLAUDE.md)) y el selector lo ignora; solo
mira `franjas`. `wallpaper.sh` (quien aplica) está en [utilidades](../utilidades/atajos-cortos.md).

## Dos sistemas de franjas, no uno

- Las **franjas globales** (`día`/`tarde`/`noche` de fábrica, N libres) gobiernan los fondos **sueltos**. Cada fondo declara en
  cuáles es apto; **sin declaración es apto siempre**, así que estrenar la función o copiar una imagen nueva no deja nada
  invisible.
- La **línea de 24 h propia de cada grupo** gobierna sus variantes y es **independiente** de las globales (un grupo puede mudar
  a las 5:00 aunque «día» empiece a las 7:00). Cada tramo lleva una **lista** de imágenes: con varias se sortea entre ellas.

Ambas se definen **solo por el inicio** de cada entrada y llegan hasta el comienzo de la siguiente, envolviendo la medianoche.
**Antes del primer inicio del día manda la ÚLTIMA entrada** (a las 00:30 con la primera franja a las 07:00 rige «noche»): es
el caso que se olvida al escribir esta aritmética a mano, y hay test a los dos lados.

**Un grupo es UNA entidad de cara al sorteo** (para el sistema es un fondo, no N) y sus imágenes **no compiten además como
sueltas** (cuatro variantes cuadruplicarían sus posibilidades). **Un tramo con la lista vacía es «aquí este grupo no sale»**,
sin segunda marca de aptitud. Un grupo cuyas imágenes desaparecieron del disco queda fuera por la misma vía.

## La decisión tiene un solo dueño

Dos disparadores para la misma elección: el arranque (`wallpaper.sh` desde el autostart, t=0, sin AGS) y el cruce de franja
(AGS, con el escritorio vivo). Con dos implementaciones acabarían discrepando en silencio, así que la lógica vive entera en
`hypr/scripts/lib/seleccion_fondos.py` (**puro**: no lee ficheros ni mira el reloj; todo entra por parámetros). `wallpaper-select.py` es su única cara: hace la E/S
y emite `<grupo o vacío>\t<ruta>`. **Python y no jq**: el `//` ya mordió tres veces y es demasiada lógica para bash.

- **Al cambiar de franja, un GRUPO conserva su identidad y solo muda de variante; un fondo SUELTO que deja de ser apto se
  sustituye al azar**, y si sigue siendo apto no se toca. Lo sostiene `currentGroup` en `wallpaper.json`.
- **Dentro de un tramo con varias imágenes no se re-sortea en cada pasada** (`preferir` en `resolver_grupo`): el planificador
  puede despertar más veces de las previstas (suspensión, arranque a mitad de tramo). Por lo mismo `--auto` **no imprime nada**
  si lo que toca ya está puesto: reaplicarlo dispararía la transición de `awww` (un parpadeo).
- **⚠️ La línea se parte a mano, no con `IFS=$'\t' read`.** El tabulador es espacio en blanco de IFS: `read` se come el del
  principio y, con un fondo suelto (grupo vacío), la ruta caía en el grupo. `--auto` y `--random` no aplicaban nunca un fondo
  suelto (el segundo caía en silencio al `shuf`).
- **Fail-open en dos escalones**: sin ni un candidato tras los filtros (todo no apto de noche) se **ignoran los filtros** (un
  fondo «equivocado» es corregible, un escritorio sin fondo no); y si el selector entero falla (falta python, JSON corrupto),
  `wallpaper.sh` cae a su `shuf`. `--auto` no se repliega.

## Arranque y transición

- **Al iniciar sesión el fondo aparece sobre negro** (`grow` desde el centro, 1,5 s). `autostart.lua` borra la caché de `awww`
  justo antes de lanzar el daemon (con ella repondría el último fondo; `--no-cache` apagaría también la reposición al conectar un
  monitor). Sin caché que tape un `awww img` perdido, el modo arranque espera a que `awww query` liste una salida en vez de dormir.
- **Con la sesión en marcha** `apply()` guarda el estado (`save_current`, **antes** de animar) y lanza `gigishell-transicion-fondo
  --nuevo RUTA` («contagio», ver [`transicion-fondo/CLAUDE.md`](../../../transicion-fondo/CLAUDE.md)); con cualquier código ≠ 0 y ≠ 143
  (SIGTERM: lo reemplazó otra llamada), o sin el binario, aplica `awww img` con fundido de 0,5 s. Consecuencias: `wallpaper.sh`
  dura ~2,5 s (AGS serializa las llamadas: una en curso y solo la última pendiente) y, como el estado se guarda antes, el acento y
  el resaltado de Orion cambian cuando la animación empieza, no cuando acaba. Para llamadas fuera de la cola de AGS, `contagio()`
  mata la transición anterior con `pkill -f` y la ruta del binario (`-x` no casa: el `comm` se trunca a 15 caracteres).

- **Preferencia de transición** (`transicionFondo`): `animada` usa `gigishell-transicion-fondo`, `awww` usa el fundido de awww y `ahorro` usa la animación salvo cuando `powerSave` está activo. `wallpaper.sh` lee la preferencia en cada cambio; `powerSave` procede de `runtime-state.json` (`ags/servicios/energia/gamingState.ts`).
- **Espera de arranque** (`esperaArranqueFondo`): segundos desde el inicio de Hyprland para cubrir el tiempo en que la pantalla no muestra imagen tras el último modeset. `null` elige automáticamente `ESPERA_ARRANQUE_AUTO` con monitor externo y cero con panel interno solamente. La opción de medición (`medirEsperaArranque`) recoge el tiempo hasta que el usuario ve el escritorio; `wallpaper.sh` espera esa medición antes de animar.

## El reloj lo pone AGS (`ags/servicios/fondos/planificador.ts`)

No decide nada: pregunta `next-change` al mismo script y llama a `wallpaper.sh --auto`.

- **Un solo temporizador, armado exacto, sin sondeo**: entre dos cambios de franja el coste es cero. El tiempo es el del próximo
  límite **relevante** (`limites_relevantes()` mira el estado): **con un grupo puesto solo cuentan los tramos de ESE grupo** y
  **con un fondo suelto, solo las franjas globales**. Sin límites relevantes no se arma ninguno. Se rearma al vencer, al editarse
  `wallpapers.json` y al cambiar el fondo puesto (`wallpaper.json`): aplicar un grupo cambia qué límites importan.
- **La suspensión se resuelve con una señal, no troceando**: `GLib.timeout_add` cuenta sobre el reloj **monotónico**, que no avanza
  durmiendo (una espera de ocho horas sonaría ocho horas de *actividad* después: suspendes de día, despiertas de noche con un fondo
  claro). Se escucha **`PrepareForSleep`** de logind: al volver (`false`) se reevalúa contra el reloj de pared y se rearma (una
  suscripción, ningún despertar; la primera versión troceaba a 15 min = 96 despertares al día). Sin logind se corrige en el
  siguiente límite. Reevaluar de más es gratis (`--auto` no aplica si ya está puesto).

## Fondos de vídeo (`mpvpaper`, `preparar-fondo.py`)

Un fondo puede ser un vídeo (`mp4`, `webm`, `mkv`, `mov`, `m4v`, `avi`, `gif`). Para el sorteo, las franjas, los grupos y Orion
es un fondo más: lo único que cambia es **cómo se muestra** y **qué se analiza**.

- **Dónde viven.** En `<carpeta de vídeos de XDG>/Fondos` (`~/Vídeos/Fondos`), fuera de `GiGiShell/`: pesan cientos de MB.
  Se versionan igual con el repo bare si se añaden con `gigishell add` (el work-tree es `$HOME`); GitHub rechaza ficheros de
  más de 100 MB y eso queda en manos del usuario. Un vídeo suelto en `Wallpapers/` también vale. De un
  fondo de Wallpaper Engine se copia el vídeo, no su carpeta (ver abajo).
- **Subcarpetas: un nivel, en las dos carpetas.** Solo organizan: la rejilla, el sorteo y el bloqueo ven una lista plana,
  ordenada por nombre de fichero. Se saltan las ocultas, los enlaces a carpetas y las que llevan `project.json` (Wallpaper
  Engine: su `preview.gif` saldría como un fondo más). La regla está en tres sitios que deben coincidir: `listar()` de
  `formatos_fondo.py` (selector y bloqueo), el respaldo de `wallpaper.sh` y `ags/servicios/fondos/carpetasFondos.ts`.
- **⚠️ Todo se guarda por RUTA absoluta** (grupos, franjas, ajustes, fondo puesto, mapas de «perfil»): mover un fondo lo
  sacaría de su grupo sin ningún aviso. `seguirMovidos()` (`wallpaperConfig.ts`) lo detecta con los monitores de carpeta y
  al arrancar AGS y reescribe las rutas; los mapas y la exclusión de «perfil» los traslada `perfil.py mover`. **Casa por
  huella (tamaño + fecha exacta), nunca por nombre**: el mismo nombre en dos carpetas no es el mismo fondo. Las huellas
  viven en `~/.cache/gigishell/fondos-huellas.json`; sin ese fichero solo se pierde lo movido con AGS cerrado. Dos copias
  idénticas no se emparejan.
- **Una sola lista de formatos**, `hypr/scripts/lib/formatos-fondo.json`, que leen `formatos_fondo.py` (selector, preparación,
  «perfil»), `wallpaper.sh` (su respaldo sin python) y `ags/servicios/fondos/formatosFondo.ts` (Orion, acento, miniaturas).
  Con una copia por lenguaje, un vídeo salía en Orion y no en el sorteo, sin error.
- **`preparar-fondo.py` (+ `lib/preparacion_fondo.py`) es el único dueño de «qué se muestra y qué se analiza»**. Una imagen no
  necesita nada (sin fork). Un vídeo da dos fotogramas en `~/.cache/gigishell/fondos-preparados/` (sello ruta + tamaño + mtime,
  tope de 300 MB con poda por uso):
  - `primer`: el fotograma con el que arranca, a resolución nativa. Es la imagen de **llegada** de la transición y lo que
    awww deja **debajo** de mpvpaper: si este muere, se ve esa imagen y no negro.
  - `muestra`: uno al 10 % de la duración, reducido a 1280 px. Lo usan el acento y las miniaturas: muchos vídeos arrancan en
    negro o con un fundido y el acento saldría vacío.
- **Pintado.** `wallpaper.sh` anima hacia `primer` (transición normal: «perfil» o «contagio») y entonces lanza
  `mpvpaper -p -a FULL … ALL vídeo` con `loop panscan=1.0` y las propiedades de su ficha (por defecto `aid=no hwdec=auto`:
  sin audio; ver la sección de abajo). mpvpaper va en la misma capa `background` que
  awww y Hyprland lo apila **encima** por orden de creación (medido con `hyprctl layers`). `panscan=1.0` recorta para cubrir,
  igual que awww: el primer fotograma de mpv casa con el que había, y el relevo no se ve. Un solo mpvpaper a la vez (PID en
  `$XDG_RUNTIME_DIR/gigishell/mpvpaper.pid`, comprobado contra `/proc/<pid>/comm`). Se lanza con stdin/stdout fuera: AGS espera
  a que se cierre la salida de `wallpaper.sh` y un hijo que la heredase lo colgaría. Si la transición devuelve 143 (otra
  llamada la reemplazó), no se lanza el vídeo: taparía el fondo de esa otra llamada.
- **⚠️ Salir de un vídeo sin salto.** La transición parte de lo que muestra awww, que es el primer fotograma: el vídeo saltaría
  atrás justo antes de animar. `congelar_video` le pide a mpv el fotograma actual por IPC (`screenshot-to-file … video`,
  socket en `$XDG_RUNTIME_DIR/gigishell/mpvpaper.sock`), lo pone en awww sin transición, cierra mpvpaper y entonces se anima
  desde esa imagen. **`grim` no sirve**: captura la salida compuesta, con las ventanas y la barra encima. La captura se borra
  al acabar (en `/run` ocupa RAM).
- **Sin pausa mientras se ve, y sin tope de fps** (decisión del usuario, excepción explícita a la regla de fps del `CLAUDE.md`
  raíz): el vídeo va a sus propios fps. `-p -a FULL` lo pausa solo cuando está tapado entero (pantalla completa), que no se
  nota. Medido con un 1080p a 30 fps: ~6 % de CPU y ~160 MB de RSS.
- **«Perfil» en vídeos**: `perfil.py` recorta el `primer` fotograma, pero la clave de los mapas y la lista de exclusión son las
  del **vídeo**; `wallpaper.sh` se la pasa al binario con `--clave-de`. Ver [`transicion-fondo/CLAUDE.md`](../../../transicion-fondo/CLAUDE.md).
- **Degradado.** Sin mpvpaper, el vídeo se queda en su primer fotograma. Un vídeo que ffmpeg no lee no se aplica (rc 1) y el
  llamador sortea otro. El bloqueo de pantalla (`fondo-bloqueo.py`) no admite vídeos: solo mira imágenes de `Wallpapers/`.
- **La miniatura de escritorios de la barra** (`fondoMiniatura.ts`) lee la ruta de `awww query`, que con un vídeo es su
  `primer`: funciona sin cambios.

## Corrección de imagen y controles de vídeo (ficha de cada fondo en Orion)

Cada fondo (suelto o de un grupo) puede llevar en su ficha brillo, contraste, saturación, gamma, tono, temperatura y desenfoque
(`fondos[ruta].imagen` en `wallpapers.json`) y, si es un vídeo, velocidad, tope de fps y volumen (`.video`). Por defecto un vídeo
va a 1×, a sus propios fps y en silencio.

- **Una tabla, tres salidas** (`lib/ajustes_fondo.py`): todo se traduce a UN grafo de filtros de ffmpeg (`eq`, `hue`,
  `colortemperature`, `gblur`) que usan ffmpeg para la copia ajustada de una imagen y para los fotogramas de un vídeo, y mpv
  (`vf=lavfi=[…]`) para el vídeo en marcha. Con dos traducciones (la idea inicial era `magick` para imágenes) el primer
  fotograma de mpv no casaría con la imagen de llegada de la transición. Rangos, pasos y neutros en
  `ags/config/ajustes-fondo.json`, que es también lo que pinta los deslizadores. La
  temperatura va de 4000 a 9000 K: más allá todo sale naranja o azul.
- **`preparar-fondo.py` lee los ajustes él mismo** (de `wallpapers.json`): nadie tiene que pasarlos, y `wallpaper.sh`, el
  acento, las miniaturas y el bloqueo reciben ya la versión ajustada (`mostrar`/`muestra`). Cada corrección es otra entrada de
  la caché (resumen del filtro en el nombre), así que volver a una ya vista no regenera nada. `perfil.py` llama sin ajustes:
  el recorte no depende del color.
- **⚠️ Sin `-ss` para imágenes.** `extraer_fotograma` sirve también para la copia ajustada, y un `-ss 0` antes de `-i` deja a
  ffmpeg sin fotograma en un JPEG («Output file is empty», sin error de verdad): solo se busca con posición > 0. Hay test con
  un JPEG.
- **Desenfoque → «contagio».** El recorte de «perfil» tiene bordes nítidos y no casa con un fondo desenfocado: con desenfoque
  `preparar-fondo.py` devuelve `perfil: false` y `wallpaper.sh` no pasa la clave del fondo (`--clave-de` = la copia), así que el
  binario no encuentra mapas y anima con «contagio».
- **mpv**: `opciones_mpv` da `speed`, `volume`, `aid` (`no` en silencio: ni se decodifica el audio), `vf` y `hwdec`. Con
  filtros va `hwdec=auto-copy`: los filtros por software necesitan el fotograma en RAM y con `auto` mpv quitaría la
  decodificación por hardware (medido: `vaapi-copy`). En un vídeo, temperatura y desenfoque cuestan CPU en cada fotograma;
  la ficha lo avisa.
- **En vivo, sin cambiar de fondo** (`wallpaper.sh --refrescar`, que Orion pide solo si el fondo editado es el puesto): la
  imagen ajustada se pone con un fundido corto de awww; un vídeo cambia sus propiedades por IPC (`set_property`, sin
  reiniciarse ni volver al principio) y awww recibe debajo su nuevo `primer`. Si mpv no contesta, se relanza.
- **Bloqueo**: `fondo-bloqueo.py` enlaza la copia ajustada si el fondo tiene corrección (casi siempre ya en caché).

La muestra de un vídeo o animación se toma al 10 % de la duración; si ahí no hay fotograma (GIF fijo, clip de uno
solo, audio más largo que la imagen) se usa el primero, o el fondo entero no se aplicaría.
