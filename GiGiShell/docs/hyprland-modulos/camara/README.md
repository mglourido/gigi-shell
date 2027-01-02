# Cámara: detector de uso, controles y killswitch

Tres cosas distintas: **quién usa la cámara** (privacidad, barra; lo resuelve `hypr/scripts/camara-monitor.sh`),
**cómo está ajustada** (brillo, exposición…; QuickSettings y Ajustes, capa de servicio de AGS en
`ags/servicios/camara/`, ver su [`CLAUDE.md`](../../../ags/servicios/camara/CLAUDE.md)) y **bloquearla**
(helper root). Comparten la enumeración y poco más. El modo gestos usa la cámara aparte:
[`gestos/`](../gestos/README.md).

## Detección de uso (`camara-monitor.sh`)

**No puede vivir en AGS.** El indicador de micrófono presume de cero procesos y cero timers porque PipeWire
emite `recorder-added`. Con la cámara no hay señal: Firefox, Chrome, Zoom y OBS abren `/dev/videoN`
directamente por V4L2, sin PipeWire (por eso `screencast-monitor.sh` excluye `v4l2_*`/`libcamera*`). Barrer
`/proc/*/fd` costó 28 ms por barrido con 435 procesos (>1 % de CPU a 2 s, dentro del proceso que pinta la
barra): descartado.

**inotify dispara, `fuser` dice la verdad.** inotify entrega `IN_OPEN`/`IN_CLOSE` también sobre nodos de
dispositivo (`inotifywait -m -e open -e close /dev/null` lo demuestra). El script se bloquea en
`inotifywait`: en reposo, cero CPU, forks y timers. No cuenta OPEN − CLOSE porque **contar falla en los dos
sentidos**: una app abre el nodo varias veces, **Chromium abre y cierra al enumerar** (encendería el
indicador al entrar en una web con videollamada) y un proceso que muere cierra sin CLOSE que case. Cada
evento provoca una comprobación real con `fuser` (quién lo tiene abierto *ahora*) y los PID se traducen a su
`comm`. Entre evento y comprobación hay **0,4 s de asentado** (`ASENTADO`): para cuando se mira, el
abrir-y-cerrar de Chromium ya terminó (medido: cinco aperturas instantáneas, ni un parpadeo).

**Hotplug.** Un **segundo** `inotifywait` vigila `/dev` con `-e create -e delete`; al ver un `video*` tumba
al primero para que el bucle reenumere (con 0,5 s de margen: udev tarda unos ms en poner las propiedades
del nodo nuevo). No se mete todo en un solo watch sobre `/dev` con `-e open`: reportaría cada apertura de
`/dev/null`, `/dev/urandom` y `/dev/dri/*`.

**Una webcam son varios `/dev/videoN`**: el de vídeo y uno o dos de **metadatos** (kernel ≥ 4.16), que
contestan a `v4l2-ctl --list-ctrls` con lista vacía y sin error. El criterio **no es el nombre** (comparten
el de sysfs) sino la propiedad udev **`ID_V4L_CAPABILITIES`** con `:capture:`, rellenada por
`60-persistent-v4l.rules`. El script la lee con `udevadm info` y AGS con GUdev. **Si falta, no se descarta el
nodo**: mejor vigilar de más que dejar una cámara sin indicador.

**Contrato con AGS**: `~/.config/gigishell/camara-uso.json`, atómico (tmp + `mv`; el `Gio.FileMonitor` vigila
el directorio y nunca lee un JSON a medias):

```json
{"enUso":true,"desde":1788054504,"camaras":[{"nodo":"/dev/video0","nombre":"Integrated Camera","apps":["firefox"]}]}
```

Lo lee `ags/servicios/camara/uso.ts` con `crearFuenteArchivoJson`. **`enUso` se deriva de la lista**, no se
cree el booleano: si el script muriera a mitad de escritura, un `true` con lista vacía dejaría el indicador
encendido para siempre, la peor forma de fallar para un aviso de privacidad. El script emite además
`camara.en-uso` **solo en la transición a encendido** (el apagado duplicaría el ruido de cada
videollamada). Sin `inotify-tools` sale en silencio **dejando el estado en libre**: un indicador clavado en
«te están grabando» es peor que no tenerlo.

## Controles V4L2 y persistencia

Los controles no viven en la cámara sino en el **driver del kernel**: se pierden al desenchufar, recargar
`uvcvideo` y reiniciar. `ags/servicios/camara/persistencia.ts` guarda lo elegido en
`~/.config/gigishell/camara.json` y lo repone al iniciar sesión **y en cada `add` de udev**.

- **Se indexa por aparato**, no por nodo: serial USB, o `vendor:product` sin serial. Nunca `/dev/videoN`
  (el kernel los reparte por orden de aparición: otro puerto aplicaría los ajustes de una cámara a otra).
- **El orden de escritura importa**: `fijarControles()` manda los `*auto*` primero; si
  `white_balance_automatic=0` no está aplicado, el `white_balance_temperature=5200` posterior cae en un
  control `inactive` y se descarta en silencio.
- **`flags=inactive` llega hasta la UI**: un control encadenado a un automático encendido acepta la escritura,
  `v4l2-ctl` sale con 0 y el valor no cambia. La UI lo deshabilita.
- **Ajustes limita las escrituras mientras se arrastra un control** (`ags/modulos/ajustes/camara/SeccionCamara.tsx`):
  muestra el valor en vivo, escribe de inmediato y agrupa las escrituras siguientes con un intervalo de 120 ms.
  Cada escritura ejecuta `v4l2-ctl` y relee los controles, así que mandar una por píxel saturaría el hilo del shell.
  Tras 400 ms sin movimiento, escribe el valor final, lo persiste en `camara.json` y vuelve a leer los controles.
- **No existe «cámara por defecto» en Linux** (a diferencia del audio, donde WirePlumber tiene
  `default.configured.audio.source`; ver la [guía de audio](../audio/README.md)). La «preferida» de GiGiShell vale
  para vista previa, ajustes e indicador, y la UI lo dice. Resolución y fps los negocia la app al abrir el
  stream (`VIDIOC_S_FMT`): `formatos.ts` es una **ficha informativa**, nunca un desplegable que se aplique.
- La vista previa («Probar cámara») lanza un `mpv` aparte (clase `gigishell-camara-preview`, regla en
  `gigishell/reglas.lua`), no un widget: empotrar vídeo en GTK4 exigiría un pipeline de GStreamer vivo en el
  proceso que pinta la barra, y una cámara desenchufada a mitad de stream atascaría el hilo principal del shell.

## Killswitch (`system/camara/` + `ags/servicios/camara/bloqueo.ts`)

El interruptor «Cámara bloqueada» de QuickSettings y Ajustes > Cámara. AGS no bloquea nada: los nodos
`/dev/video*` son `root:video` y los permisos los decide udev, así que lo hace
`/usr/local/bin/gigishell-camara` (root, fuente `system/camara/gigishell-camara.sh`), autorizado sin
contraseña por `/etc/sudoers.d/gigishell-camara` **solo** para `block` y `unblock` (`status` no necesita root:
meterlo ampliaría el grant sin ganancia). Mismo esquema que TLP y ClamAV. Sin helper instalado, el interruptor
no se pinta.

**El estado es la presencia del fichero de regla**, no un JSON nuestro: sobrevive a reiniciar y se deshace
desde un TTY con un `rm` si la UI no arranca.

- **El número de la regla (`71-`) es lo más importante.** Va entre dos reglas del sistema:
  `70-uaccess.rules` marca el dispositivo (`TAG+="uaccess"`) y `73-seat-late.rules` ejecuta el builtin que
  concede la ACL al usuario. Nuestro `TAG-="uaccess"` debe ocurrir tras el 70 (si no, no hay nada que
  quitar) y antes del 73 (si no, el builtin ya está encolado). Con `99-` (el nombre natural del repo) no hay
  error, `udevadm control --reload-rules` dice que todo bien y la cámara sigue abriéndose. Se valida con
  `udevadm verify`.
- **Además se hace `chmod 000` y `chown root:root` a mano en los nodos vivos**: la regla solo gobierna los
  nodos que udev procese a partir de ahora, y `udevadm trigger` no revoca la ACL ya concedida (el builtin
  solo corre con el dispositivo etiquetado). `chmod 000` basta: en un fichero con ACL los bits de grupo son la
  **máscara** (`setfacl -m u:nobody:rw f && chmod 000 f` → `#effective:---`). root sigue abriendo el nodo
  (`CAP_DAC_OVERRIDE`).
- **El desbloqueo debe deshacerlo a mano**: udev fija dueño y modo al **crear** el nodo y el `change` del
  trigger no los reaplica. Sin eso (medido), tras `unblock` quedaba `c--------- root root`: cámara
  inaccesible hasta reiniciar mientras `status` decía `unblocked` y la UI pintaba el interruptor apagado.
  Repone `0660 root:video` en los nodos vivos.
- **Lo que no hace**: impide **abrir**, no corta un descriptor ya abierto (cortarlo exigiría matar procesos o
  descargar `uvcvideo`). `block` avisa por stderr si alguien la tiene abierta y las dos vistas lo dicen: un
  «bloqueada» con el piloto encendido sería mentira. La excepción es el modo gestos, que es nuestro y sí se
  apaga (ver [`gestos/`](../gestos/README.md)).
- **Efecto lateral**: bloqueada, `v4l2-ctl` falla por permisos y la lista de controles sale vacía. Las vistas
  lo distinguen de «no expone controles» y relanzan la lectura al desbloquear.
- **`bin/preflight.sh` comprueba el par regla + helper** y lo marca ERROR con las dos salidas: una instalación
  donde el paso `sistema` no corrió, o un `/usr/local` limpiado, deja la cámara bloqueada sin nada que la
  desbloquee desde la UI.

## Qué se probó

Esta máquina es un sobremesa **sin cámara**, así que el detector se validó con un banco que sustituye `/dev` por
un directorio y el nodo por un fichero (enumeración vacía → `enUso:false`; aparición → rearme; proceso que lo
abre → `enUso:true` con su `comm`; cierre → libre; cinco aperturas instantáneas → sin parpadeo). El parser de
`v4l2-ctl` está probado con salida real (`controlesDatos.test.ts`, una Logitech C920: tres tipos de control,
un `flags=inactive` y un menú con huecos).
