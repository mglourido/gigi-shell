# Audio en AGS: volumen y captura de micrófono

Esta guía cubre la selección de dispositivos, el volumen y la mezcla de aplicaciones en AGS. Los módulos de cada flujo están en `ags/servicios/multimedia/`.

## Uso desde el shell

- En Quick Settings, abre el menú de audio para elegir la salida y el micrófono predeterminados. Conectar una salida o entrada elegible la selecciona automáticamente; las salidas digitales de pantalla se excluyen del cambio automático. El cambio manual y el automático mueven los flujos existentes de salida cuando corresponde.
- Para apartar un endpoint de la lista, haz clic derecho en su tarjeta. El desplegable «Ocultos» permite volver a mostrarlo. El endpoint activo permanece visible.
- El volumen de salida y de micrófono se ajusta desde sus controles de Quick Settings; el nivel por aplicación se cambia en la mezcla, que muestra las aplicaciones con audio activo. Los niveles elegidos explícitamente se guardan como presets. Los cambios externos actualizan presets existentes, pero no crean otros nuevos.

## Dispositivo predeterminado y switch-on-connect

`cambioSalida.ts` es dueño de la selección persistente de entrada y salida. Al elegir un dispositivo
usa `wpctl set-default`, que guarda la preferencia en WirePlumber, y traslada con `pactl` los flujos
que ya estaban conectados a la salida de reserva. No escribas directamente `default.audio.sink` o
`default.audio.source`: WirePlumber recalcula esas claves de estado. La preferencia vive en
`default.configured.audio.sink` / `source`.

Las señales `speaker-added` y `microphone-added` también llegan al iniciar sesión y al recrear nodos;
no significan por sí solas que se haya conectado hardware. El switch-on-connect espera a que se
asiente la publicación inicial y descarta entradas que no son dispositivos utilizables. Las salidas
digitales se excluyen porque HDMI/DisplayPort pueden reaparecer por cambios de monitor y no tienen
detección de jack fiable; auriculares analógicos cambian la ruta del mismo nodo y se observan por
separado. `salidaTrasSuspension.ts` protege la salida que sonaba antes de dormir durante una ventana
de diez segundos y deja ganar a un dispositivo conectado mientras el equipo estaba suspendido.

Las selecciones se procesan en cola por separado para entrada y salida. Una selección nueva invalida
la anterior; una conexión solo entra a la cola si sigue siendo candidata. `predeterminadoAudio.ts`
combina el default publicado por Astal con los nodos vivos, y las vistas deben observar tanto la
lista como `is-default`: Astal puede omitir el cambio de default al retirar un nodo.

## Endpoints y preferencias

PipeWire publica un endpoint por perfil activo de cada tarjeta. `endpointsAudio.ts` oculta los puertos
que el hardware marca `not available`; `UNKNOWN` se conserva porque es normal en USB, Bluetooth y
salidas digitales sin detección de jack. Los demás endpoints los aparta el usuario. La clave guardada
usa `node.name`, no el id efímero de PipeWire. El dispositivo activo no se oculta: debe seguir visible
para que el usuario pueda recuperarlo si cambia el default.

Los presets de dispositivo y aplicación solo se crean por una selección explícita. Los cambios
externos posteriores actualizan un preset existente para que el próximo arranque no imponga un valor
obsoleto. `presetsDispositivos.ts` y `presetsApps.ts` mantienen esa persistencia; el UI consume sus
servicios y no escribe los JSON directamente. Los endpoints iniciales pasan por
`escrituraVolumen.ts` y `aplicarAlInicializar()` antes de aplicar el preset.

## Escritura de volumen

`AstalWp.Endpoint.volume` permite leer valores superiores a 1.5, pero su setter los limita en
silencio a 1.5. `escrituraVolumen.ts` escribe hasta ese máximo mediante AstalWp y usa `wpctl` para
el tramo amplificado. Como un arrastre produce muchos cambios seguidos, por endpoint mantiene una
escritura amplificada en vuelo y conserva el último valor pendiente. Si el usuario vuelve al tramo
rápido, se invalida el trabajo amplificado pendiente para que no sobrescriba el valor más reciente.

Un endpoint tampoco queda listo para escribir al emitir `speaker-added` o `stream-added`. El valor
puede ser cero o venir temporalmente en escala cruda; ni siquiera la primera notificación garantiza
que el setter acepte la escritura. Las aplicaciones iniciales deben pasar por
`aplicarAlInicializar()`: espera tras la notificación de inicialización, comprueba el valor resultante
y reintenta de forma acotada. Los presets de dispositivos y aplicaciones comparten esta entrada.

## Mezcla de aplicaciones

La lista contiene streams que están sonando, no todas las aplicaciones abiertas. AstalWp publica
`audio.streams` y `audio.recorders`; sus señales de alta/baja y `notify::volume` mantienen las filas
reactivas. `identidadApps.ts` resuelve nombres de stream contra candidatos de `.desktop`; el nombre
visible y la clave del preset son datos distintos. `presentacionApps.ts` resuelve el icono y puede
relacionar un stream con una ventana de juego. Los consumidores deben usar esas funciones compartidas
en vez de volver a inferir identidad desde GTK.

## Distinguir el micrófono del audio de sistema

`audio.recorders` contiene flujos de entrada, entre ellos capturas de micrófono, grabaciones del
monitor de una salida y capturas conectadas a otra aplicación. Por eso la presencia de un recorder
no basta para encender el indicador de micrófono.

`capturasMicrofono.ts` contiene la clasificación pura; `origenCapturas.ts` obtiene metadatos de
`pactl -f json list source-outputs` solo para streams nuevos. `stream.capture.sink` identifica la
captura del monitor de una salida. `source` identifica la fuente; `PA_INVALID_INDEX` señala que el
stream está conectado a otra aplicación y no a una fuente física. La lista manual
`microfonoAppsIgnoradas` queda como excepción para capturas que no se puedan clasificar con esos
campos.

AstalWp no expone desde GJS el objeto `WpNode` ni todas las propiedades necesarias para esta
distinción, por lo que la consulta corta de `pactl` se mantiene en `origenCapturas.ts`, fuera del
parser puro y solo al aparecer una captura desconocida.

## Etiquetas, reproducción y Spotify Connect

`endpointsAudio.ts` combina el nombre corto del aparato con el perfil para que dos tarjetas distintas
no aparezcan con la misma etiqueta. `controlReproductor.ts` centraliza `playerctl` y D-Bus para la
barra, Quick Settings y Orion; `duracionReproductor.ts` recupera metadatos de la pista. `spotify/connect.ts`
completa los datos MPRIS con el dispositivo de Spotify Connect mientras haya un consumidor visible.
Cuando esa API no tiene credenciales o no publica un dispositivo activo, la UI conserva «Este PC».
