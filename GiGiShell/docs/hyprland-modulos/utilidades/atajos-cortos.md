# Utilidades cortas de un solo uso

- **`GiGiShell.daltonismo(modo)`** (`gigishell/daltonismo.lua`): aplica o quita un shader de pantalla
  (`decoration.screen_shader`) para protanopia/deuteranopia/tritanopia. Sin sondeo: lo invoca AGS al cambiar el ajuste
  (`hyprctl eval`) y `hyprland.lua` en cada arranque/recarga para restaurar `modoDaltonismo` de `preferences.json`; sin
  argumento lee esa preferencia en el momento, sin caché (`util.leer_json`, no `util.prefs()`).
- **`GiGiShell.compactar()`** (`gigishell/compactar.lua`): renumera los escritorios ocupados a IDs consecutivos desde 1,
  moviendo ventanas en silencio y siguiendo al escritorio activo. Sale sin hacer nada si no hay ventanas. Es el motor del
  [escáner de apps](../inicio/escaner-apps.md) con dos o más escritorios destino (los IDs deben releerse **después** de
  compactar). Al ser Lua síncrono el resultado está disponible al volver (0,2 ms), sin la carrera que tenía el script.
- **`GiGiShell.toggle_orion()`** (`gigishell/orion.lua`): comprueba el ajuste maestro `orion` de `preferences.json` y, si
  está desactivado, no manda nada (no hay ventana registrada que responda). Luego `pedir-ags.sh toggle-orion` y solo si falla
  cae a `ags toggle orion` (cubre la ventana de una recarga en que el config en disco ya cambió y la instancia de AGS aún
  no). Era `toggle-orion.sh`; el inline ahorra un fork de bash y otro de jq por pulsación. La llamada a AGS **sigue saliendo
  a un shell** (`hl.exec_cmd`, asíncrono): un `ags request` en el callback del bind lo bloquearía y los callbacks tienen
  100 ms. Ausente = activado, así que la comprobación es `== false` explícito (un `nil` debe dejar pasar). Fail-open hacia
  «el atajo funciona».
- **`GiGiShell.toggle_gaps()`** (`gigishell/keybinds.lua`, junto a su bind): alterna gaps/borde/rounding a 0 (modo compacto) y
  de vuelta. **Los valores de vuelta se LEEN de `gigishell/ventanas.lua`**, que exporta la tabla `aspecto` (`gaps_in`,
  `gaps_out`, `border_size`, `rounding`) con la que se configura y es el **único escritor** de esas cuatro claves (una
  copia literal «replícalo si lo cambias» no da error al incumplirse: el toggle «restauraba» un espaciado que ya no era el
  tuyo). El `require` va en `pcall` con repliegue a los valores de siempre (`NORMAL`): un error ahí dejaría la sesión sin
  atajos. `border_size` entra en el ciclo (el diseño de hoy lo tiene a 0). El estado vive en una `local` de Lua, no en un
  fichero: un `hyprctl reload` resetea a la vez el flag y los gaps.
- **`wallpaper.sh`**: aplica fondos; **no decide cuál** (eso es [`wallpaper-select.py`](../fondos/README.md)). Modos: sin
  argumento (arranque, respeta `randomOnStart`), `--random`, `--auto` (reevaluar franja, lo llama el planificador de AGS),
  `--grupo <id>` y `<ruta>`. `current` y `currentGroup` de `~/.config/gigishell/wallpaper.json` los escribe **siempre este
  script** tras aplicar un fondo y `randomOnStart` lo escribe **siempre AGS**: cada lado hace read-modify-write conservando
  los campos del otro. `.randomOnStart // true` sería incorrecto (el `//` de jq trata un `false` real como ausente). Si el
  selector falla se repliega al `shuf`; `--auto` **no** se repliega (sin saber qué franja rige, sortear sería un cambio a
  destiempo: que no pase nada es el fallo correcto).
