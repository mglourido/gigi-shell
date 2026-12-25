# Portapapeles (`clipboard-history.sh`, `limpiar-portapapeles.sh`, `miniatura-portapapeles.sh`)

`clipboard-history.sh start` arranca el watcher (`wl-paste --watch cliphist store`) con **`setsid --fork`**, no con `exec`:
queda reparentado a init y sobrevive a quien lo lanzó (Hyprland y AGS llaman a `start`; con `exec` moría con AGS). Dos
patrones de proceso con roles distintos: uno general (cualquier `-max-items`) detecta y **sustituye** un watcher con un
límite antiguo sin perder el historial (`stop` no vale: también hace `cliphist wipe`), y uno exacto (límite actual) cubre
«ya corre bien, no hacer nada».

## Selector (`picker`, SUPER+V)

Es un toggle de Rofi: una segunda pulsación lo cierra; con el historial desactivado no abre nada. **Con OTRO rofi abierto
(SUPER+SPACE, emojis) no se limita a cerrarlo: lo cambia por el portapapeles**, y `rofi-launch.py` y `emoji-picker.sh`
hacen lo mismo hacia el suyo. Cada selector se reconoce por su línea de comando (`rofi -dmenu -display-columns 2` /
`rofi -show drun`, y el tema `emoji-grid.rasi` para emojis, cuya línea arma rofimoji): **esos argumentos y ese nombre son
contrato**. Hay que **esperar a que el rofi anterior salga** antes de lanzar el nuevo: rofi guarda un pidfile con cerrojo y
con otro vivo se niega («Rofi already running?») y sale con 1.

Con Orion (issue #342): abrir el lanzador de apps cierra Orion y viceversa (lo hace AGS en `ags/modulos/orion/state.ts`);
el portapapeles convive con él (sirve para pegar en su buscador). Con un rofi abierto Orion no recibe clics (rofi pide el
teclado en exclusiva); se deja así. El AWK que arma la lista distingue imágenes binarias (miniatura vía
`miniatura-portapapeles.sh`), rutas de imagen en texto (decodificando `file://` con sus `%XX`) y texto, conservando el ID
de `cliphist` en una columna oculta. Cancelar (Esc) sale con 0 sin tocar el portapapeles (un `wl-copy` vacío pisaría lo
copiado).

**rofi mete `{input}` en `--preview-cmd` sin escapar**: una ruta con comillas, `\` o caracteres de control no se ofrece
como miniatura, o un texto copiado elegiría dónde escribe ImageMagick. Y solo se decodifica una selección que sea una
entrada de la lista (`id<tab>…`): lo tecleado a mano vaciaría el portapapeles.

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
