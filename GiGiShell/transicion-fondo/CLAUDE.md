# CLAUDE.md — transicion-fondo

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`transicion-fondo/` (binario Rust `gigishell-transicion-fondo`): las transiciones «contagio» y
«perfil» entre fondos, portadas de pocket-dots (`wallfx`). Vive solo lo que dura un cambio
(~1–1,5 s); la lanza `hypr/scripts/wallpaper.sh` en cada cambio, también al arrancar (desde negro).
Diseño del contagio en `docs/superpowers/specs/2026-11-27-transicion-fondo-contagio-design.md`.

## Perfil

- **Qué es:** con un fondo que tiene personaje, la capa traza su contorno con una línea en la
  `tinta` (brasa aclarada a l = 0,9), lo rellena y el resto del fondo sale de él (1,2 s; contagio,
  0,8 s). Un solo shader, `src/transicion.frag`, con `modo` 0/1.
- **El binario NO recorta nada.** Lee dos PNG de `~/.cache/gigishell/transicion-perfil/<clave>`
  (`-campo.png`, `-linea.png`, en el espacio de la imagen entera; el shader los recorta con
  `recorte`, el mismo cubrir-centrado de awww) y una marca `<clave>.json` con `ok`. Sin mapas,
  contagio y sin esperar. La clave es FNV-1a de «ruta real|tamaño|mtime» y la calculan **igual**
  `perfil.py` (`clave()`) y `src/perfil.rs` (`clave()`): si cambias una, cambia la otra.
- **Los prepara `perfil.py`, y SOLO cuando el usuario lo pide** desde Ajustes > Wallpapers
  (`ags/servicios/fondos/perfilTransicion.ts`). Nada lo lanza en segundo plano a propósito: el
  recorte es BiRefNet (el modelo de pocket-dots) y pide **~7,5 GB de RAM durante ~7 s** por fondo.
  Medido: onnxruntime sin arena, 6,7 GB; OpenVINO en CPU, 5 GB y el doble de tiempo; ISNet, 1 GB y
  1 s pero se quedó con la pancarta de `gojo.png` y dejó fuera el cuerpo. El modelo tiene la entrada
  fija a 1024², así que bajar la resolución no es opción. `preparar` se niega sin 9 GB disponibles.
- **Sin rembg**: el venv (`~/.local/share/gigishell/perfil/`, ~570 MB con el modelo) solo lleva
  onnxruntime, opencv-headless, numpy y pillow. El preprocesado copia el de rembg 2.0.88
  (`BaseSession.normalize` + `BiRefNetSessionGeneral.predict`), y el modelo se baja de la misma URL
  con su md5.
- **⚠️ `preparar` se cede al venv comparando `sys.prefix`, no `realpath(sys.executable)`.** El
  python de un venv es un enlace al del sistema: las dos rutas reales coinciden, nunca se cedía y
  cada fondo fallaba con «No module named 'cv2'». Además salía con 0, así que Ajustes no avisaba de
  nada y los fondos se quedaban «sin preparar». Hoy un fondo que falla da rc 1.
- **⚠️ Tras una actualización mayor de Python el venv sigue «existiendo» y no sirve**: `bin/python` enlaza al del
  sistema y los paquetes quedan en `lib/python<anterior>`. `venv_roto()` lo detecta: Ajustes lo da por no instalado
  y «Instalar» lo rehace.
- **Caché con tope de 100 MB** (`LIMITE_CACHE`): ~2,5 MB por fondo con personaje; los demás solo
  dejan la marca. Se poda por fecha de la marca y **el binario la renueva al usarla**, así que se va
  primero lo que hace más que no se usa (probado con el tope a 3 MB).
- **Fondos de vídeo: la clave es la del FONDO, no la de la imagen que se anima.** Con un vídeo, `--nuevo` es su primer
  fotograma en caché (`hypr/scripts/lib/preparacion_fondo.py`) y `--clave-de` el vídeo: los mapas y la lista de exclusión se
  buscan por este último, y `perfil.py` (`imagen_de`) recorta ese mismo primer fotograma. Sin `--clave-de` se usa `--nuevo`.
  Una imagen con corrección (ficha del fondo en Orion) llega como copia ajustada en `--nuevo` y su clave sigue siendo la del
  original: el recorte vale (misma geometría). Con **desenfoque** no casa, y `wallpaper.sh` pasa la copia como clave: sin
  mapas, anima con «contagio».
  Detalle del relevo con mpvpaper en [`docs/hyprland-modulos/fondos/README.md`](../docs/hyprland-modulos/fondos/README.md).
- **Lista de exclusión** `~/.config/gigishell/fondos-sin-perfil.txt` (una ruta real por
  línea): el modelo encuentra ALGO en casi cualquier imagen (la aurora de `aurora_borealis.png`) y
  perfilarlo parece un error. La lee el binario en cada cambio; la escribe `perfil.py usar` desde el
  interruptor de cada fila. Solo decide el USO: `preparar` prepara igual.

## Contagio y lo común

- **Se puede apagar**: Ajustes > Wallpapers > «Animación» (`transicionFondo` en `preferences.json`):
  `animada` (de fábrica), `awww` (siempre el fundido de awww) o `ahorro` (el fundido solo con el
  modo ahorro activo). Lo decide `transicion_permitida` en `wallpaper.sh` antes de lanzar el
  binario, que no sabe nada de esto. El ahorro sale de `powerSave` en `runtime-state.json`
  (`servicios/energia/gamingState.ts`) con la guarda de pid de `lib/gaming-gate.sh`: sin AGS vivo,
  como en casi todos los arranques, cuenta como apagado y se anima.

- **awww sigue siendo el fondo.** La capa solo tapa durante el cambio: fundido de entrada sobre el
  fondo viejo (invisible: es la misma imagen), `awww img --transition-type none` por debajo, el
  contagio, y fundido de salida cuando awww ha confirmado. Cualquier fallo sale con ≠ 0 y
  `wallpaper.sh` aplica el fundido de awww: el fondo cambia siempre. Una vez confirmado el relevo
  de awww, un fallo posterior (capa cerrada, error al dibujar) devuelve 0: el fondo ya está puesto
  y solo se corta el adorno.
- **Capa: `background`.** Hyprland apila la superficie de este proceso encima de la de awww (creada
  antes) y debajo de todo lo demás. Los avisos de fotograma llegan a la tasa del monitor, y la animación va a esa tasa **sin tope propio, a propósito**: es movimiento que el usuario sigue con la vista (ver «Recursos y fiabilidad» del `CLAUDE.md` raíz). Medido en eDP-1 (1920×1200 físicos, 0,8 s de contagio): a 60 Hz, 49 fotogramas («61 fps» en el log; el redondeo de contar ambos extremos); a 144 Hz, 115–116 fotogramas (144 fps) con el peor de 8–11 ms. Región de
  entrada vacía y zona exclusiva `-1`.
- **El recorte tiene que ser el de awww** (`--resize crop`: cubrir y recortar centrado,
  `imagenes::cubrir`). Otro recorte salta de encuadre al apartarse la capa.
- **Tamaño físico, no lógico.** El `configure` da el tamaño lógico y `wp_fractional_scale` la
  escala: eDP-1 1536×960 a 1,25 → búfer de 1920×1200, y `wp_viewporter` lo devuelve al lógico.
- **Redimensionar con `fast_image_resize` (u8, Lanczos3 = el filtro por defecto de awww), no con
  `image::resize_to_fill`.** Este último construye un intermedio `Rgba32F` de ancho de origen × alto
  de destino × 16 B (~121 MB con sekiro.jpg, 6300×3600) y el proceso pasaba de 216 MB y de 792 ms de
  carga. Se decodifica una vez por ruta distinta y se redimensiona una vez por tamaño distinto: dos
  monitores con el mismo fondo cuestan una decodificación.
- **Solo jpeg, png y webp** (features de `image`). Cualquier otro formato sale con 1 y awww hace su
  fundido. Un vídeo nunca llega aquí: `wallpaper.sh` pasa su primer fotograma (PNG).
- **Vigilante de carga: 2,5 s.** Un hilo hace `libc::_exit(1)` (no `exit`: los atexit de Mesa esperan a sus hilos y se cuelgan si el principal está atascado en el controlador) pasado ese tiempo salvo que la carga haya
  acabado (la marca se pone antes de adjuntar el primer búfer). Cubre un `awww query` o un
  roundtrip de Wayland colgados, que dejarían bloqueado `wallpaper.sh` y, con él, la cola
  serializada de AGS. Medido con un awww falso que duerme: rc 1 a los 2,507 s.
- **`pkill -x gigishell-transicion-fondo` no casa nunca**: el `comm` se trunca a 15 caracteres
  (`gigishell-trans`). `wallpaper.sh` mata por ruta completa con `pkill -f -- "$TRANSICION_BIN "`.
- **`swap_interval(0)` y ritmo por `wl_surface.frame`.** Con 1, Mesa bloquea el swap esperando un
  fotograma que no llega si una ventana a pantalla completa tapa la salida; `t` sale del reloj
  monotónico, así que la animación acaba a su hora aunque no se dibuje.
- **Brasa = `acentos[0]` de `~/.cache/gigishell/acento-fondo.json`** para el fondo nuevo, **sin
  mirar el sello** (limitación conservada a propósito: para un color de borde basta una paleta algo
  antigua); si falta, el píxel más cromático de la imagen ya redimensionada. Levantada a s ≥ 0,55 y
  l ∈ [0,62, 0,82].
- **`save_current` corre antes de la animación**, así que el `FileMonitor` de AGS sobre
  `wallpaper.json` (acento, resaltado de Orion) reacciona cuando la animación EMPIEZA, no cuando el
  fondo ya está del todo puesto.
- **awww tardío.** Si awww no confirma a tiempo la capa se aparta igual; `main.rs` espera al hijo y
  devuelve 0 si al final acaba bien, así que se ve el fondo viejo un instante tras el fundido de
  salida y luego un corte seco al nuevo.
- **Regla de capa `transicion-fondo-sin-anim`** (`hypr/gigishell/reglas.lua`, `animation = "none"`):
  sin ella Hyprland aplica `layersIn`/`fadeLayersIn` (~180 ms) a la capa nueva y, cuando awww
  cambia a los 130 ms, aún no es del todo opaca: un destello leve del fondo nuevo.
- **Arranque: desde el fondo predeterminado.** awww arranca en negro (`clear-cache`) y
  `wallpaper.sh` pone enseguida `hypr/fondo-predeterminado.jpg` (fuera de `Wallpapers/` para que el
  sorteo no lo elija; 3840 px de ancho, RGB) con `--transition-type none`; la animación es un cambio
  normal desde él. Si no se pudo poner, `--desde-negro`: el «viejo» es una textura 1×1 negra y se
  animan todas las salidas que awww conoce. Si el binario falla, el `grow` de awww.
- **Arranque: espera antes de animar, contada desde que arranca Hyprland** (`esperar_pantalla` en
  `wallpaper.sh`). Tras el último modeset el monitor aún resincroniza la señal sin que ningún
  cliente lo note: los avisos de fotograma llegan igual. Medido en el sobremesa (DP-3, arranque en
  frío y también entrando desde el saludador de SDDM): sin espera la animación acababa con la
  pantalla aún en negro. **No se puede detectar, así que es un número**: `esperaArranqueFondo` de
  `preferences.json` (Ajustes > Wallpapers > «Al iniciar sesión»). Sin él, automática: 2,8 s con
  algún monitor externo (equivale a lo que se vio bien) y 0 con solo un panel interno
  (eDP/LVDS/DSI). **Medirla**: con `medirEsperaArranque`, AGS enseña en el siguiente inicio un aviso
  (`ags/modulos/medicion-arranque/`) y guarda el tiempo hasta la primera tecla o clic (incluye la
  reacción del usuario, ~0,2–0,3 s: lado seguro); `wallpaper.sh` espera a que el aviso se cierre
  (tope 40 s) y anima con el valor nuevo. La edad de Hyprland sale de /proc (cadena de padres hasta
  `Hyprland`, starttime frente a uptime) y la calculan igual `wallpaper.sh` (`edad_hyprland_ms`) y
  `edadHyprland.ts`. La sospecha de que la regla comodín (8 bits) y la de `display.json` (10 bits)
  provocaban modesets extra quedó descartada: los dos modesets medidos ya fueron a 10 bits. Efecto:
  con monitor externo la barra aparece antes que el fondo de la sesión.
- **Medidas (eDP-1, 1920×1200 físicos):** carga 331–387 ms (awww query + Wayland + decodificar +
  redimensionar + mapas + EGL); 61 fps y peor fotograma 18–22 ms (medido con la duración original de 1,8 s; hoy dura 0,8 s);
  `wallpaper.sh` entero ~2,5 s con 1,8 s (~1,5 s hoy); con el fundido de awww, el script tarda ~0,12 s. RSS
  máximo 204–233 MB, transitorio (~2,5 s): ~107 MB son solo la iniciación de Mesa/EGL
  (`--comprobar`) y ~93 MB las dos decodificaciones completas vivas a la vez (la peor, sekiro.jpg,
  68 MB).
- Compila en `~/.cache/gigishell/cargo/transicion-fondo`, no en `target/` (ver `bin/CLAUDE.md`).
