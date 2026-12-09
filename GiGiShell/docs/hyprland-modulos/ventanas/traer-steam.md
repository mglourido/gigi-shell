# Traer aquí la ventana single-instance de Steam (`gigishell/traer-steam.lua`)

La lista de amigos y los chats de Steam son single-instance: si ya hay uno abierto en otro escritorio y lo
pides desde la ventana principal, Steam reutiliza el existente. Con `misc.focus_on_activate = false`
(`gigishell/ventanas.lua`) Hyprland solo lo marca **urgent**: «hago clic y no pasa nada» cuando la ventana
sí respondió, en un escritorio que no miras.

El `urgent` de [`anclaje.py`](anclaje.md) solo vigila lo lanzado desde el lanzador, durante su ventana de
observación. Pedir un chat desde la UI de Steam no pasa por ahí, de ahí este módulo, que engancha
`hl.on("window.urgent")` de forma permanente.

## Trampas de la API (todas silenciosas)

- **`HL.Window.workspace` parece escribible y no lo es**: `w.workspace = ws` se acepta, devuelve `ok` en
  `pcall` y la ventana se queda donde estaba (medido con objeto y con id crudo). La vía es el dispatcher.
- **El error de `hl.dsp.window.move` miente por omisión**: enumera `direction`, `x+y(+relative)`,
  `workspace`, `into_group`, `out_of_group`, pero `window` también se acepta. Sin selector `move` actúa sobre
  la activa, hay que enfocar antes y se ve el parpadeo del escritorio yendo y viniendo; con selector, un solo
  dispatch y la vista no se mueve. El `focus` posterior es solo determinismo.
- **Enfocar y elevar son dos cosas.** Enfocar una flotante no la sube en el z-order: con otra flotante
  solapada en el destino llega enfocada pero tapada (medido con `grim`: solo tras `bring_to_top()` cambió
  el píxel). La secuencia termina siempre en `bring_to_top`, también en la rama «ya estaba aquí». Desde 0.57
  `bring_to_top` **no admite selector** (un argumento es un error de runtime): va `focus` y después
  `bring_to_top()`.
- **El puntero saltaba al centro de la ventana por culpa de `move`** (medido: de 348,765 a 650,500; `focus`
  y `bring_to_top` no lo tocan). Se arregla con **`cursor.no_warps = true`** en `gigishell/input.lua`,
  global a propósito: el salto molesta igual venga de donde venga (anclaje, atajos de foco).
- **La clave `silent` no existe en `move`** y se ignora sin error: se usa `follow = false`. Aquí no hay salto
  porque la ventana urgente por definición no es la activa.

## Cuándo actúa

- **Acotado a `class = "steam"`** a propósito: generalizar lleva cualquier ventana que pida atención al
  escritorio del usuario («ventanas que aparecen de repente y se van solas»), y un `urgent` puede venir de un
  diálogo de fondo.
- **Desde 0.57 `urgent` no basta** (#16205): `_NET_WM_STATE_DEMANDS_ATTENTION` también lo dispara en X11, y un
  chat que pide atención parecería un pedido tuyo. El módulo exige además que la **ventana activa sea de
  Steam**.
- **El menú de la bandeja es la excepción, para cualquier app**: pulsar en él no da foco a la app, así que
  AGS llama a `GiGiShell.traer_pedido_bandeja()` (`ags/modulos/barra/bandeja/BotonElementoBandeja.tsx`) y se
  abre un margen de 5 s en el que se trae **una sola** ventana urgente, sea de la clase que sea (el id de
  bandeja no tiene por qué coincidir con la clase). Límite: si otra app pide atención en ese margen, viaja
  ella; pulsar una entrada que no abre nada abre el margen igualmente.
- **Fail-open hacia no hacer nada** (todo en `pcall`): el peor caso es el comportamiento previo. Los
  escritorios especiales (`id <= 0`) quedan fuera. Los callbacks tienen timeout de 100 ms: nada que espere.

## Reglas de ventana de Steam (`gigishell/reglas.lua`)

`steam-ventanas-secundarias` las hace flotantes **sin `size` ni `center`**: Steam pide su geometría por
ventana y `persistent_size` no sirve porque Hyprland no recuerda el tamaño de ventanas X11. `steam-avisos`
fija los avisos (`notificationtoasts_*`) abajo a la derecha: desde 0.57 (#16336) una ventana X11 que abre en
0,0 la coloca el compositor. **Falso negativo**: flotar a mano una ventana ya mapeada en mosaico le deja la
geometría del tiling (casi media pantalla) y parece que la regla fuerza «tamaño máximo»; júzgala con una
ventana recién abierta.
