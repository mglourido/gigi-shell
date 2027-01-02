# Perfiles TLP conmutables (`system/tlp/` + `ags/servicios/energia/tlp*.ts`)

Ajustes > Energía ofrece un selector **Normal/Ahorro** que cambia la configuración de TLP en batería (el
perfil SAV/AC va encima, abajo). El problema de fondo es el del brillo DDC y la regla udev de USB: `tlp.conf`
vive en `/etc` y aplicarlo (`tlp start`) necesita root, pero AGS corre como usuario. La regla de oro del repo
prohíbe que algo que toca root sea un symlink al árbol escribible por el usuario (escalada silenciosa), así
que se separa **fuente versionada** de **copia de confianza root-owned**:

- **Fuente (versionada):** `system/tlp/{normal,ahorro}.conf` (perfiles completos que se intercambian
  **enteros**), `system/tlp/gigishell-tlp-apply.sh` (helper) y `system/tlp/sudoers-gigishell-tlp` (con
  `__GIGISHELL_USER__` de placeholder).
- **Instalado por `install.sh`, todo root-owned:** helper → `/usr/local/bin/gigishell-tlp-apply` (755);
  perfiles → `/etc/gigishell/tlp/{normal,ahorro}.conf` (644); regla → `/etc/sudoers.d/gigishell-tlp` (440),
  generada sustituyendo el usuario y **validada con `visudo -cf` antes de instalarla** (una regla malformada
  rompe `sudo` en toda la máquina). Solo si `tlp` está presente; sin TLP la función queda oculta.

**Flujo:** AGS ejecuta `sudo -n /usr/local/bin/gigishell-tlp-apply {normal|ahorro}`, que copia
`/etc/gigishell/tlp/<modo>.conf` → `/etc/tlp.conf` (atómico, tmp+`mv`), lanza `tlp start` y anota el modo en
`/etc/gigishell/tlp/active` (world-readable: AGS lo relee al arrancar sin sudo). Si `tlp start` falla,
restaura el `/etc/tlp.conf` anterior, intenta reaplicarlo y no actualiza `active`. **`install.sh` no toca
`/etc/tlp.conf`**: lo hace el helper la primera vez que se elige un perfil; si tenías un `tlp.conf` afinado,
pégalo en `system/tlp/normal.conf` antes de reinstalar. El ayudante bloquea las escrituras con
`flock` en `/run/gigishell-tlp.lock` durante toda la operación, incluida la restauración. El fichero nace
con permisos 600: `flock` se conforma con lectura y otro usuario podría retenerlo.

**Por qué es seguro:** todo lo que `sudo` toca es root-owned y la regla casa el comando **exacto con argumento
fijo** (`normal`/`ahorro`/`sav`/`ac`/`auto`), no un script de `~/.config`. Editar el repo no cambia lo que
corre como root hasta reinstalar con `sudo` a propósito. El `-n` evita colgarse pidiendo contraseña.

## Servicio y conflictos (`install.sh`, solo con batería)

- **`tlp.service` se habilita en el bucle de servicios** bajo el mismo `tiene_bateria` que instala el paquete.
  Sin la unidad activada el selector parece funcionar (el helper hace `tlp start` en caliente) pero el
  `tlp.conf` no se aplica al arrancar ni al pasar de AC a batería, sin error. `tlp-rdw` no tiene unidad (va
  por dispatcher de NetworkManager).
- **`enable` y `start` van por separado y en ese orden.** `enable --now` es un comando con dos efectos de vidas
  distintas, y el segundo falla de verdad (`tlp init start` aborta con `conflicting power management service
  is active`): perdería también la activación. Con ellos separados, un arranque en caliente fallido deja la
  unidad activada y el aviso lo dice («quedó activada pero no arrancó ahora… se aplicará al reiniciar»). Los
  avisos incluyen el stderr real de `systemctl`.
- **Se desactivan (`disable --now`, no se enmascaran) los servicios que escriben los mismos ajustes del
  kernel** (governor, EPP, ASPM, autosuspend USB): `power-profiles-daemon.service`, `tuned.service` y
  `auto-cpufreq.service`. Con dos vivos gana el último y el portátil acaba en un estado que no es ninguno de los
  perfiles, sin error, solo consumo (CachyOS trae ppd activo en varias ediciones). `tuned-ppd` *provee*
  power-profiles-daemon: comprobar solo el nombre de ppd no lo ve. Volver atrás: `systemctl enable --now
  power-profiles-daemon.service`.
- **`bin/preflight.sh --installed`** (solo con batería del sistema, `scope != Device`) exige `tlp` instalado y
  `tlp.service` `is-enabled`, y avisa si ppd sigue vivo.

## Lado AGS

- `tlpAvailable` exige `tlp` + helper + batería (la tarjeta se oculta entera si falta algo). El estado inicial
  sale de `/etc/gigishell/tlp/active`. Sin anotación válida, Ajustes permite seleccionar Normal o Ahorro y
  las transiciones automáticas conservan el `tlp.conf` que haya. El panel informa aparte del perfil impuesto
  registrado por el ayudante. `tlpBusy` bloquea el selector mientras el ayudante corre.
- `tlpAuto.ts` coordina ambos cambios temporales de configuración. Una suspensión falsa con modo explícito
  tiene prioridad durante su duración. Al salir, el ahorro por batería sigue aplicándose si corresponde.
  El modo anterior se conserva hasta que se restaura con éxito o se confirma una selección manual, que
  anula el ahorro en curso pero no una suspensión falsa posterior. Pulsar la opción ya marcada no cuenta
  como selección: olvidaría el modo anterior y dejaría puesto el que impuso el ahorro.
  Si falla el ayudante, el siguiente cambio de motivo permite reintentar sin generar un bucle.
- **Forzar modo ahorro** (`forcePowerSave` en `~/.config/power-save/config.json`) hace `powerSaveActive`
  verdadero ignorando nivel/carga/batería (también en sobremesa). Lo desactiva
  `inicializador/desactivar-ahorro.sh` desde el autostart, tras detener el AGS anterior y antes de lanzar el
  nuevo, en la misma cadena (evita carreras). Solo escribe si estaba activado, conserva los demás ajustes, el
  apunte de brillo y los permisos, y reemplaza de forma atómica. Recargar solo AGS o `hyprctl reload`
  conserva el ahorro forzado; `hyprctl reload full-reset` lo desactiva.

## Perfil: SAV con el ahorro, AC con el modo gaming

Lo decide `servicios/energia/tlpPerfil.ts` (decisión pura en `tlpPerfilCalculo.ts`, probada con Node):

| Estado | Orden al helper | Comando |
|---|---|---|
| Modo gaming | `ac` | `tlp ac` (modo manual) |
| Modo ahorro con «modo SAV» encendido (`tlpSav`, por defecto activado) | `sav` | `tlp power-saver` |
| Resto | `auto` | `tlp start` |

- **`tlp auto` no sirve para volver (TLP 1.11)**: conserva el modo manual de `tlp ac` y, si la fuente no
  cambió, también SAV; sale con éxito sin deshacer nada. Solo `tlp start` vuelve a automático.
- **Todo `tlp start` deshace el perfil**, incluido el del cambio Normal/Ahorro. El helper anota el perfil en
  `/run/gigishell-tlp-perfil` y borra la anotación antes de cada `tlp start`; el shell compara lo deseado con
  la anotación y lo reimpone (la misma comparación recupera el AC huérfano de un AGS que murió jugando).
- **Orden de suscripciones:** `initTlpAuto()` antes que `initTlpPerfil()` (la configuración primero). Con el
  helper ocupado ninguno decide: `tlpMode` aún no dice lo que va a haber.
- **Un cambio que falla no se reintenta** hasta que cambie el motivo (reintentar al quedar libre el helper
  sería un bucle de notificaciones). Con un helper antiguo instalado falla así: vuelve a ejecutar `install.sh`.
- **`ahorro.conf` lleva líneas `_ON_SAV`**: con SAV activo TLP lee esas claves, y sus valores de fábrica ahorran
  menos que los `_ON_BAT` (PCIe `default` frente a `powersupersave`, APM de disco 128 frente a 1) o no heredan
  nada (`CPU_MAX_PERF`). **Al tocar un `_ON_BAT` de ese fichero, revisa su pareja.**

**Modo gaming y modo ahorro se excluyen.** Con gaming activo `powerSaveActive` es falso aunque la batería esté
baja y el ahorro forzado se apaga y no vuelve al salir; activar el ahorro a mano apaga el gaming. Al activar,
TLP va antes que el registro de GameMode; al apagar, se suelta el registro y después TLP. Límites: un juego
lanzado con `gamemoderun` sin pulsar el botón no apaga el ahorro, y `battery-monitor.sh` sigue avisando por
umbral sin saber del modo gaming.

## Registro de GameMode

El botón manual de Quick Settings une el registro de Feral GameMode con el modo gaming de GiGiShell:
excluye el ahorro y solicita el perfil AC. La detección de ventanas (`gamingState.ts`) es independiente;
no activa GameMode por detectar un juego.

`gamemoded` mantiene GameMode activo mientras tenga un cliente registrado. AGS ejecuta `gamemoded -r`
como proceso hijo y ese proceso es el registro: al salir, el demonio libera sus ajustes del sistema.
El estado solo vive en RAM porque un registro no sobrevive al reinicio de AGS. Al arrancar, AGS limpia
los hijos huérfanos con un `argv0` propio para no afectar a otros clientes de GameMode. El inicializador
se ejecuta en `t=0`, antes de los servicios aplazados, para resolver ese caso cuanto antes.

La pastilla de Quick Settings muestra los iconos de ahorro y GameMode (antes de Wake up y Bluetooth). El clic
derecho desactiva el modo; en el ahorro, desactiva también la activación automática por batería baja hasta el
próximo arranque de AGS (activar el ahorro a mano retira esa excepción). La excepción vive solo en RAM y
conserva el umbral y las medidas configuradas.
