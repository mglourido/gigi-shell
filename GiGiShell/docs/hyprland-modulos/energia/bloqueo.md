# Bloquear la pantalla: `bloquear.sh`

**`hyprlock` no se llama nunca directamente.** Los cinco sitios que bloquean la sesión entran por
`hypr/scripts/bloquear.sh`: `lock_cmd` de `hypridle.conf`, `lock_screen()` de `idle-action.sh`, la
acción `bloquear` de `gigishell/boton-apagado.lua`, el botón de `ags/modulos/menu-energia/acciones.ts`
y la [suspensión falsa](../../suspension-falsa.md). El script avanza la cola de fondos y hace
`exec hyprlock`.

- **El sorteo del fondo no puede vivir en `hyprlock.conf`**: hyprlang no sustituye comandos (el
  `cmd[update:N]` es del widget `label`; `background` no lo admite), así que la ruta debe estar
  escrita antes de que hyprlock lea su config.
- **El enlace del fondo no lleva extensión, a propósito.** `background.path` apunta a
  `~/.cache/gigishell/hyprlock-fondo`, un symlink que `fondo-bloqueo.py` reapunta a un
  `.jpg/.jpeg/.png/.webp` de `Wallpapers/`. Funciona porque hyprlock 0.9.6 carga imágenes con
  hyprgraphics, que usa libmagic y decide el formato por los bytes. Si algún día cambia el cargador,
  el fallo sería mudo (fondo negro, bloqueo por lo demás correcto). Vive en la caché porque no es
  preferencia de nadie; la cola barajada también (no repite antes de agotar una vuelta y continúa los
  pendientes tras desbloquear). Si el fondo tiene corrección de imagen en su ficha de Orion, el
  enlace apunta a su copia ajustada (`fondos-preparados/`, ver `docs/hyprland-modulos/fondos/README.md`);
  si no se puede preparar, al original.
- **La selección no puede impedir el bloqueo** (carpeta vacía, sin Python, caché sin escritura): se
  bloquea igual con el fondo anterior o sin fondo. Un bloqueo que no se pone por no hallar una imagen
  deja la sesión abierta.
- **La guarda de instancia única es una sola, y está en el script** (`pidof hyprlock`): hyprlock no
  la tiene y duplicarlo pasa solo (el listener bloquea a los 11 min y `before_sleep_cmd` bloquea al
  suspender). `bloqueado()` en `boton-apagado.lua` es una copia redundante a propósito: ahí también
  evita abrir el menú de energía por debajo del bloqueo.
- **El `exec` final es necesario**: si el script se quedara de padre, `pidof hyprlock` no vería nada y
  la guarda dejaría de proteger la siguiente llamada.
- **AGS no ejecuta con shell**: `execAsync` parte la cadena con `GLib.shell_parse_argv`, que no
  expande `~`. La acción del menú de energía va envuelta en `sh -c '…'`; sin él el botón no bloquearía
  nada. `hypridle.conf` sí pasa por shell y lleva la `~` pelada.

## Tarjeta del tiempo

`hyprlock-tiempo.conf` se añade solo si `datetime.json` permite la ubicación y guarda coordenadas
válidas (`tiempo-bloqueo.py disponible`). Open-Meteo se consulta tras aparecer el bloqueo y cada diez
minutos; sin red la tarjeta indica que el dato no está disponible.

## Tres fallos seguidos bloquean la cuenta y hyprlock no lo dice

`/etc/pam.d/hyprlock` pasa por `system-auth`, que lleva `pam_faillock` (de fábrica `deny=3`,
`unlock_time=600`): tras tres intentos fallidos rechaza **también la contraseña correcta** durante
10 minutos. hyprlock 0.9.6 solo manda el `PAM_ERROR_MSG` a su log, así que `$FAIL` dice
«Authentication failed» y parece que la contraseña está mal.

Una etiqueta de `hyprlock.conf` llama cada segundo a `hypr/scripts/hyprlock-faillock.sh`, que lee el
contador con el mismo criterio que el módulo y, mientras dura el bloqueo, **tapa el campo** con la
cuenta atrás. Tapa y no desactiva: hyprlock no puede ignorar el teclado desde la config, pero lo que
se teclee entonces no cuenta (`pam_faillock authfail` no apunta fallos con la cuenta ya bloqueada).
Las medidas de la tapa están en el script y hay que repetirlas si cambia el campo o la fuente.
Desbloquear antes desde un TTY: `faillock --user $USER --reset`. El contador vive en `/run`; reiniciar
también lo borra.

## Primera tecla tras despertar

Con la pantalla apagada, Hyprland puede usar la primera tecla para activar DPMS antes de entregarla al
bloqueo, y tras suspender hay [un fallo abierto en hyprlock](https://github.com/hyprwm/hyprlock/issues/499)
por el que la primera pulsación puede perderse con la pantalla ya visible. No simules teclas ni toques
PAM para compensarlo.

**hyprlock carga lo que imprime `reload_cmd`, no lo que apunta el enlace:** `fondo-bloqueo.py` tiene que imprimir el
destino (la copia corregida), o al rotar se pierde la corrección de imagen del fondo.
