# Vista de escritorios (SUPER+Tab)

El menú vive en `ags/modulos/vista-escritorios/` (su `CLAUDE.md` tiene el reparto de archivos, las medidas y lo que falta medir) y
captura con `gigishell-vista-escritorio --sesiones` ([`vista-escritorio/CLAUDE.md`](../../../vista-escritorio/CLAUDE.md)). Hyprland pone
cuatro piezas: el submap (abajo); `vista_en_vivo()` y `vista_en_vivo_fps()` en `gigishell/vista-en-vivo.lua`; y `gigishell/blur-suave.lua`.

## `render_unfocused_fps` es global

4 en reposo (`FPS_REPOSO`), 30 con el menú abierto (`FPS_VISTA`) y 60 con la vista grande. Subirlo no reprograma el tick pendiente, así que
una app ya vista espera a ese tick: de ahí un reposo de 4 fps y no de 1 (retraso de 95-260 ms frente a 112-953 ms; solo 3 medidas a 4 fps).
`render_unfocused_fps = 0` no se puede poner (el temporizador divide entre él). Con la vista cerrada se vuelve al reposo, también tras una
caída de AGS.

## Apps ocultas que dejan de pintar

Hyprland pone `SUSPENDED` de `xdg_toplevel` a toda ventana de un escritorio oculto cada vez que corre `updateSuspendedStates()` (cambiar de
escritorio, abrir o cerrar uno especial, mover ventanas o escritorios). `render_unfocused` no lo tiene en cuenta y kitty deja de dibujar hasta
perderlo; una ventana recién abierta en oculto aún no lo tiene, y por eso parecía aleatorio. Un `resize` relativo de 0,0 lo quita sin mover
nada (a pantalla completa, `set_prop min_size`) y se repite diferido 1 ms tras cada evento que lo recalcula, porque `workspace.active` se
emite antes. Sin la solución, 12 de 12 atascos en kitty; con ella, 0 de 50.

## Blur (`blur-suave.lua`)

No hay intensidad de blur por capa: `decoration.blur` baja de 6 y 3 pasadas a 3 y 2 mientras haya abierto un menú con `fondo-bloqueo`
(`estilos/_colores.scss`): escritorios, Ajustes y energía. Cada uno se registra con su nombre, para que cerrar uno no devuelva el blur fuerte
con otro abierto. Tres fallos sin error visible:

- **Sin `backdrop-filter` en el CSS no hay blur**: GTK 4.24 pide la región con `ext_background_effect` y en esa superficie Hyprland ignora la
  regla de capa (`CLayerSurface::shouldBlur`).
- **La vista espera el blur suave antes de enseñar su capa** (`ESPERA_MAX_BLUR_MS = 100` en AGS). Sin esa espera, los primeros fotogramas
  usarían el blur normal de toda la pantalla, que cuesta más. El límite mantiene la apertura acotada si `hyprctl` no responde.
- **Reponerlo al instante hace parpadear el cierre**: el fundido de salida de la capa dura ~150 ms y lo que se desvanece pasa de golpe a ser
  otra imagen (medido: el brillo saltaba de 23 a 25 a los 30 ms en vez de bajar de 23 a 18). Se repone a los 200 ms (`ESPERA_REPONER_MS`);
  hay que subirlo si se alargan `layersOut` o `fadeLayersOut` (`animaciones.lua`).
- **Si AGS cae con un menú abierto** el blur queda suave hasta que AGS vuelve a montar (cada menú se da de baja al arrancar) o hasta un
  `hyprctl reload`.

## Submap (`gigishell/vista-escritorios.lua`)

Define el submap `vista-escritorios`; `keybinds.lua` lo abre con SUPER+Tab (enlace tardío, por el envoltorio `bind`, que esquiva el bind sordo de
[`nop-binds.lua`](../ventanas/nop-binds.md)). Con SUPER pulsado, los binds de ratón de `keybinds.lua` son del submap normal: dentro del submap
no casan y el clic y la rueda llegan a la superficie de AGS (`src/keybinds/Manager.cpp` de 0.57.0: pulsación y rueda se emparejan con
`currentSubmap()`; sin bind que case, `passEvent` es true). Medido con `wtype`:

- **Un soltar se empareja con el submap que había al PULSAR la tecla** (`submapAtPress`), no con el de ahora. SUPER y el primer Tab se pulsan en el
  submap normal y se sueltan en este: un `release` definido solo dentro nunca llega, sin error, y el submap queda activo sin salida (solo
  llegaba `tab`). Solución: los soltados llevan `submap_universal = true` y cada callback comprueba `hl.get_current_submap()`.
- **`non_consuming` y `transparent`, los dos hacen falta**: sin `non_consuming`, el soltar se traga la pulsación de Tab/SUPER sueltos en el submap
  normal (es universal); sin `transparent`, pulsar Tab con SUPER sujeta «ensombrece» (`shadowBinds`) el release de SUPER.
- **`SUPER + Super_L` y `Super_L` solos** funcionan igual de bien solo cuando no hay otra tecla sujeta: se dejó `Super_L`/`Super_R` a secas (con
  `ignore_mods`).
- **SUPER soltado ANTES que Tab no emite release de SUPER** (con Tab sujeta el release de un modificador no casa con ningún bind; `Tab + Super_L` lo
  rechaza el parser: «Modifiers cannot appear after keys»). Se resuelve al soltar Tab: si `hl.is_key_down("Super_L")` y `("Super_R")` son falsos, se
  sale. Consecuencia: en ese orden el submap sigue activo hasta soltar Tab.
- Escape sale siempre; `hyprctl dispatch "hl.dsp.submap('reset')"` funciona con cualquier submap activo.
- Sin `repeating`, mantener Tab no repite `tab` (no simulable con `wtype`: un teclado virtual no autorrepite; se razona por el código, `scheduleRepeat`
  solo se arma con `BIND_FLAG_REPEAT`).

**Probar con `wtype`**: sus teclas llevan códigos propios y Hyprland resuelve los binds con la distribución real, así que no casa ningún atajo salvo
con `input:resolve_binds_by_sym` (`hyprctl eval "hl.config({input={resolve_binds_by_sym=true}})"`, se pierde con el siguiente reload). Con `-M logo`
solo se manda el modificador, sin evento de tecla: el release de SUPER se simula con `-P Super_L … -p Super_L`. Ejemplo: `wtype -P Super_L -M logo -P
Tab -s 300 -p Tab -s 200 -p Super_L -m logo`.
