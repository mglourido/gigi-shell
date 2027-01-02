# Monitores de recursos (`battery-`, `temp-`, `ram-`, `disk-`, `bt-monitor.sh`)

Los tres primeros comparten molde: **solo builtins de bash** en el camino caliente (sin forks salvo `notify-send`/`jq` cuando
hay algo que decir), histéresis para no oscilar e **intervalo adaptativo** (más corto cerca del umbral). Esperan con
`esperar_alineado` ([`hypr/CLAUDE.md`](../../../hypr/CLAUDE.md)). Leen su interruptor de `preferences.json` **una sola vez al
arrancar** con `if has(...)`, **no** `.clave // true` (el `//` de jq trata un `false` literal como ausente y «apagado» nunca
surtiría efecto).

## `battery-monitor.sh`

Vigila la batería del equipo (`lib/bateria.sh`: se llame `BAT0` o no, y con dos las suma, como UPower) **por eventos**: el reloj es `udevadm monitor --subsystem-match=power_supply` (uevent `change` por cada cambio de
estado o capacidad), con 2 s para agrupar la ráfaga de un enchufe y una **red de seguridad** por si el firmware se salta uevents
(`SAFETY_CRITICO` 45 s a pocos puntos del apagado preventivo, `SAFETY_ACTIVE` 180 s cerca de un umbral, `SAFETY_IDLE` 600 s
descargando con margen, `SAFETY_CHARGING` 900 s cargando). Sin `udevadm`, o si su stream muere, cae al sondeo antiguo. Los
periféricos (pila de un ratón Logitech) no emiten uevents y no despiertan el bucle. Nunca avisa de ahorro ni de batería baja
mientras carga (los flags se resetean al pasar a `Charging`). El primer estado tras arrancar (`prev_status=""`) es válido, para no
disparar un falso «cargador desconectado» en el login. «Carga completa» cubre `status=Full` y `Charging` al 100 % (hay baterías
que nunca reportan `Full`). Hay equipos que solo publican `charge_*`/`current_now` y no `energy_*`, y un porcentaje ilegible no es
un 0 %: con él no se avisa ni se apaga.

- **Espeja la config de AGS solo cuando el fichero cambió** (`config_cambiada`): umbral de ahorro de `power-save/config.json` y
  apagado preventivo de `preferences.json`. `[[ config -nt marca ]]` compara mtimes en bash y `: > marca` re-marca sin procesos,
  así que `jq` corre una vez por cambio y no por uevent (antes, por debajo del 20 %, uno por uevent y por vuelta de la red de
  seguridad, justo con la batería más baja). Marcas en `$XDG_RUNTIME_DIR`; la primera lectura de cada ejecución no las consulta
  (una marca vieja más reciente que la config dejaría los valores de fábrica); la marca se pone **antes** de leer (como mucho una
  relectura de más, nunca un cambio perdido). Un cambio de umbral se aplica al momento.
- **El script es el ÚNICO emisor** de los avisos de batería y del apagado preventivo, con AGS vivo o caído; el icono de la barra
  solo pinta (`Bateria.tsx`). Se descartó que AGS avise y el script quede de respaldo (habría que escribir un emisor en AGS,
  detectar si vive para no duplicar, y el apagado preventivo tendría que seguir fuera de AGS).
  - **«Modo ahorro activado» pregunta a AGS** (`ahorro_segun_ags`, `lib/gaming-gate.sh`: `runtime-state.json` con guarda de pid,
    con **tres** respuestas: sí / no con AGS vivo / AGS caído o sin fichero). Con AGS vivo y sin ahorro (modo gaming, «desactivar
    hasta reiniciar») no se avisa ni se latchea; con AGS caído manda el umbral (degradar a avisar de más, nunca a perder el
    aviso). AGS puede ir unos segundos por detrás de sysfs: el «no» se reintenta cada 10 s (`AHORRO_REINTENTO_SECS`), como mucho
    6 veces (`AHORRO_REINTENTOS`) por cruce. El umbral se sigue leyendo de `power-save/config.json` (marca la cadencia y el texto, y
    el ahorro **forzado** con batería alta no debe avisar de «batería»). Pega: un pid reciclado de un AGS muerto vetaría el aviso de
    ahorro (solo ese).
  - **El porcentaje se redondea al más cercano**, como AGS (`Math.round(percentage * 100)`): con techo el icono pasaba a «baja» y
    parpadeaba medio punto antes del aviso y el apagado saltaba medio punto después de lo que enseñaba el icono.
- **Apagado preventivo** (Ajustes > Energía, `apagadoPreventivo`/`apagadoPreventivoPct`, 3 % de fábrica): al llegar descargando, el
  monitor lanza `apagado-preventivo.sh` con `setsid` (un `pkill` del monitor no debe cancelarlo): overlay de cuenta atrás de 60 s con
  «Cancelar» (con AGS caído, notificación crítica con ese botón), cierre ordenado de ventanas con `hl.dsp.window.close` (cada app
  guarda su sesión; espera hasta 20 s) y `systemctl poweroff`. Enchufar el cargador aborta en cualquier punto anterior. Queda
  latcheado hasta que el equipo cargue, así que un «Cancelar» vale hasta entonces.
  - **Apagar o hibernar** (`apagadoPreventivoAccion`, `"apagar"` de fábrica): con `"hibernar"` no se cierran ventanas y se llama a
    `systemctl hibernate`. La disponibilidad se pregunta ANTES del aviso ([`gigishell-hibernacion estado`](../energia/hibernacion.md) o
    `CanHibernate`) para que la notificación diga lo que va a pasar (si no se puede, se apaga y lo dice; si falla igualmente, cae al
    apagado ordenado). **`systemctl hibernate` devuelve 0 al DESPERTAR**: tras él el script sale (seguir apagaría el equipo recién
    restaurado). Ajustes deja elegir «Hibernar» aunque no esté disponible, con el motivo escrito debajo, en vez de bloquear el botón.
  - **El interruptor «Monitor de batería» NO mata el script**, solo silencia sus avisos (colgar el apagado de él dejaría el equipo sin
    apagado preventivo por haber quitado notificaciones). Sin batería (sobremesa) sí sale.
  - **El mínimo es 3 % por UPower**: su `PercentageAction` (2 % de fábrica, `/etc/UPower/UPower.conf`) es un corte sin aviso y con un
    umbral igual o menor actuaría primero. El máximo (20 %) es `APAGADO_TECHO` (= `APAGADO_PREVENTIVO_MAX` de `preferencias.ts`): por encima
    ni se lee la preferencia; si se sube uno hay que subir el otro.
  - **El `notify-send --wait` en segundo plano cierra el descriptor del `flock` (`exec 9>&-`)**: heredado, retenía el cerrojo hasta
    que la notificación caducaba y bloqueaba en silencio el siguiente disparo tras un apagado cancelado al enchufar.

## `temp-monitor.sh`

Resuelve **una vez** al arrancar el sensor de CPU (`coretemp` «Package id 0» en Intel; `k10temp`/`zenpower` «Tdie» o «Tctl» en AMD) y
la lista de GPUs por clase PCI en sysfs. Cada GPU se lee de su hwmon (`temp1` = `edge` en amdgpu: `junction` va 20 °C más alto por
diseño y saltaría con carga normal); NVIDIA no expone hwmon y es la única que lanza `nvidia-smi`. **Una GPU con
`power/runtime_status` = `suspended`/`suspending` no se lee** (despertarla cada minuto en un híbrido); leer el atributo no la despierta.
Histéresis `WARN_TEMP` 85 °C / `COOL_TEMP` 80 °C; sondeo de 15 s cerca del umbral, 60 s en reposo.

**Coste medido y alternativas descartadas** (Intel + RX 9070): una vuelta son ~1 ms (la lectura de `coretemp` ~0,12 ms, el hwmon de
amdgpu 0,2-1,1 ms en frío porque es un mensaje a la SMU); el proceso, 5 MB de RSS (~1 MB privado). **No hay fuente de eventos que
quite el sondeo**: el CPU podría avisar por interrupción con los trip points de `x86_pkg_temp` y el genetlink `thermal`, pero exige
root, un oyente netlink que bash no puede ser y solo existe en Intel; la GPU no publica evento de temperatura (ni amdgpu ni NVIDIA).
Cae en el :00 compartido, así que su coste marginal en despertares es ~0. **`nvidia-smi -l` persistente tampoco**: mantiene NVML
abierto y la dGPU de un híbrido no volvería a D3cold.

## `ram-monitor.sh`

Usa `MemAvailable` de `/proc/meminfo` (la estimación del kernel de lo reutilizable sin swap; no confunde el cacheo normal con memoria
agotada). Umbral absoluto en MB, no %: el mismo porcentaje son márgenes muy distintos en 4 GB que en 32 GB. El parseo corta el bucle
en cuanto aparece `MemAvailable` (entre las primeras líneas). **Se puede apagar** (`ramMonitor`, Ajustes > Sistema > Supervisión):
con 4 GB o menos, 2 GB disponibles es lo normal. Apagado, sale al arrancar; el setter de AGS lo aplica en caliente (`pkill` al apagar,
`pkill` + `setsid -f` al encender) con **dos `execAsync` con argv, sin `bash -c`**: esa orden llevaría la ruta del script en su propia
línea y `pkill -f` la mataba antes del `setsid`; y `pkill -x ram-monitor.sh` no casa (con el shebang `env bash` el proceso se llama
`bash`).

## `disk-monitor.sh`

**No es un daemon**: corre una vez al login y sale. El espacio libre no tiene fuente de eventos y quedarse sin él es raro.

**«Sin fuente de eventos» está comprobado** (en esta máquina; léelo antes de volver a buscarla): el **kernel** no publica nada
(inotify/fanotify vigilan ficheros y `FAN_FS_ERROR` reporta corrupción, no ENOSPC); **udisks2** solo señaliza montajes y cambios de
medio; **systemd** no tiene equivalente; **CachyOS no trae demonio para esto**. Lo único que empuja un evento por espacio es el
netlink de cuotas (`quota_nl`), pero es por usuario, exige `quotaon` y **btrfs no implementa cuotas de usuario** (solo qgroups, sin
netlink). GNOME (`gsd-housekeeping`) y KDE (`kded freespacenotifier`) sondean cada 60 s.

**La cobertura del resto de la sesión sale de reaprovechar un `df` que ya se pagaba**: `ags/servicios/disco/alerta.ts` emite **este
mismo aviso** a partir del análisis de Ajustes > Almacenamiento ([README](../almacenamiento/README.md)). Coste marginal cero. Lo que se
decide es puro y está testeado (`servicios/disco/vigilancia.ts`); el efecto (marca, `notify-send`) vive en `alerta.ts`, llamado desde
`usarAnalisis.ts` y **no** desde `analizar()` (medir no debe notificar). **Tres cosas tienen que coincidir entre los dos emisores y
ninguna da error si divergen**:

1. **Umbrales**: `WARN_GB=5` / `MIN_GB=6` ↔ `AVISO_LIBRE_BYTES` / `AVISO_MIN_TOTAL_BYTES` en `vigilancia.ts` (duplicados a propósito:
   el script es bash sin dependencias y el módulo TS es puro; se avisan por comentario).
2. **El texto**, idéntico al del grupo `lleno` de `lib/notif-agrupar.sh`, singular y plural. Etiqueta binaria con coma («4,8 GiB»), como
   AGS (`formato.ts`): «4.8 GB» al iniciar y «4,8 GiB» al abrir Ajustes parecerían medidas distintas.
3. **La espera y su fichero**: `~/.cache/gigishell/disco-avisos`, `<epoch>\t<punto>` por línea, ventana de 6 h por punto de montaje
   (`ESPERA_S` ↔ `AVISO_ESPERA_S`). **Texto plano y no JSON** para leerlo con un `read` sin `jq`; el epoch va **primero** porque un punto
   de montaje puede llevar espacios. Sin la marca compartida cada apertura de Ajustes daría un aviso de lo que ya se ve. Se reescribe
   **siempre**, también vacía (un disco liberado y vuelto a llenar avisa en el acto). Una marca del **futuro** no silencia nada.

**No hay ajuste nuevo, a propósito**: el aviso es `disco.casi-lleno`, el mismo id configurable en Ajustes > Notificaciones > Sistema (un
interruptor «avisar también desde el análisis» daría dos sitios donde apagar lo mismo). Deduplica por dispositivo (subvolúmenes btrfs) e
ignora particiones menores de 6 GB (EFI, boot). Con dos o tres sistemas de ficheros al límite se encolan y se vuelcan al terminar el
barrido ([agrupación](../notificaciones/README.md)); el punto de montaje va en el **cuerpo**, no en el título (un título fijo permite fundir
dos discos en «2 discos casi llenos»).

## `bt-monitor.sh`

Distingue una pérdida de Bluetooth **inesperada** de una intencionada. Suscripción única a D-Bus del sistema a `PropertiesChanged` de
`Connected`, a las llamadas a `Disconnect()` y a la señal `Device1.Disconnected` de BlueZ: una desconexión manual (`bluetoothctl`,
ajustes de GNOME/KDE, blueman) se reconoce por el motivo `org.bluez.Reason.Local` de esa señal. Vigilar solo la llamada no sirve: con
dbus-broker un `dbus-monitor` sin privilegios no ve las llamadas de otros, y falla sin ningún error. Con el adaptador apagado
tampoco avisa. Una pérdida genuina espera `GRACE` = 10 s (cubre reconexiones breves) y se comprueba de nuevo al vencer. El nombre se
captura **en el momento de la caída**, mientras sigue en la caché de `bluetoothd`.

**Los dispositivos no se pierden de uno en uno** (salirse del alcance o un fallo del controlador tumba cascos, ratón y mando a la vez: tres
críticas `-t 0` iguales; al encender el Bluetooth se reconectan en cascada). El vencimiento de la gracia **ya era** el lote para las
pérdidas; las conexiones, instantáneas, se retienen `COALESCE` = 2 s para que la cascada quepa en un aviso. El temporizador es el
`read -t` del bucle principal, no un `( sleep GRACE ) &` por dispositivo (mismo motivo que en [`usb-monitor.sh`](../usb/README.md): notificar
desde un subshell impide ver que otros dos van a decir lo mismo). Efecto: una reconexión dentro de la gracia **anula** la pérdida pendiente
en memoria sin dos consultas más a `bluetoothctl`.
