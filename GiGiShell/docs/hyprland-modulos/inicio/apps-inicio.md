# Apps al inicio (`inicializador/apps-inicio.sh` + Ajustes > Apps al inicio)

La **lista es dato** (`~/.config/gigishell/apps-inicio.json`, la escribe AGS) y quien la **ejecuta** es
`inicializador/apps-inicio.sh`, al que `gigishell/autostart.lua` llama a **t=3,5**.

- **La lista no vive en `autostart.lua`**: un error de sintaxis ahí deja la sesión sin atajos salvo
  `SUPER + Q` ([`hypr/CLAUDE.md`](../../../hypr/CLAUDE.md)), precio absurdo por una preferencia personal. En
  el config solo queda el **momento**.
- **No corre «antes de Hyprland»**: una app gráfica necesita `WAYLAND_DISPLAY`. Lo que se gana es que la
  lista sea independiente del config del compositor.
- **t=3,5, y las apps escalonadas entre sí** (`RETARDO_ENTRE`, 2 s). Son lo más caro del arranque (cada
  una con su runtime y GL): a t=0 competirían con AGS por el driver, y media docena a la vez es la
  avalancha que el calendario evita (aquí el usuario la puede crear con tres clics). La primera no espera:
  el retardo global ya lo pone el `sleep 3.5` del punto de llamada.
- **Una vez por sesión, con marca en `$XDG_RUNTIME_DIR/gigishell/`** que lleva el
  `HYPRLAND_INSTANCE_SIGNATURE` (cambia con cada arranque del compositor, no con una recarga):
  `hyprctl reload full-reset` repite el autostart y sin guarda abriría un segundo Spotify. La marca se
  escribe **al final** y solo si `jq` leyó la lista (antes, un JSON ilegible contaría como «ya lanzó»).
  `--forzar` se la salta; `--probar <id>` lanza una sola entrada (activa o no, sin tocar la marca) y es lo
  que hay detrás del botón ▶ de cada fila.
- **El shell escribe la lista y no la lanza**: si AGS abriera las apps, dejarían de arrancar justo en la
  sesión en que el shell falla. «Probar» pasa por este mismo script, no por su propio `sh -c`: probar por
  otro camino no prueba el real.

## Cada app nace en su escritorio

Por regla de exec, no moviéndola después: `hl.dsp.exec_cmd(cmd, {workspace='N silent'})`, la misma técnica
que [anclaje](../ventanas/anclaje.md); se aplica al **mapear**, sin el frame en el sitio equivocado.
`silent` **solo existe como regla de exec** (medido: `[noinitialfocus]` no lo es y la ventana roba el
foco). Por eso «Sin llevarte a él» está muerto en la UI mientras no haya escritorio fijado, y el modelo lo
apaga al guardar si vuelve a «Donde estés» (`normalizarAppInicio`, `ags/servicios/aplicaciones/appsInicioModelo.ts`,
con prueba).

**No se ofrece abrir al scratchpad**: el atajo del especial se retiró de `keybinds.lua` y el scratchpad se
destruye al quedarse vacío (`misc.close_special_on_empty`), así que una app enviada ahí no tendría vuelta.
«En otro escritorio, en silencio» es la versión alcanzable de «minimizada».

## Lanzamiento

- **Tres caminos, los tres medidos**: `hyprctl` no señala un dispatch rechazado en su código de salida
  (responde por stdout y sale 0), así que se mira la **salida**: forma Lua → `dispatch exec "[reglas]
  cmd"` legacy → `setsid sh -c` sin regla. «La app se abre donde sea» es mejor que «no se abre».
- **El comando viaja byte a byte**: cada entrada sale de `jq` en **base64** y se reparsea (con `@tsv`, una
  barra invertida o un tabulador llegarían alterados sin error); después va en un literal de cadena Lua
  escapando `\` y `'` (misma función que `lanzar-anclado.py`).
- **Saneado** (`sanearComando`, puro y con prueba): se quitan los códigos de campo de la Desktop Entry
  (`%U`, `%F`, `%i`…), porque la app recibiría un `%U` literal, y se aplana a una línea (un salto de línea
  no rompe el comando: lo convierte en dos). Una sola pasada, porque `%%` es un porcentaje escapado.

## Convive con el escáner de apps

t=3,5 cae dentro de la ventana de 30 s del [escáner](escaner-apps.md). Con `escanerAppsInicio` activado,
te llevará al escritorio de estas apps al cerrar su ventana, lo que deshace el «sin llevarte a él». No es un
fallo: son dos funciones con intenciones opuestas.
