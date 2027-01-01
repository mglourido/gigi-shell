# Screencast monitor (`screencast-monitor.sh`)

Detecta que **algo captura la pantalla** y lo publica en `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/screencast.json`
(`{active, checkedAt, sources:[{kind:"share"|"record", app}]}`), escrito atómicamente con `jq` + tmp/`mv` y
**solo cuando cambia el conjunto de fuentes** (compartir dos horas no reescribe el fichero). Lo consume
`ags/servicios/pantalla/captura.ts` mediante la fuente de archivos JSON de AGS; ausente = nada captura
= icono oculto. Sin `jq` o `pw-dump` sale sin escribir.

- **El memo de «ha cambiado» arranca con un centinela, no vacío**: si arrancara vacío, el primer sondeo sin
  nada capturando se compararía consigo mismo y no escribiría, dejando el JSON de la sesión anterior (un
  «Discord compartiendo» sobrevivía al reboot y el icono se quedaba encendido).
- **Un coordinador, dos mecanismos**, porque las formas de capturar no comparten señal:
  - **Compartir pantalla** (Discord, OBS, Zoom, navegadores) pasa por `xdg-desktop-portal-hyprland`, que
    crea un nodo PipeWire `Video/Source`. `pw-mon -p` alimenta un filtro `awk` que recuerda ids de
    nodos/enlaces de vídeo y descarta el resto; tras cada ráfaga espera **300 ms sin otra señal** y solo
    entonces ejecuta un `pw-dump` (no uno por línea).
  - **Grabar en local** (`wf-recorder`, `gpu-screen-recorder`, `wl-screenrec`, `obs`) usa wlr-screencopy y
    **no toca PipeWire**: no hay señal, así que se sondea `pgrep` cada 3 s (un solo `pgrep` con alternancia;
    `comm` se trunca a 15 caracteres). Se confirma el primer argumento en `/proc/PID/cmdline`.
- El coordinador usa `lib/screencast-pipewire.sh`, `lib/screencast-procesos.sh` y
  `lib/screencast-estado.sh`. El estado publicado se recuerda tras mover el JSON al destino,
  de modo que un fallo de escritura se reintenta.
- **Filtro de PipeWire, medido** (no supuesto): el nodo del portal es `node.name ==
  "xdg-desktop-portal-hyprland"` (no `xdpw-stream-*`). La webcam también es `Video/Source`
  (`v4l2_input.*`), así que excluir `v4l2_*`/`libcamera*` es obligatorio. El nodo debe estar **`running` o
  tener un link `active`**: Discord/Electron deja un nodo `idle` huérfano al terminar y contar su existencia
  mantenía el icono. La app consumidora se resuelve siguiendo el link (`link.output.node` → `link.input.node`
  de un `Stream/Input/Video`); su nombre sale de `application.name // node.name //
  application.process.binary // "Pantalla"` (`application.name` viene **vacío** en ese nodo).
- **El trap `TERM` mata al coproceso y a sus hijos** (`pw-mon`, `awk`) y borra el JSON. El coproceso corre con
  un argv propio (`gigishell-screencast-events`): si heredara `screencast-monitor.sh`, el `pkill -f` del
  toggle mataría padre e hijo a la vez y podría dejar `pw-mon` huérfano.
- **Config**: `screencastIndicator` en `preferences.json` (ausente = activado), leído al arrancar; el setter de
  AGS aplica el maestro en caliente (`pkill` + borrar el JSON al apagar, re-exec al encender).

Sin PipeWire `pw-mon` muere nada más arrancar: la resuscripción espera a la siguiente pasada, o sería un bucle sin freno.
