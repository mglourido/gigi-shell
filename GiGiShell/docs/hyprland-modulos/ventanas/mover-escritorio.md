# Mover una ventana a otro escritorio sin desordenarlo (`sin_smart_split`)

**Mover desordenaba el escritorio destino, y la culpa no era del módulo que movía.** Para dwindle un
`movetoworkspace` no cambia de sitio: **saca la ventana de un árbol y la reinserta en otro**, como si
naciera allí. Parte la última enfocada del destino y, con `smart_split`, el eje sale del **cuadrante del
cursor** sobre ella. En un drop es lo que quieres (acabas de señalar con el ratón); al mover con el
teclado el cursor está donde lo dejaste hace diez minutos: el eje sale a suertes y **repetido** (mientras no
muevas el ratón la misma tecla parte siempre igual): tiras de pantalla completa en vez de rejilla.

Medido en instancia anidada (monitor 1014x1082, destino con una ventana a pantalla completa, cursor rancio
en el borde izquierdo): sin envoltorio dos columnas de 497x1082; con envoltorio 998x539 + 998x539. Con el
cursor en (500,5) las dos salidas son idénticas: el envoltorio solo cambia el resultado cuando `smart_split`
iba a elegir un eje distinto al del lado largo.

**`preselect` no sirve aquí**, aunque arregle SUPER+SHIFT+dirección y la ventana nueva
([reparto](reparto.md)): con `smart_split` activo un `preselect right` antes del `movetoworkspace` (incluso
en el mismo `hyprctl --batch`) da exactamente el mismo resultado que sin él; el override solo lo consulta el
camino de ventana nueva.

La palanca es **apagar `dwindle:smart_split` mientras dura la inserción** y volver a encenderlo:
`sin_smart_split(accion)` en `gigishell/ventanas.lua`, donde vive la tabla `dwindle` (el valor restaurado no
es un literal copiado que se quede obsoleto).

- El restaurado va en `pcall` **siempre**: dejarlo apagado por un fallo de `accion` sería un cambio
  permanente y mudo (el arrastre dejaría de responder al cuadrante hasta el siguiente `reload`).
- El apagado es global mientras dura la llamada: la acción tiene que ser **corta y síncrona** (sin timers ni
  esperar eventos). La única excepción es [reparto](reparto.md), que lo sostiene de `window.open_early` a
  `window.open` con red; por eso `retener_smart_split` cuenta quién lo pide y solo el último lo enciende.

**Lo usan los caminos que mueven ventanas sin un ratón señalando el destino**, y ninguno más (el arrastre sí
tiene ese ratón: es la razón de que `smart_split` esté puesto):

| camino | qué mueve |
|---|---|
| `keybinds.lua`, SUPER+SHIFT+número | la ventana activa |
| `compactar.lua` | el escritorio entero, ventana a ventana (el que más lo necesita: el destino se reconstruye entero y el cuadrante rancio se aplicaba a cada corte) |
| `limite-ventanas.lua` | la que rebasa el tope |
| `scripts/anclaje.py` | la recién lanzada, a su escritorio de lanzamiento |

- **`anclaje.py` va por `hyprctl eval`, no `dispatch`**: necesita ejecutar una closure en el estado Lua del
  config, donde vive el global `GiGiShell`. `eval` no devuelve valores (siempre responde `ok`): el script
  mira el stdout, no el código de salida.
- **Sin el envoltorio mueve igual**: llegar desordenada es mejor que no llegar. Los consumidores Lua hacen
  `pcall(require, "gigishell.ventanas")` y repliegan a «ejecuta la acción tal cual» (un error aquí deja la
  sesión sin atajos).
