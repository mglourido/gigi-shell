# Portapapeles y selectores de rofi (`clipboard-history.sh`, `limpiar-portapapeles.sh`, `miniatura-portapapeles.sh`, `rofi-control.sh`, `rofi-launch.py`, `emoji-picker.sh`)

`clipboard-history.sh start` arranca el watcher (`wl-paste --watch cliphist store`) con **`setsid --fork`**, no con `exec`:
queda reparentado a init y sobrevive a quien lo lanzó (Hyprland y AGS llaman a `start`; con `exec` moría con AGS). Dos
patrones de proceso con roles distintos: uno general (cualquier `-max-items`) detecta y **sustituye** un watcher con un
límite antiguo sin perder el historial (`stop` no vale: también hace `cliphist wipe`), y uno exacto (límite actual) cubre
«ya corre bien, no hacer nada».

## Selector (`picker`, SUPER+V)

Una segunda pulsación cierra el selector. Con el historial desactivado, no se abre. Al desactivarlo desde
Ajustes, `stop` cierra solo el selector del historial, detiene el watcher y borra la base de cliphist.
La preferencia se lee de `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/preferences.json`, igual que en AGS.

`rofi-control.sh` identifica el lanzador de apps, el historial y los emojis mediante los argumentos de Rofi.
Los tres selectores comparten la espera a que el proceso anterior libere el pidfile cuando se cambia de selector.
Orion consulta ese mismo control para relevarse con el lanzador de apps. El historial y los emojis pueden abrirse
sobre Orion para insertar texto en su buscador.

Con un rofi abierto, Orion no recibe clics: rofi pide el teclado en modo exclusivo de layer-shell y rofi 2.x no
permite pedirlo «a demanda». La única salida es `-normal-window`, descartada porque lo convierte en una ventana
normal (mosaico, animaciones de ventana).

`lib/filas-portapapeles.awk` adapta la salida de `cliphist list` al formato de Rofi. Conserva el ID en una columna
oculta y distingue imágenes binarias, rutas de imagen y texto. Trabaja por bytes al decodificar las rutas
`file://` y omite las miniaturas de rutas que puedan alterar cómo Rofi interpreta `--preview-cmd`.
`lib/portapapeles.rasi` define la disposición de la fila y el placeholder.

El selector admite entradas del historial. Cancelar deja intacta la selección activa. Al elegir una entrada,
`lib/portapapeles.sh` guarda la salida binaria de `cliphist decode` en un fichero temporal privado y solo llama a
`wl-copy` cuando la decodificación termina correctamente.

## Pegar tras cerrar la app que copió (`persistir`, `wl-clip-persist`)

En Wayland el portapapeles no es un búfer del compositor: lo sirve **la app que copió**, y al cerrarse la selección queda
vacía. cliphist ya la había guardado (la entrada sale primera en SUPER+V) pero `wl-paste` responde `Nothing is copied`.
Pasa con lo que se cierra justo tras copiar (Orion, rofi, diálogos). `wl-clip-persist --clipboard regular` copia cada
selección nueva y la sirve él. Va **fuera** de la preferencia de historial (con él apagado el fallo es el mismo) y
**después** de `limpiar-portapapeles.sh al-iniciar` en el autostart. Solo la selección normal: re-servir también la
primaria interfiere con seleccionar texto. El watcher la ve dos veces, pero cliphist deduplica.

## Miniaturas y limpieza

- `miniatura-portapapeles.sh` no crea ficheros intermedios ni caché: canaliza `cliphist decode` a ImageMagick con límites
  de memoria/mapa/disco (128 MiB/0/0) y escribe en la ruta que espera Rofi.
- `limpiar-portapapeles.sh` tiene `limpiar` (directa, p. ej. AGS) y `al-iniciar` (autostart; respeta
  `limpiezaPortapapelesAlIniciar`). Borra primero la selección activa (`wl-copy --clear`) y **después** el historial
  (`cliphist wipe`): si el watcher capturara el clear como entrada nueva, el wipe posterior se la lleva.
