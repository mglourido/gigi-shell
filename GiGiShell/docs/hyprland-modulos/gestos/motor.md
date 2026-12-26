# Motor de gestos: decisiones y trampas

Todos los valores salen de `Config` (`gestos/deteccion.py`) y de las constantes de `gestos/gestos.py`, que
documentan su medida; este fichero solo explica el porqué. Visión general: [README](README.md).

## El problema no es detectar, es no detectar de más

**El regreso de la mano no puede disparar el gesto contrario** (mueves a la derecha, vuelves al centro: es un
recorrido a la izquierda idéntico al aceptado). Dos mecanismos, ninguno pide nada al usuario:

- **Armar es instantáneo**: al confirmar la mano abierta se pasa a `ARMADO` y se **tira el trayecto** (solo
  hacía falta no arrastrar el movimiento de levantar la mano). La subida diagonal la descarta la dominancia
  horizontal (`|dx| ≥ 1,5·|dy|`).
- **Rearmar es por tiempo** (`cooldown_swipe`, 0,55 s), no por quietud, y al salir se vuelve a tirar el
  trayecto. Exigir que la mano se parara era el mayor estorbo del modo (impedía encadenar). Barrido con un
  golpe de ida de 0,25 s: con 0,35 s fallan los regresos de 0,55 y 0,70 s; con 0,45 s el de 0,70 s; con 0,55 s
  ninguno, con el mismo coste de encadenado que 0,45 s. Está en Ajustes: es una preferencia real.
- **`ventana_swipe` (0,35 s) es una velocidad mínima disfrazada** (0,20 de recorrido en 0,35 s = 0,57 anchos
  de cuadro/s). Más estrecha que la antigua (0,70) es estrictamente mejor: un golpe deliberado, incluso lento
  (0,55 s), sigue disparando y el regreso relajado ya no. Un swipe es un golpe seco; por encima de ~0,8 s para
  medio cuadro ya no cuenta.
- **Interactúa con la tolerancia a frames perdidos**: ambas están en segundos, así que a mitad de ritmo los
  mismos «3 frames» son el doble de tiempo. A 30 fps un swipe aguanta 8 frames perdidos; a 15 no llegaría a 3.
  Es una razón de que el ritmo por defecto sea 30 y de que los tests de huecos corran a `dt = 1/30`.
- **Centro de la palma, no la muñeca** (media de muñeca y cuatro nudillos): el landmark 0 es el más ruidoso
  del modelo y su temblor se traduce en velocidad aparente. **Dedo extendido = distancia a la muñeca, no
  coordenada Y**: con Y, una mano de lado (como se pone al hacer un swipe) da un recuento sin sentido.

## Pellizco, puño y mano abierta

Medido con `--calibrar` sobre una mano real (distribuciones cerradas):

```
             razón_pellizco   alcance_indice   dedos_extendidos
puño              0.26          0.78 – 0.80          0
pellizco          0.36          1.19 – 1.21          0
mano abierta      0.98          1.77 – 1.78          4
```

- **Un puño junta pulgar e índice igual que un pellizco** (en `razon_pellizco` el puño puntúa *más bajo*).
  Lo distingue **dónde** está la unión: `alcance_indice()` (punta del índice → muñeca, en unidades de mano).
  Se exige para entrar **y para seguir dentro**: cerrar la mano durante un arrastre lo suelta.
- **El corte (`alcance_indice_min` = 0,90) no va en el punto medio** (0,99): la calibración mide tu mejor pose
  sostenida, y el gesto real, de pasada y en movimiento, cae bastante más bajo. Los errores tampoco cuestan
  igual: un puño leído como pellizco agarra una ventana y se suelta abriendo la mano (reversible); un
  pellizco que no registra hace el gesto inutilizable. El corte se pega al lado estable (el puño) con un cuarto
  del hueco de margen. `--calibrar` aplica el mismo sesgo.
- **Veto de los cuatro dedos** (`dedos_veto_pellizco`): con cuatro dedos estirados no hay pellizco, sin
  depender de la distancia pulgar-índice (la mano abierta relajada y en movimiento baja mucho de 0,98). Es
  **cuatro y no tres**: un pellizco «de OK» (otros tres estirados) tiene que seguir funcionando. Subir
  `pellizco_entra` para dar margen al pellizco quitó margen a la mano abierta; ese margen lo da ahora
  `alcance_indice`.
- **Con el pellizco desactivado, una mano pellizcando queda como PUÑO**, no abierta: un pellizco real tiene los
  cuatro dedos recogidos como un puño.
- **Las medidas están clavadas como prueba** (`TestUmbralesContraManoREAL`, local), y reimplementa la
  decisión de `_postura_cruda` con números sueltos. **Una geometría sintética sirve para escribir la lógica,
  no para fijar umbrales**: un fixture que no se ha contrastado con una medida real es una suposición con
  `assert`.

## Un frame perdido no mata el gesto (`gracia_perdida`)

Perder la mano un frame es lo **normal** (con ~31 ms de exposición la mano en movimiento sale borrosa), y
fallaba justo en los frames del gesto («a veces va y a veces no»): `frame()` trataba un frame sin mano como
«la mano ya no está», tiraba el trayecto y volvía a `BUSCANDO` (1 frame perdido = 0 swipes + 0,40 s de
recuperación). Mientras el hueco sea menor que `gracia_perdida` (0,35 s), `frame()` **devuelve sin tocar nada**
(postura, trayecto, estado, arrastre). Pasada la gracia se cancela todo (si no, un recorrido de hace diez
segundos seguiría contando y la ventana agarrada no se soltaría).

- No hay gracia antes de haber visto una mano; **no se encadena** (`_visto_ultimo = None` tras darla por
  perdida; si no, un frame con mano cada medio segundo mantendría viva una sesión); los huecos breves
  tampoco rompen el gesto de espera.

## Detección: caras, umbrales y GPU

- **Una cara se detecta como mano con puntuación ~0,98**, igual que una mano real: **subir la confianza no
  filtra falsos positivos**. Los tres umbrales no valen lo mismo: detección **0,6** (adquirir; lo que frena
  caras), presencia 0,5 y seguimiento **0,3** (conservar una mano borrosa ya adquirida). Bajar la detección a
  0,4 era pedirle al detector que se creyera cualquier cosa.
- **`num_hands=2` + `elegir_mano()` por continuidad** (la candidata más cercana al centro de palma del frame
  anterior; sin referencia, por puntuación). Costó ~7 puntos de CPU. En la práctica casi nunca tiene que
  elegir: en modo VIDEO MediaPipe sigue la mano que ya tiene y solo reejecuta el detector de palmas al
  perderla, así que cara y mano **se alternan**, no compiten (cero frames con dos detecciones en una sesión
  real). Un falso positivo sin referencia previa puede colarse hasta que aparece la mano de verdad. Mide el
  resto con `--diagnostico` antes de escribir ningún filtro.
- **Delegado GPU con repliegue a CPU** (`USAR_GPU`): 16,2 ms frente a 29,7 ms por inferencia; en el demonio
  vivo, 30 fps a 720p, ~42 % de un núcleo frente a ~81 %. La inferencia es el 96 % del trabajo por frame:
  optimizar otra cosa es perder el tiempo. La GPU necesita un contexto GL utilizable, así que puede fallar (el
  fallo va a `~/.cache/gigishell/gestos.log`): un modo que no arranca es peor que uno lento.

## Cámara y rendimiento

- **OpenCV 5 no abre la cámara por nombre** (`VideoCapture("/dev/video0", CAP_V4L2)` avisa `can't be used to
  capture by name` y devuelve un capture cerrado); funciona el **índice** (`VideoCapture(N, CAP_V4L2)`).
  `Camara._abrir()` prueba las formas en orden.
- **720p exige pedir MJPG**: esta webcam publica YUYV solo hasta 640x480; sin `CAP_PROP_FOURCC` **antes** del
  tamaño, un `FRAME_WIDTH = 1280` se acepta, se ignora y `cap.get(3)` sigue en 640, sin error. Con MJPG, 720p
  cuesta lo mismo que 640x480 (el cuello es la cámara, ~29,4 fps) y da cuatro veces más píxeles al recorte de
  la mano; 1080p cuesta más y no aporta (MediaPipe reescala el recorte a 224x224).
- **Ritmo por defecto 30 fps** (`FPS_POR_DEFECTO`): la cámara entrega ~29,6 fps reales, y a 15 se tiraba un
  frame de cada dos, quizá el único nítido de un gesto rápido; además `frames_confirmacion` (3) baja de 200 a
  100 ms. Medido a 720p sin mano: 5 fps ≈ 24 %, 15 ≈ 50 %, 30 ≈ 90 % de un núcleo. **Mide con el proceso ya
  asentado** (la primera cifra, 129 %, incluía la carga del modelo y XNNPACK). Mandos: fps en Ajustes (15..30; por debajo un gesto rápido no se ve, y un valor guardado menor se sube)
  y el **bajón automático** a `FPS_DORMITANDO` (5) tras `SEGUNDOS_PARA_DORMITAR` (4 s) sin mano (también en
  espera); un arrastre en curso no dormita, y al aparecer una mano se vuelve al ritmo completo en el frame
  siguiente.
- **El hilo lector existe por el retraso, no por el rendimiento**: V4L2 encola frames y si la cámara entrega a
  30 y el bucle consume a menos, cada `read()` devuelve el más viejo (retraso fijo de décimas de segundo).
  `CAP_PROP_BUFFERSIZE` no es fiable, así que un hilo drena y guarda **solo el último**. El lector pasa dormido
  en el kernel (`grab()` bloquea 33 ms; decodificar cuesta 0,01 ms): la única palanca es la inferencia.
- **Exposición: no se puede bajar en esta cámara.** Forzar exposición manual corta (5–20 ms, `gain` hasta 4)
  deja la imagen en negro (brillo 15–28/255 frente a 131 en auto): la ganancia interna del modo automático no
  la replica `gain`. Con otra webcam con rango de ganancia sería lo primero que probar.
  `exposure_dynamic_framerate` = 1 puede bajar los fps con poca luz: primer sospechoso si va peor de noche.

## Pausas: puño y espera

- **Puño** (`NEUTRO`): pausa mientras lo mantengas; en cuanto abres la mano vuelve a estar armado.
- **Abrir y cerrar la mano dos veces** (`ESPERA`): pausa **enclavada**; baja las manos y trabaja tranquilo.
  - **Sobrevive a que la mano salga del cuadro** (único estado que lo hace; bajar las manos es lo que haces
    justo después de pedirla). **Entrar en espera suelta una ventana agarrada** (si no, nadie emitiría
    `arrastre-fin`). **Se cuentan cierres, no cuatro posturas**: para un segundo cierre hay que haber abierto
    la mano, así que contar `abierta → puño` en una ventana describe el gesto.
  - **Comparar con la postura del frame anterior NO funciona**: un cierre lento pasa por posturas
    intermedias (`OTRA`) que llegan a confirmarse (`ABIERTA → OTRA → PUÑO`), y el gesto fallaba justo cuando
    se hace despacio. Se compara con la última postura **relevante** (abierta o puño). Perder la mano borra esa
    referencia, y la lista de cierres se vacía al disparar.
  - **El suelo de `ventana_doble` (1,8 s) lo pone `frames_confirmacion`**: son cuatro cambios de postura de 3
    frames cada uno (a 15 fps ya 0,8 s solo confirmando, ~1,6 s con intermedias). Con 1 s el gesto sería
    imposible. Es el primer número que tocar si cuesta que entre.
  - **La espera no libera la cámara ni ahorra batería**: sigue habiendo inferencia por frame. Solo deja de
    actuar; para recuperar webcam y núcleo hay que apagar el modo. La señal es el glifo de la barra.

## Dos pellizcos rápidos: flotar o volver al mosaico

Alterna `hl.dsp.window.float({action='toggle', window=…})` sobre la ventana activa. El arrastre se adapta
solo (`_iniciar_arrastre` lee `floating` al agarrar).

- **`flotar` se emite antes del `arrastre-inicio` del mismo frame**, con una pausa de 60 ms (Hyprland rehace el
  reparto al sacar o meter una ventana; sin ella el arrastre leería la geometría anterior y empezaría con un
  salto). Dispara **al empezar el segundo pellizco**, no al soltarlo, para que ese mismo pellizco ya arrastre.
- **`action='toggle'` en TABLA**: con la cadena `'toggle'` Hyprland tira el argumento **y también el selector
  `window`**, y alternaría la ventana activa en vez de la pedida (pasaría desapercibido hasta que el foco cambie
  a mitad de gesto).
- **Lo difícil es no detectarlo mientras arrastras** (soltar y reagarrar para recolocar la mano es
  constante). Un **toque** es un pellizco breve (`tap_pellizco_max`, 0,45 s) **que no llegó a mover la
  ventana**: hacen falta las dos condiciones (la duración sola deja pasar un tirón corto que sí recolocó; «no
  movió» sola, un agarre largo sin mover la mano). **El pellizco que cierra un par no siembra otro**: sin esa
  guarda, tres toques seguidos disparaban dos veces y la ventana entraba y salía sola.

## Mover ventanas

**`hypr.py` habla directamente con el socket** `$XDG_RUNTIME_DIR/hypr/$HIS/.socket.sock` (única pieza del repo
que lo hace; el resto usa `hyprctl`, válido para un solo disparo): este demonio manda una orden **por frame**
durante un arrastre. Medido: 0,05 ms por llamada frente a 7,38 ms con `hyprctl` (148×; a 15 fps, 110 ms/s en
`fork`+`exec`).

- **El pellizco NO saca la ventana del mosaico.** Ponerla a flotar para darle coordenadas movía bien pero una
  ventana fuera del mosaico no vuelve a recolocarse sola: el escritorio quedaba desbaratado tras cada gesto. El
  modo lo decide **la ventana**, leyendo `floating` una vez al agarrar:

  | la ventana está… | se le pide | porqué |
  | --- | --- | --- |
  | en mosaico | `recolocar()`: pasos discretos por dirección | su posición la decide el layout |
  | ya flotando | `mover()`: posición absoluta | para eso sirve flotar |

  `movewindow <dir>` sobre una flotante la estampa contra el borde (`[764,3]` → `[0,3]` → `[0,0]` con dos
  órdenes), por eso hay dos caminos.
- **`recolocar()` manda tres órdenes**, la secuencia de SUPER+SHIFT+flecha de `keybinds.lua`:
  `layout('preselect <dir>')`, `window.move({direction=…, window='address:0x…'})`, `layout('preselect none')`.
  Sin el `preselect`, dwindle reinserta junto a un punto focal 1 px más allá del borde y el lado del corte sale
  del cuadrante del vecino (con tres o más ventanas no coincide con la dirección pedida). El `preselect none`
  limpia el override cuando un `movewindow` no mueve nada (la ventana ya está en ese borde): en un gesto pasa
  constantemente y la siguiente ventana que abrieras nacería en esa dirección.
- **El reanclaje convierte los pasos en un arrastre**: tras cada paso el ancla se mueve a donde está la mano
  (si no, una mano quieta a tres pasos seguiría cumpliendo el umbral y la ventana se iría al infinito).
  `intervalo_paso` (0,28 s) es la otra mitad: cada paso provoca un reparto con animación, y sin él un gesto
  rápido encadenaba varios antes de verse ninguno.
- **`w.at` y `w.size` de `HL.Window` son de solo lectura y MIENTEN al comprobarlo**: asignarlos responde
  `attempt to modify read-only hl object` solo en la respuesta cruda del socket; un `pcall` devuelve
  `ok=true, err=nil`. Ni `pcall`, ni código de salida, ni `hyprctl` lo delatan. La forma correcta es
  `hl.dsp.window.move({x=…, y=…, window='address:0x…'})` (absoluto, sin `relative`: cada orden recoloca desde el
  ancla y un frame perdido no descoloca nada). **Sobre una ventana en mosaico no hace nada y responde `ok`**:
  el retorno no sirve para descubrir si era flotante; mira `floating` antes.
- **El arrastre nativo con warp del cursor NO funciona**: `hl.dsp.window.drag()` sigue el movimiento *real* del
  puntero, no los saltos de `hl.dsp.cursor.move` (la ventana no se mueve ni un píxel) y acepta **cualquier**
  argumento respondiendo `ok` (`{nonsense=1}`). En las pruebas dejó tres ventanas flotando, una fuera de
  pantalla: si lo tocas, comprueba `floating` en `hyprctl clients`.
- **`monitors` mezcla dos sistemas** (solo para el camino flotante): `width`/`height` son píxeles físicos (y sin rotar:
  con `transform` 90°/270° hay que intercambiarlos) y el
  `at`/`size` de una ventana, lógicos (1920x1200 a escala 1,25 → escritorio útil 1536x960). Acotar contra el
  físico dejaría la ventana 384 px fuera sin error. `geometria_monitor()` divide por la escala y descuenta
  `reserved`. El acotado deja siempre un cuarto de la ventana (mínimo 80 px) dentro: flotante y fuera de
  pantalla no se recupera con el ratón.
- **`fullscreen` es un modo** (0 nada, 1 maximizada, 2 pantalla completa): solo la 2 impide arrastrar. Con
  `if v.get("fullscreen")` quedaría fuera cualquier ventana maximizada.
