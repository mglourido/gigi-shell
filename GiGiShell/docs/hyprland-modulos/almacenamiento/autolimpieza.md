# Autolimpieza (`hypr/scripts/limpieza-arranque.sh`)

**No es un daemon.** `limpieza-arranque.sh` corre **una vez** desde el autostart (`sleep 15 && …`) y su camino normal
es una lectura y un `if`: un solo `jq -n --slurpfile` abre configuración y estado y emite una línea TSV con todo lo
que hace falta decidir. Medido: **2,9 ms** y cero procesos residentes cuando no toca. `command -v` y `printf '%(%s)T'`
son builtins (sin `jq` el script sale; sin `date`). El `df` del umbral solo corre si hay umbral configurado.

La primera versión era `limpieza-monitor.sh`, un bucle de `sleep 3600`: hasta **15 `jq`** por pasada (uno por clave y
por cada una de las 11 acciones) más un `df`, casi siempre para decir «todavía no toca» (con 24 h de intervalo, 23 de
cada 24 despertares no hacían nada) y con un bash residente por sesión.

**Lo que se pierde, deliberadamente**: un equipo encendido durante días no autolimpia hasta el siguiente inicio de
sesión. Se acepta: lo que se borra (caché de paquetes, journal, temporales, miniaturas) crece con el **uso**, no con el
reloj, y `--ahora` (botón «Ejecutar ahora», que se salta intervalo y umbral) cubre el caso raro. Si hiciera falta
comprobación periódica, el sitio es un timer de `systemd --user`, **no** volver al bucle (un timer duerme sin proceso).

## Estado y configuración

- **Configuración**: `~/.config/gigishell/almacenamiento.json` (lo escribe `servicios/disco/preferencias.ts`),
  releída en cada pasada. La autolimpieza nace **apagada y con todas las casillas sin marcar**, al revés que
  `security.json` (allí los defaults deciden si algo se *vigila*; aquí, si algo se *borra sin preguntar*). **No hay
  proceso que relanzar al tocar el interruptor**: `setAutoLimpieza` solo escribe `auto`, que leerá el siguiente arranque.
- **Si la configuración no se entiende** (no es un único objeto JSON) no se sabe qué estaba marcado: no se borra nada y
  se avisa (`limpieza.config-ilegible`), en vez de salir en silencio. Las limpiezas manuales que no dependen de ella
  siguen funcionando (ver `almacenamiento/CLAUDE.md`). Un `jq` fallido también puede venir de la caché de estado; por
  eso antes de culpar a la configuración se comprueba sola.
- **Marcas en `~/.cache/gigishell/limpieza.json`**, no en el JSON de configuración (AGS lo reescribe entero con
  `replace_contents` y se la llevaría): `ultima` (la única que cuenta para el intervalo: la ponen la autolimpieza del
  arranque y «Ejecutar ahora»), `ultimaAuto` (solo la del arranque) y `ultimaManual` («Ejecutar ahora» desde el script y
  cualquier botón suelto de «Liberar espacio», que anota AGS en `servicios/disco/registroLimpieza.ts` sin tocar
  `ultima`). Son lo que enseña la cabecera de la tarjeta (cuánto falta para que el intervalo deje de frenarla, que
  ocurrirá en el primer inicio de sesión posterior a esa hora, y las dos últimas fechas). El script reescribe el
  fichero entero con `printf`, así que lee las otras marcas en el mismo `jq`; un fichero antiguo sin `ultimaAuto` la
  hereda de `ultima`.
- **La marca se pone ANTES de limpiar**: si algo se cuelga se pierde un ciclo, en vez de relanzar la limpieza en
  cada inicio de sesión. **El umbral se mira después del intervalo y sin tocar la marca**: con disco holgado no hay
  nada que hacer, pero un disco que se llena mañana no espera un ciclo entero.
- Si alguna acción sale con `reintentar` ([guarda de «en uso»](README.md#guarda-de-en-uso-en_usors)), la autolimpieza
  devuelve la marca a como estaba para reintentarlo en la siguiente sesión.
- **`AUTOMATIZABLES`** (lista blanca de `limpieza-arranque.sh`) es la barrera real de lo desatendido; el catálogo del
  shell filtra por `privilegio` y `manual`.
- **`//` de jq considera falsy a `false`**: `.notificar // true` avisaba aunque el usuario lo hubiera apagado. Las claves
  **booleanas** se leen con `if (… | has("clave")) then …`; las numéricas sí pueden usar `//` (un `0` es truthy).

Prueba de regresiones sin limpiar el sistema: `node --test tests/hypr/scripts/limpieza-arranque.test.ts`. Usa un
limpiador, `df` y `notify-send` falsos; cubre el apagado por defecto, intervalo y umbral, la lista blanca de acciones,
las marcas manual/automática, el aviso y `notificar=false`, y la restauración de la marca cuando el limpiador devuelve
`reintentar`.
