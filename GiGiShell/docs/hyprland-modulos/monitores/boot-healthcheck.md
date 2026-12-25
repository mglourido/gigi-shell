# Comprobación de arranque (`hypr/scripts/boot-healthcheck.sh`)

Es el `exec-once` más caro del arranque; por eso no sale a t=0: `esperar-arranque.sh 3 8` lo retiene hasta que
systemd ha terminado y hay ruta por defecto, entre 3 y 8 s ([autostart](../config-lua/README.md)). Ejecutado a mano
responde al instante (el retraso lo pone quien lo lanza). Está pensado para ser **silencioso en una máquina sana**:
solo notifica por categoría cuando encuentra un problema, y todo (también la pasada limpia) queda en
`~/.cache/gigishell/boot-healthcheck.log` (el script lo recorta a las últimas `LOG_MAX_LINEAS` = 500 al empezar).

## Los problemas se acumulan y salen al FINAL

El script comprueba ~19 cosas y cada aviso sale sin autocierre: un arranque regulero (servicios fallidos + errores del
journal + arranque lento + red inactiva + batería degradada) dejaba cinco tarjetas permanentes, y lo que se aprende es a
cerrarlas sin leer. Desde `RESUMEN_DESDE=3` problemas sale **uno solo**, `arranque.resumen`, con la lista de títulos y
un puntero al log; con uno o dos siguen individuales (conservan identidad y remedio concreto). **No usa
[`lib/notif-agrupar.sh`](../notificaciones/README.md)**: aquella agrupa N eventos *del mismo tipo* en ráfaga y esto es N
problemas de tipos distintos que comparten un momento, así que el resumen es un aviso propio. Cada cuerpo lleva su
remedio (`revisa: journalctl -b …`) y esos ni caben ni se leen apilados en un popup: **por eso el resumen remite al
log**, que ya los registraba todos.

**Urgencia**: varias llamadas pasan `warning`, que **no es un nivel válido** (`notify-send` solo acepta
`low`/`normal`/`critical`; con otro escribe «Unknown urgency» y sale con rc=1 **sin enviar nada**). El campo se conserva
porque alimenta también el **log**, donde distingue gravedad; `urgencia_valida()` lo traduce a `normal` en el único punto
de emisión, y es la red que impide que el fallo vuelva a colarse.

## Hardware: autodescubre y solo comprueba lo que existe

La Fase 1 detecta lo presente (batería, GPU NVIDIA, NVMe, SATA, SMART, sensores de ventilador, swap, Bluetooth, audio,
red, USB) y la Fase 2 solo comprueba esas categorías: un sobremesa sin batería no recibe chequeo de batería ni aviso de
que no la tiene.

- **La GPU NVIDIA se detecta por PCI** (`class`/`vendor` en sysfs), no por si el módulo `nvidia` está cargado: mirar el
  módulo primero se comería el caso que el chequeo existe para pillar (GPU presente, driver no cargado). **Nunca con
  `lspci`**: lee el espacio de configuración PCI y despierta una dGPU en D3cold. Por lo mismo, `nvidia-smi` solo se
  lanza contra una GPU cuyo `power/runtime_status` no sea `suspended` (leerlo no la despierta, y una GPU dormida por
  runtime PM ya demuestra que el driver la maneja).
- **Comandos caros, una sola vez y reutilizados** (`sensors`, `rfkill list bluetooth`, `aplay -l`, `ip link show`,
  `journalctl -b -1`): cada uno alimenta dos comprobaciones. El de ventilador parado correlaciona temperatura y RPM de
  **la misma muestra** de `sensors`.
- **Errores de kernel/journal deduplicados por proceso/unidad**, no por línea, filtrando ruido conocido (ACPI, init de
  Bluetooth, nouveau, WMI, variables EFI, pstore, firmware). **El chequeo de suspensión/hibernación mira el arranque
  anterior** (`journalctl -b -1`): errores de suspend/hibernate, servicios `systemd-*sleep*` fallidos y reinicio forzado
  (watchdog, «rebooted forcefully», modo de emergencia); `sddm-helper` excluido porque incrusta el log de Xorg, que
  contiene la cadena «nowatchdog» y daría un falso positivo.
- **Salud de batería**: `energy_full` contra `energy_full_design` (o su par `charge_*`), la degradación real de la celda;
  avisa por debajo del 80 % de la capacidad de diseño.
- Sobre `/sys/class/power_supply/` y la batería «del equipo» (un ratón inalámbrico aparece ahí): ver
  [eventd-descargas.md](../seguridad/eventd-descargas.md#pausas-tope-y-recursos); aquí el bucle posterior busca `BAT*`,
  así que el `grep -i bat` de `HAS_BATTERY` es inofensivo.

`systemctl --failed` sin `--plain` antepone «●» a cada unidad y ese sería su nombre en el aviso.
