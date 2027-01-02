# Config Lua: GPU, pantalla, dispositivos, idioma y arranque

Mapa de directorios y orden de carga: [`../../hypr-estructura.md`](../../hypr-estructura.md). Aquí
solo el porqué de las decisiones que no se ven en el código.

## Perfil de GPU

Se carga un único módulo de `hypr/gigishell/gpu/`, el que nombra `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil`
(fichero local fuera del repo; lo escribe el instalador y nunca pisa uno existente).

- `integrada.lua` no configura nada **a propósito**: es la forma explícita de decir «Intel o AMD
  sola, nada que ajustar». Con el fichero ausente, `gpu.lua` no distingue eso de «no lo he elegido»
  y avisa en pantalla en cada inicio de sesión.
- `laptop-hibrida.lua` tampoco exporta nada, así que sirve igual con la NVIDIA apagada por MUX/BIOS.
  El perfil lo elige siempre el usuario; nada lo cambia según el estado de la dGPU.

## JSON de AGS → Lua

AGS **no genera Lua**: escribe JSON en `~/.config/gigishell/` y los módulos lo leen con
`util.leer_json`. **Clave o fichero ausente = no se aplica nada** (nunca un valor de fábrica que
cambie algo sin que nadie lo pida en otra máquina).

| Módulo | Lee | Escribe Ajustes desde |
|---|---|---|
| `dispositivos.lua` | `devices.json` | `ags/servicios/dispositivos/service.ts` |
| `pantalla.lua` | `display.json` | `ags/servicios/pantalla/service.ts` |
| `env.lua` | `datetime.json` (clave `locale`) | Ajustes > Región, fecha y hora |

- **`dispositivos` se carga después de `userprefs` para pisarlo.** Sus defaults espejan
  `DEFAULT_DEVICE_SETTINGS` y solo entran por clave ausente o de tipo raro (AGS ya escribe el JSON
  normalizado). De ahí sale también el tema del puntero ([puntero](../puntero/README.md)).
- **`pantalla` emite un `hl.monitor` por entrada de `monitors`, después de `monitores.lua`**, cuya
  única regla es el comodín (modo preferido, escala 1). Las specs van por `desc:` (estable entre
  reconexiones, a diferencia de `DP-1`) y una spec concreta gana al comodín. Si Hyprland no leyera
  el JSON, cada `hyprctl reload` devolvería la pantalla a modo preferido y escala 1 (240 Hz → 60 Hz,
  1.25 → 1) sin que AGS se enterase: no hay señal de recarga.
  **Por eso `saveMonitorPref` escribe síncrono** (`saveDisplayConfigNow`) y no por el debounce de
  2 s del resto de `display.json`: un `reload` justo tras tocar la resolución releería el JSON viejo
  y desharía el cambio.
- **`env` no emite ningún `hl.env` sin `locale`** y manda el `LANG` de la sesión. Un idioma de
  fábrica cambiaría el de la sesión sin que nadie lo pida.
- **`render.cm_enabled` está desactivado a propósito**: `hyprsunset` posee la CTM de KMS para la luz
  nocturna, y el color management de Hyprland encima lava la imagen.

## Arranque escalonado

`hypr/gigishell/autostart.lua` es la fuente del calendario; la tabla de tiempos está en
[`../hypr-estructura.md`](../../hypr-estructura.md). Las decisiones que condicionan su orden están aquí:

- **Todo cuelga de `hl.on("hyprland.start")`**, equivalente exacto de `exec-once`: se dispara una vez
  por sesión y un `hyprctl reload` no lo repite. El código de nivel superior de un módulo sí se
  re-ejecuta en cada reload (de ahí `GiGiShell.daltonismo()` al final de `hyprland.lua`).
  `hyprctl reload full-reset` vuelve a ejecutar el autostart; relanza AGS aparte al cambiar su código.
- **Escalonado**: lo visible o lo que no puede perder eventos va a t=0; eventos a t=1–3,5; sondeos
  a t=4–5,5; lo caro (updates, `boot-healthcheck`, firmas) a t=5–10; `limpieza-arranque.sh` a t=15.
  Todo está en pie a los 15 s. Cada script tiene un segundo distinto: con el mismo `sleep` para
  todos, la avalancha solo se movería unos segundos.
- **Son `sleep N &&`, no `hl.timer`**: un `hyprctl reload` cancela los timers pendientes (medido), y
  una recarga en los primeros segundos se llevaría el arranque sin un solo error.
- **El fondo va delante del shell, por gusto y no por coste**: se prefiere ver el escritorio vestido y
  que la barra entre encima, antes que una barra flotando sobre el vacío. El orden inverso se probó y
  se descartó. Tiene un peaje: `awww-daemon` y el primer render de GTK4 (GSK) inicializan la GPU a la
  vez (medido en caliente: 935 ms del `exec` a la barra, unos 500 de ellos en GSK). Lanzar AGS antes
  lo recupera, a cambio de ver la barra antes que el fondo. No merece la pena buscar ahí el CSS, los
  indicadores de la barra ni los paneles: medidos, apenas pesan. La espera de `wallpaper.sh` antes de
  animar (con monitor externo la barra sale antes que el fondo de la sesión) está en
  [`transicion-fondo/CLAUDE.md`](../../../transicion-fondo/CLAUDE.md).
- **El retardo vive en la llamada, no en el script**: AGS relanza `screencast-monitor` y
  `updates-monitor` desde sus interruptores de Ajustes, y un `sleep` interno haría que encender el
  interruptor pareciera roto. Excepción: `gigishell-eventd` se escalona por dentro (sus monitores del
  journal no pueden retrasarse sin abrir una ventana ciega; Descargas y SMART sí). Ver
  [seguridad](../seguridad/eventd.md).
- **`limpieza-arranque.sh` lanza la limpieza automática con `nice -n 19` + `ionice -c 3`**: cede ante
  el usuario en vez de dar tirones. «Ejecutar ahora» va a prioridad normal (alguien espera).
- CachyOS tiene una regla genérica para `gjs`, el intérprete que ejecuta la barra. Si se eligió
  priorizar el panel durante la instalación, `ags/scripts/arrancar.sh` hace que Ananicy identifique
  ese proceso como `gigishell-ags` y le aplique la regla propia de `nice -6`. El intérprete
  conserva la ruta de `ags.js` que usa el autostart para recuperar una instancia colgada.
- **Editar un `*-monitor.sh` no afecta al proceso vivo**: bash ya tiene el bucle parseado, así que
  sigue ejecutando el código anterior sin ningún aviso («mi cambio no hace nada» horas después).
  Tras editar: `pkill -f ~/.config/hypr/scripts/<x>-monitor.sh` y relanzar (`setsid nohup … &`), o
  `hyprctl reload full-reset`. Ojo al comprobar: `battery-monitor` y `temp-monitor` salen solos con
  su toggle a `false` en `preferences.json`; `disk-monitor` es de una sola pasada y `wifi-monitor`
  sale en silencio sin hardware wifi. Que no salgan en `ps` no significa que fallen.

### Relanzar AGS

- La cadena compila `out.css` antes de iniciar AGS: el shell lo carga desde la caché y `ags run` no
  lo recompila.
- `ags quit` confirma el cierre cuando responde, pero puede quedar bloqueado si la instancia no
  atiende IPC. `timeout 2` limita esa espera; `pkill` es el respaldo antes del nuevo `ags run`, que
  si encuentra una instancia viva actúa como cliente y puede devolver código cero sin reemplazarla.
- El `sleep 0.3` solo corre cuando `pkill` encontró un proceso. `MALLOC_ARENA_MAX` se prepara antes
  del lanzamiento porque glibc lo lee al arrancar; AGS lo quita después para que no pase a sus hijos.
- El tope de arenas sale de Ajustes > Personalización > Comportamiento (`limiteArenasMemoria`; 9 = sin
  límite) y **de fábrica va sin tope**. Medido paginando apps en Ajustes: 254 MB sin tope, 211 con 3 y
  195 con 2; pero con 2 hay microtirones al abrir Orion, Ajustes y las notificaciones, que el banco a
  60 Hz no detectó.
