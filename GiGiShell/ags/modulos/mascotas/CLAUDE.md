# CLAUDE.md: mascota de la barra

`Lagarto.tsx` (ventana, ratón, paneles) · `LienzoLagarto.ts` (dibujo) · `estado/comportamiento.ts` (qué hace, lógica pura) · `estado/paneles.ts` (esquivar paneles) · `assets/generar_lagarto.py` (sprites).

- **Los sprites no se editan a mano**: `python3 assets/generar_lagarto.py` (necesita Pillow y NumPy, solo para desarrollar) regenera `lagarto.png` y `lagarto.json` a la vez. Un gesto nuevo es una entrada en `A` y su nombre en el tipo `Gesto`.
- **El paso va atado al dibujo**: las patas apoyadas retroceden 10 celdas por ciclo de 8 fotogramas (16 corriendo) y `CELDAS_POR_PASO` avanza lo mismo. Si cambia uno sin el otro, patina.
- **El alto de la barra se mide** (`altoBarra()`), no se copia de `BAR_HEIGHT`: ese es un mínimo CSS y la barra real medía 39 px, así que con un margen fijo de 37 el lagarto quedaba metido dentro.
- **`barTopMargin()` devuelve un accessor, no un número**: usado sin `.get()` en `margenEn` el margen salía `NaN`, GTK lo tomaba como 0 y, al abrir Quick Settings, la mascota saltaba encima de la barra en vez de bajar al borde del panel (issue #395). El único aviso es «Accessor implicitly converted to a primitive value» en la consola.
- **El lienzo ocupa la ventana y no se mueve; se mueve el dibujo.** Con un `Gtk.Picture` desplazado por márgenes, `GestureDrag` medía sobre un widget que huía bajo el puntero. Durante el arrastre, además, la región de entrada es la franja entera: recortada al cuerpo iba por detrás del puntero.
- **Colgarlo con un clic termina solo y cada vez distinto** (`ratoColgado`: de no mover las manos a varias vueltas, unos 4 s de media; `recogerse` a veces falla, dos veces como mucho). Sin salida parecía averiado, y con 18 s también.
- **Consumo**: un temporizador por fotograma con la duración de ese fotograma, no uno fijo. Simulando 24 h salen ~3 despertares/s de media (antes, 11 fijos aunque estuviera parado). El recorte de entrada admite 8 px de desfase andando, porque rehacerlo mide, habla con el compositor y pide otro frame.
- **Nada de desplazamientos del cuerpo menores que una celda, ni giros de pocos grados** en el generador: cada fotograma se redondea distinto y bailan píxeles sueltos en la boca y el borde. Por eso al andar solo se mueven las patas, colgado solo los brazos y los ojos, y la cabeza (`cabeza`) y el cuerpo al arrastrarlo se desplazan celdas justas.
- **Un clic espera 300 ms** antes de colgarlo por si llega el segundo (doble clic: se agacha). Colgado no espera: el clic solo puede recogerlo.
- **`agobio`** cuenta los cuelgues forzados y baja uno cada 12 s; pasados dos, cada cuelgue puede acabar en susto (`asustarse`). Mientras `asustado`, los clics se ignoran a propósito; arrastrarlo sí funciona y al soltarlo suele seguir asustado.
