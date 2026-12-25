# Anclar las ventanas al escritorio donde las lanzaste (`anclaje.py` + los dos lanzadores)

Abres una app, te vas a otro escritorio mientras carga y la ventana aparece donde estás, no donde la
abriste. `hypr/scripts/anclaje.py` es el motor y `lanzar-anclado.py` el **único camino de lanzamiento**:
**Orion** lo llama directamente (`ags/modulos/orion/data/launch.ts`) y **rofi** (`rofi-launch.py`,
SUPER+SPACE) a través de `-run-command`/`-run-shell-command`. El detalle del diseño está en el docstring de
`anclaje.py`.

## Tres mecanismos, y el orden importa

1. **Regla de exec: la ventana nace ya en su escritorio.** `lanzar-anclado.py` lanza con `hyprctl dispatch
   exec [workspace N silent] <cmd>`. Corregir con un `movetoworkspacesilent` al llegar el `openwindow`
   dejaba un frame mapeado en el escritorio equivocado (medido: `openwindow>>…,2` + `movewindow>>…,1`
   frente a `openwindow>>…,1` sin `movewindow`). **`silent` es obligatorio** (sin él, lanzar algo destinado
   a otro escritorio te arrastraría allí) y no rompe el foco al lanzar en el escritorio actual.
   - **Rofi también la usa**: el modo `drun` sí respeta `-run-command` (y `-run-shell-command` para
     `Terminal=true`), medido en rofi 2.0. **Desde 2.1 hace falta `drun { gio-launch: false; }`**
     (lo pone `rofi-launch.py`): si no, lanza por GIO e ignora `-run-command` sin dar error. Le pasa `lanzar-anclado.py --argv` el argv **ya troceado** (rofi
     resuelve las comillas del `Exec`) y en el cwd del `Path=`; por eso `--argv` reconstruye la línea con
     `shlex.join` (juntar con espacios perdería las comillas) y antepone un `cd` (Hyprland lanza la app y
     no heredaría el cwd). Si el envoltorio falta, `rofi-launch.py` no pasa las plantillas y rofi lanza a su
     manera: sin anclar, pero abre. Al probar con `-auto-select`, espera un poco: rofi sale en cuanto lanza.
2. **Anclaje temprano en el compositor (`gigishell/anclaje-temprano.lua`) para las ventanas posteriores.**
   La regla solo cubre la **primera** ventana: LibreOffice abre una splash que gasta la regla del exec, y
   Writer nace en el activo. La regla no da más de sí (su token caduca en 1 s;
   `misc.initial_workspace_tracking = 2` borra el token al cerrarse la splash; una regla de usuario no
   casa por pid). La salida: `window.open` se emite síncrono dentro de `mapWindow()`, antes de dibujar
   ningún frame. Al fijar la identidad, `anclaje.py` registra el pid con `GiGiShell.anclar_pid(pid, ws)` y
   el módulo mueve ahí toda ventana cuyo proceso cuelgue de él (medido: `openwindow …,1` y `movewindow
   …,9` con 1 ms de diferencia). La pista del ejecutable (regla 0, abajo) también vive aquí: cada
   lanzamiento registra su espera con `GiGiShell.esperar_lanzamiento()` antes del `exec`. **A un destino
   lleno no trae nada** (recuento compartido en `util.en_mosaico()`), y el registro caduca a los 20 s por
   si el observador muere.
3. **Observador (`anclaje.py`), la red**: escucha el socket de eventos hasta 15 s (`TIMEOUT`, medido sobre
   el peor caso real: Steam, tres ventanas, la última a los 10 s), deduce la identidad de la **primera
   ventana nueva** (`initialClass` + pid) y solo ancla lo que coincida en clase o cuelgue de ese árbol de
   procesos (sin eso se llevaba cualquier diálogo ajeno que naciera en ese tiempo). Cubre lo que no casa
   por pista ni pid (solo por clase, con parpadeo), splashes y la rama `urgent`, que trae al escritorio
   actual una app single-instance ya abierta.

Apps de una sola ventana y arranque instantáneo (`UNA_VENTANA`: kitty, foot, Alacritty, WezTerm) cortan la
observación al anclar su ventana. **No metas ahí nada con splash o ventanas auxiliares**: la segunda quedaría
sin anclar.

## Varios lanzamientos a la vez

Dos lanzamientos en menos de 15 s = dos observadores vivos que pelean (te cambias de escritorio, abres una
app y aparece en el anterior). Cada observador publica su identidad en
`$XDG_RUNTIME_DIR/gigishell-anclaje/` (clase `Registro`) y, antes de anclar, `cede()` reparte por orden:

0. Un lanzamiento que **aún espera su primera ventana** y cuyo programa casa con ella se la queda (el más
   reciente si hay varios). La **pista** es el nombre del ejecutable sacado del comando
   (`/usr/lib/firefox/firefox %u` → `firefox`, saltando `env` y `VAR=x`), comparada con el `comm` del
   proceso (truncado a 15 caracteres) o con su clase. Hace falta por Firefox relanzado antes de 15 s: la
   ventana del segundo lanzamiento la crea el proceso del primero y por pid se iba al escritorio del primero.
1. Si no, una ventana que cuelga del árbol de procesos de un lanzamiento es de ese (las ventanas tardías de
   Steam siguen con Steam aunque lances kitty).
2. Si no, se la queda el lanzamiento más reciente que la reclame.

`urgent` solo la atiende el más reciente. `lanzar-anclado.py` crea su registro **antes** del `exec`. Una
pista de un envoltorio genérico (`sh -c …`, `flatpak run …`) no casa con nada.

## Ajustes y límites

Ninguno de los dos scripts es un daemon: nacen en cada lanzamiento, leen el ajuste y mueren (no aplica la
advertencia de los `*-monitor.sh`).

- **`anclarVentanasRofi`** en `preferences.json` (Ajustes > Personalización > Ventanas y escritorios),
  ausente = activado. **Una sola clave para los dos lanzadores**: es una función para quien la usa. El nombre
  dice «Rofi» por historia; renombrarla apagaría el anclaje en silencio donde ya está escrita. Desactivado,
  **tampoco se pone la regla**.
- **`traerVentanaUnica`** (mismo fichero, ausente = activado) decide si un relanzamiento single-instance
  trae la ventana existente. Independiente de la anterior: el anclaje decide dónde nace una ventana
  **nueva**; este, qué pasa cuando la app no crea ninguna. Apagado, la ventana queda donde estaba (urgent).
  Dolphin no entra aquí: abre otra ventana salvo que ya muestre esa carpeta (`abrir-gestor-archivos.sh`).
- **Cede ante el [tope de ventanas](limite.md)**: `_hueco_en()` comprueba que el destino quepa (mismo
  recuento) y, si está lleno, no ancla. Los clientes se piden una sola vez por ventana nueva (un solo
  instante, un solo fork de `hyprctl`).
- **Fallos hacia «se abre sin anclar», nunca «no se abre»**: sin socket, sin Hyprland o con un `dispatch`
  rechazado se relanza por `sh -c`. `hyprctl` no señala un dispatch rechazado en el código de salida (responde
  `ok` por stdout): mirar solo el `returncode` daría por bueno un fallo.
- **Lado de la barra**: un traslado silencioso no emite `notify::clients` (altas y bajas), así que
  `ags/modulos/barra/escritorios/Escritorios.tsx` escucha además `client-moved`
  (ver [`ags/modulos/barra/CLAUDE.md`](../../../ags/modulos/barra/CLAUDE.md)).
