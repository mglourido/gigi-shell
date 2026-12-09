# Tope de ventanas en mosaico por escritorio (`gigishell/limite-ventanas.lua`)

Pasadas unas cuantas ventanas el escritorio deja de ser útil (dwindle acaba con columnas de 200 px). El
módulo pone un techo (**8** por defecto) y, si una ventana nueva lo rebasa, la **mueve al primer escritorio
con sitio**. Hyprland no tiene esta opción (ningún `max_tiled_windows`, ni en el stub de la API Lua
`/usr/share/hypr/stubs/hl.meta.lua`); se implementa con `window.open` tipado + `hl.dsp.window.move`, sin
proceso vivo (no hay nada que `pkill`: basta `hyprctl reload`).

- **El límite es del mosaico, no de ventanas**: no cuentan ni se mueven las **flotantes** (un diálogo o un
  PiP no compiten por el layout), las **ocultas** (`hidden`, p. ej. tragadas por `swallow`) ni los
  escritorios **especiales**.
- **Se sigue a la ventana (`follow = true`)**, al revés que en `compactar.lua` y el anclaje: el peor fallo
  sería que la ventana que acabas de lanzar desapareciera en silencio a un escritorio desconocido. Con
  `SEGUIR = false` habría que avisar de algún modo o la app parecería no haber arrancado.
- **Con el anclaje hay que arbitrar, y el árbitro está en `anclaje.py`.** Si no, el tope apartaba la ventana
  de un escritorio lleno y el observador del anclaje la devolvía en silencio al de lanzamiento (tú en uno, la
  ventana en el otro, y la novena otra vez apretada). `_hueco_en()` de `anclaje.py` **replica el recuento de
  este módulo** (solo mosaico, sin flotantes ni ocultas, sin contarse a sí misma) y **no ancla si el destino
  está lleno**. Jerarquía: el lanzador decide dónde nace, el tope si ahí cabe, y manda el tope. **Si cambias
  el criterio de recuento, cámbialo en los dos sitios.**
- **Ajuste**: `maxVentanasEscritorio` en `preferences.json`. Ausente = 8; **≤ 0 lo desactiva** (hace falta
  esa vía porque el default es «encendido»). Se lee con `util.prefs()`: cambiarlo pide `hyprctl reload`. El
  barrido sube desde el escritorio actual hasta `WS_MAX` (20) y da la vuelta por debajo; uno que aún no existe
  cuenta como vacío. Sin sitio en ninguno, la ventana se queda donde estaba.
- Usa [`sin_smart_split`](mover-escritorio.md) al mover.
