# Que una ventana no acabe estrujada (`gigishell/reparto-ventanas.lua`)

**El problema es el primer cálculo de tamaño.** dwindle parte siempre la ventana objetivo (por defecto la
última con foco del escritorio), así que cuatro terminales seguidas dan una progresión geométrica
(medido en 2032x1098: **1014 · 504 · 252 · 250**). Este módulo decide en `window.open_early` (antes de
colocarla, único momento sin cirugía sobre el árbol) **qué se parte** y **por qué lado**; las mismas ocho
terminales salen a **504x547** cada una.

**Dos palancas, y la primera sola no basta.**

1. *Qué*: se enfoca la ventana en mosaico **más cercana al ratón de entre las que aún dan una mitad
   decente** (dwindle usa la última enfocada: enfocar es la única forma de redirigir el corte; el foco lo
   recupera la ventana nueva al mapearse).
2. *Por dónde*: `preselect` fija el **eje** (del lado largo del objetivo: ancha → vertical, alta → apila) y
   el **lado** (mitad donde está el ratón). Hace falta porque con `smart_split` el eje sale del cuadrante
   del cursor, y al lanzar desde Orion o rofi el cursor está donde lo dejaste: el eje salía a suertes
   (enfocar la mayor sin arreglarlo dio ocho tiras de 2032x134). `preselect` gana a `smart_split` y a
   `force_split`, así que no se toca `smart_split`, que sigue mandando en el arrastre.

   Al **mover a otro escritorio** `preselect` no basta: ver [sin_smart_split](mover-escritorio.md).

- **La cercanía al ratón es el segundo criterio**: primero se filtran las candidatas cuya mitad da la talla
  y entre ellas gana la más cercana (a igual distancia, la mayor). Elegir solo por cercanía devuelve el
  problema, porque el hueco pegado al cursor suele ser la rendija recién creada. Si ninguna pasa
  (escritorio lleno), manda la mayor. `hl.get_cursor_pos()` existe y devuelve `{x, y}`.
- **La segunda ventana de un escritorio va siempre al lado** (`preselect right`), la única regla forzada.
  Por el camino de los mínimos no puede salir (la peor mitad de una ventana a pantalla completa da la talla
  y el módulo se apartaba), y el eje lo decidía el cuadrante del cursor: dos franjas horizontales, la peor
  forma en un panel apaisado y distinta en cada arranque. El eje se fija; el lado (derecha) es convención
  para que la ventana existente no se mueva. Va **antes** de `repartoVentanas` y vale también en un escritorio que
  no se ve (abajo). Se apaga con `segundaVentanaAlLado: false`.
- **Es prevención, no una rejilla**: mientras el sitio natural dé un tamaño razonable no interviene. El
  listón se mide sobre la **peor mitad posible** del objetivo natural (partirlo por su lado corto), porque
  la real depende del cursor y no se puede consultar desde el config. Dos de 1014x1098 → peor mitad
  507x1098, cabe; cuatro de 1014x547 → 1014x273 < 320 → interviene.
- **En un escritorio que no se ve, a partir de la tercera no se hace nada**: enfocar en un escritorio oculto arrastra
  la vista a él, y corregir solo el eje allí sale peor (ocho terminales dieron 123x133 frente a las tiras de 252x1098 de
  dwindle a secas).
- **Límites**: no redistribuye lo ya abierto. Las reglas estáticas (escritorio, flotar) ya están aplicadas en
  `open_early`, así que `ventana.workspace` es el definitivo. Si aun así la ventana no consume la intervención
  (agrupada), se deshace en `window.open` (`preselect none` + devolver el foco), y una red de 2 s cubre que
  `window.open` no llegue: **un `preselect` sin consumir se lo come la siguiente ventana que abras**. Con el escritorio lleno interviene igual (partir la mayor por su lado largo es lo
  menos malo); quien decide que ya no cabe nadie es [`limite-ventanas.lua`](limite.md), que corre después.

## Al soltar una ventana arrastrada

Aquí el destino lo eligió el usuario, así que se le quita sitio a los vecinos: si la ventana cae por debajo
de los mínimos se ensancha con `resizeactive exact` (el hueco sale de **encoger al vecino**). Solo se pide el
mínimo: pasarse crearía otro estrujón (medido: un drop de 2032x273 sale en 2032x320 y el vecino baja de 547 a
223).

- **La detección son dos binds más** sobre `SUPER + mouse:272` (normal y `{release = true}`) que llaman a
  `GiGiShell.reparto_arrastre_inicio/fin`. Hyprland ejecuta todos los binds de una combinación, así que
  conviven con el `bindm` nativo. Es `release`, **no** el `drag` que `keybinds.lua` advierte que se come el
  primer arrastre.
- **Al pulsar no se valida nada**: el `bindm` nativo ya se ejecutó y la ventana está **flotando** (así dibuja
  Hyprland el arrastre). Descartar lo flotante ahí hacía que la foto no se tomara nunca y todo esto no hiciera
  nada, sin error. Las comprobaciones van al soltar; una ventana que ya flotaba se descarta entonces.
- **El press guarda la geometría para distinguir arrastre de clic** con **tolerancia de 16 px**: un clic sin
  desplazamiento tampoco deja la geometría intacta (las proporciones bailan unos píxeles, medido 223 → 220), y
  con `==` un clic podía ensanchar la ventana.
- **`at` y `size` de `HL.Window` son tablas `{x=, y=}`, no arrays**: `v.size[1]` devuelve `nil` en silencio,
  el área sale 0 y toda comparación de tamaño es cierta (el módulo no intervenía nunca, sin error).
- El drop llama a `hl.dsp.window.resize` **sin `window =`** (redimensiona la activa) y comprueba antes que la
  activa siga siendo la soltada. En 0.57.1 `resize` ya respeta `window =`; dirigirlo por dirección permitiría
  quitar la comprobación, pero no está medido con `exact = true`, que es lo que usa el drop.

## Ajustes

En `preferences.json`, sin UI, leídos con `util.prefs()` (una vez por ejecución del config: cambiarlos pide
`hyprctl reload`): `repartoVentanas` (ausente = activado, se comprueba `== false`), `segundaVentanaAlLado`
(ídem), `anchoMinimoVentana` / `altoMinimoVentana` (ausentes = 480x320; los dos a 0 lo desactivan).

**`hl.dsp.layout(...)` actúa sobre el escritorio activo del monitor con foco, no sobre el de la ventana que se abre,** y
no da error. Para la segunda ventana de un escritorio oculto (lanzamiento anclado a otro) o de un monitor sin foco, en
vez de `preselect` se apaga `smart_split` y se pone `force_split = 2` de `open_early` a `window.open` (con la red de
2 s): dwindle saca el eje de la forma de la única ventana. El apagado es global, así que comparte contador con
[sin_smart_split](mover-escritorio.md) (`retener_smart_split`): quien lo use entre medias no lo enciende antes de hora.
