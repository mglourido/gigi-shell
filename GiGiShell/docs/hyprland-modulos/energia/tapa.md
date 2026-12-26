# Tapa del portátil: `gigishell/tapa.lua` + `tapa-inhibidor.sh`

Ajustes > Energía decide qué hace **cerrar la tapa**: suspender (de fábrica), suspensión falsa, hibernar,
bloquear, apagar la pantalla, apagar el equipo o nada. La ejecuta `GiGiShell.tapa_cerrada()` desde el
bind `switch:on:Lid Switch` de `gigishell/keybinds.lua`, con `{ locked = true }` (la tapa se cierra sobre
todo con la sesión bloqueada).

Mismo reparto que el [botón de encendido](boton-encendido.md): el shell solo guarda la elección
(`accionTapa` en `preferences.json`) y el config la relee en cada cierre. `tapa.lua` **toma prestada la
tabla de acciones de `boton-apagado.lua`** (por `__index` sobre una tabla vacía, no por referencia directa:
escribir en la del botón le añadiría acciones que su UI no ofrece) para que «suspender» y «bloquear»
signifiquen lo mismo en los dos sitios: `ags request suspend` respeta el ajuste «sustituir la suspensión
real por la falsa», y bloquear pasa por `bloquear.sh`.

Diferencias deliberadas con el botón:

- **Vocabulario podado y ampliado.** Fuera `menu` (invisible con la tapa cerrada), `reiniciar` y
  `cerrarSesion` (a ciegas, atados a un gesto que se hace sin querer). Dentro `suspensionFalsa`, por el
  request **`suspension-falsa-entrar`** de `ags/puentes.ts`, que **entra y no alterna**: cerrar la tapa ya
  dentro tiene que dejarla puesta, y `toggle-suspension-falsa` sacaría de ella con nadie delante.
- **La cuenta atrás del botón, si está en marcha, se adelanta**: `tapa_cerrada()` llama primero a
  `confirmar_pendiente()` y ejecuta la acción del botón; ni `accionTapa` ni la excepción de pantalla
  externa cuentan ahí.
- **Abrir la tapa enciende la pantalla siempre** (`switch:off:Lid Switch` → `GiGiShell.tapa_abierta()`),
  sin mirar la preferencia: abrir a un panel negro parece que el portátil no ha despertado. Usa la tabla
  `hl.dsp.dpms({ action = "on" })` ([salir de suspensión](salir-suspension.md)).

## La tapa no se le quita a logind desde `/etc`

logind gestiona el interruptor a nivel de asiento (`HandleLidSwitch`, `suspend` de fábrica), así que sin
desactivarlo suspende pase lo que pase. Con el botón un `ignore` en `/etc` es correcto (si el bind falla
se pierde un botón). Con la tapa `ignore` sería **permanente** y valdría también para el saludador, los TTY
y una sesión caída: **cerrar el portátil en la pantalla de login lo dejaría encendido dentro de la
mochila**, sin síntoma hasta que quema.

La salida es un **inhibidor** de logind (`--what=handle-lid-switch --mode=block`), sin privilegios y
válido solo mientras alguien lo sostiene. Lo sostiene `hypr/scripts/tapa-inhibidor.sh`, lanzado a t=0:

- Envuelve un **`tail --pid=<PID de Hyprland> -f /dev/null`**: bloqueado en el kernel y termina cuando
  Hyprland muere. No un `sleep infinity` ni el PID de la shell: con `KillUserProcesses=no` (de fábrica)
  un proceso suelto sobrevive al cierre de sesión, y un inhibidor huérfano dejaría la tapa muerta para el
  siguiente usuario sin que nadie lo vea.
- **Guarda de instancia única**: `hyprctl reload full-reset` re-ejecuta el autostart y apilaría uno por
  recarga.
- Sin `systemd-inhibit` o sin Hyprland al que atarse, **sale con 0 sin tomar el inhibidor**: logind
  conserva la tapa y suspende, que es lo correcto con el escritorio ausente. Mismo fail-open en
  `tapa_cerrada()`: va en `pcall` y cualquier error suspende.

**La UI comprueba que el inhibidor esté puesto**, no un fichero (`systemd-inhibit --list` en
`ags/servicios/energia/tapaPortatil.ts`), y busca el nombre `GiGiShell`: que otro programa inhiba la tapa
no garantiza que nuestro bind se ejecute. Igual que en el botón: `null` no avisa, y con `suspender`
tampoco.

**«No hacer nada si hay pantalla externa» se repone a mano.** `HandleLidSwitchDocked` es `ignore` de
fábrica: con un monitor conectado logind no suspende al cerrar. Sin el interruptor esa regla se perdía en
silencio, así que `tapa.lua` la reimplementa sobre `hl.get_monitors({ all = true })`: una salida activada cuyo
nombre no empieza por `eDP`/`LVDS`/`DSI` (ni `FALLBACK`/`HEADLESS`, que no son pantallas) es externa. **El `all` es
necesario**: la lista normal omite las que están en espejo, y un proyector duplicando el panel suspendía el portátil
al cerrarlo. Con `all` vienen también las desactivadas, que se descartan por `enabled`: con el externo apagado el
portátil tiene que suspender. Aquí es conmutable y nace encendida
para no cambiar el comportamiento heredado.

- La tarjeta **no se pinta sin tapa** (`/proc/acpi/button/lid` vacío): es la excepción al criterio de
  pintarla siempre (brillo, firmas de ClamAV), porque sin tapa la pregunta no existe.
- El nombre del dispositivo va **literal** en el bind (Hyprland compara la cadena tal cual, sin
  comodín). `Lid Switch` es como el kernel llama al interruptor ACPI de la tapa; ver el de una máquina
  en `hyprctl devices`, sección *Switches*. En un equipo sin tapa el bind no se dispara nunca.
