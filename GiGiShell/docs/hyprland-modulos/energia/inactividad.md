# Inactividad: `idle-action.sh` delante de hypridle

hypridle no tiene API en caliente: no se puede desactivar un listener suelto ni recargarle el config.
Por eso los `on-timeout` de `hypr/hypridle.conf` no ejecutan la acción: llaman a
`hypr/scripts/idle-action.sh {dpms-off|dpms-on|lock|suspend|hibernate}`, que la ejecuta salvo que
**Wake up** (menú del logo Arch) o la [suspensión falsa](../../suspension-falsa.md) la veten.

Se descartaron dos alternativas:

- `systemd-inhibit --what=idle` apaga **todos** los listeners a la vez, y «no suspender pero sí
  apagar la pantalla» (el modo por defecto) sería inexpresable.
- Poner `enabled: false` en `inactividad.json` escribiría en el config del usuario para un estado
  temporal: si AGS muere a mitad, los tiempos quedarían apagados para siempre y Ajustes los
  enseñaría apagados.

El detalle de alcances (qué veta cada función) está en la cabecera del script, que es la fuente de
verdad. Resumen:

- Wake up a secas veta solo `suspend` (y `hibernate`, que se decide igual: hibernar es más fuerte
  que suspender). Con la subopción **Pantalla** veta también `dpms-off` y `lock`, porque hyprlock
  taparía la pantalla que la opción quiere mantener.
- `dpms-on` no lo veta nadie.
- Hyprland enciende la pantalla al mover el ratón o pulsar una tecla (`mouse_move_enables_dpms` y
  `key_press_enables_dpms` en `gigishell/ventanas.lua`), también tras un apagado manual.

## Estado y fail-open

Wake up escribe `~/.config/gigishell/wakeup.json` (`{active, until, screen, pid}`) desde
`ags/servicios/energia/mantenerDespierto.ts`; el script solo lo lee.

- `until` es un **epoch absoluto**: la puerta resuelve la caducidad sola contra el reloj de pared y
  la cuenta no se desfasa tras una suspensión (los timeouts de GLib no corren dormidos).
- **Todo error ejecuta la acción** (sin fichero, JSON corrupto, sin `jq`, `pid` muerto, plazo
  vencido). Un fallo debe degradar a «el Wake up no funciona» (visible, arreglable) y nunca a «el PC
  no se suspende jamás» (silencioso, permanente, gasta batería y no tiene UI donde apagarse si AGS
  murió).
- Hay dos guardas encadenadas porque los `pid` se reciclan: además de comprobar el `pid` de AGS,
  `inicializarMantenerDespierto()` borra el estado al arrancar el shell. Wake up es por sesión.
- **Al caducar se reinicia hypridle** (`hypridle.sh`): no repite un `on-timeout` ya disparado, así
  que sin el reinicio un Wake up que vetó la suspensión y caduca dejaría el PC despierto para
  siempre. Reiniciarlo rearma los contadores desde cero: se suspende tras el tiempo de suspensión
  completo contado desde la caducidad, nunca con el usuario delante.

## «Bloquear apagado»

Subopción del Wake up: mientras estén activos los dos, logind rechaza apagar, reiniciar, suspender e
hibernar, venga la orden del menú, del botón, de la tapa o de una terminal. Es un inhibidor
`sleep:shutdown` en modo `block` que pide AGS por D-Bus (`ags/servicios/energia/inhibidorApagado.ts`).

- **Se libera solo** al apagar el Wake up, al vencer su plazo o si AGS muere (el bloqueo es un
  descriptor abierto de AGS). Reiniciar AGS o cerrar sesión lo quita. No se persiste.
- **Vale también para root** desde systemd 257. Lo saltan `systemctl poweroff -i` (con contraseña de
  administrador) y `--force`, además de mantener pulsado el botón físico (corte del firmware).
- `systemctl` falla sin que nadie vea su error, así que el menú y el botón pasan por
  `hypr/scripts/accion-energia.sh`, que notifica el rechazo. Un botón nuevo de energía debe usarlo.
- **El apagado preventivo por batería lo desactiva** al llegar al límite (`ags request
  desbloquear-apagado`; el Wake up sigue activo) y continúa con su cuenta atrás. Cancelarla no lo
  vuelve a activar. Si tras eso sigue bloqueado (inhibidor de otro programa, AGS congelado),
  `apagado-preventivo.sh` avisa y espera sin cerrar ventanas: las cerraría y el apagado fallaría.
- Con el inhibidor puesto, `CanHibernate` responde `inhibited` y no `yes`: quien lo consulte no debe
  leerlo como «este equipo no puede hibernar».

## Los tiempos no viven en `hypridle.conf`

El `.conf` es estático y versionado: sus `timeout` y su `before_sleep_cmd` son variables `$IDLE_*` con
un valor por defecto, pisadas por `source = ~/.cache/gigishell/hypridle.conf`. Ese derivado lo genera
`hypr/scripts/hypridle.sh` (con `jq`) desde `~/.config/gigishell/inactividad.json` (la autoridad;
escribe `ags/servicios/pantalla/inactividadAhorro.ts`) en cada arranque de hypridle.

- **hypridle se lanza siempre con `hypridle.sh`** (autostart y `reinicioHypridle.ts`). A pelo arranca
  con los valores por defecto del `.conf`, no con los del usuario.
- Sin derivado, hyprlang avisa (`source= globbing error`) y sigue con los por defecto; un JSON roto
  produce un derivado vacío, mismo resultado.
- **Duplicados que deben coincidir:** los `$IDLE_*` del `.conf` e `INACTIVIDAD_POR_DEFECTO`
  (`ags/servicios/pantalla/hypridle.ts`), y el criterio «clave inválida → por defecto» (`jq` del
  script y `normalizarInactividad()`), para que Ajustes enseñe lo que usa hypridle.

**Desactivar un tiempo es `timeout = -1`, nunca `0`.** Con `0` el listener se registra y se dispara
al instante (medido en hypridle 0.1.7): ponerlo en «Suspender» apagaría el PC al guardar. Con `-1`
hypridle avisa (`Category has a missing timeout setting`), ignora ese listener y sigue con los
demás. Por eso el script solo acepta `timeout >= 1` del JSON y traduce `{enabled: false}` a `-1`
conservando el número en el JSON.

**«Bloquear» (listener) y «Bloquear al suspender» (`before_sleep_cmd`) son ajustes distintos.** El
segundo (`bloqueoAlSuspender` → `$IDLE_ANTES_DE_DORMIR` = `loginctl lock-session` o vacío) lo dispara
logind ante cualquier suspensión (listener, menú de energía, botón, tapa, `systemctl suspend`), no
cuenta inactividad. Con el listener de bloqueo apagado y este encendido, al despertar sigue
saliendo hyprlock.
