# Brillo: dos hardwares (`system/modules-load.d/`)

El brillo no es una sola cosa. En un **portátil** lo maneja la GPU y el kernel lo publica en
`/sys/class/backlight` → `brightnessctl`. En un **sobremesa** ese directorio está vacío: el brillo del
monitor externo vive en su firmware y solo se habla con él por **DDC/CI** (I2C sobre el cable de vídeo) →
`ddcutil setvcp 10`. Lo implementa `ags/servicios/pantalla/brightness.ts`, que elige el backend solo; ver
[`ags/servicios/pantalla/CLAUDE.md`](../../../ags/servicios/pantalla/CLAUDE.md).

## DDC necesita `i2c-dev`

Sin el módulo **`i2c-dev`** no existen `/dev/i2c-*`, `ddcutil` no ve nada y el slider **desaparece** (correcto:
no hay backend). Lo persiste `system/modules-load.d/i2c-dev.conf`, que, como la regla udev de USB, va a `/etc`
y **no se symlinkea**: lo copia `install.sh` y hace el `modprobe` para no obligar a reiniciar. En una máquina
ya montada:

```sh
sudo install -Dm644 system/modules-load.d/i2c-dev.conf /etc/modules-load.d/i2c-dev.conf
sudo modprobe i2c-dev   # modules-load.d solo actúa en el arranque
```

El **acceso** a los nodos no requiere más: la regla udev del paquete `ddcutil`
(`/usr/lib/udev/rules.d/60-ddcutil-i2c.rules`) marca los buses de la tarjeta gráfica con `TAG+="uaccess"`
(ACL para el usuario de la sesión): no hace falta el grupo `i2c` ni relogear.

## Suelo de hardware, y por debajo gamma

`setvcp 10 0` es el mínimo que acepta la electrónica del panel, y en un OLED sigue siendo claramente
luminoso. Por eso el slider tiene dos tramos: sobre un suelo manda el hardware (DDC/backlight) y por debajo se
atenúa el **gamma** con `hyprsunset` (CTM del KMS), el mismo proceso que sostiene la luz nocturna.
`applyNight()` (`ags/servicios/pantalla/service.ts`) decide los dos canales y el adaptador `hyprsunset.ts`, del
mismo directorio, controla el proceso: lo mantiene vivo si lo pide cualquiera y usa una temperatura neutra
(6000 K) cuando solo hace falta para el gamma (si no, bajar el brillo encendería la luz nocturna). El reparto es puro y probado (`atenuacion.ts`). El gamma no deja
residuo (muere con la sesión), al revés que el valor DDC, que el monitor graba en su firmware.

## Brillo en modo ahorro

`ags/servicios/energia/brilloAhorro.ts` aplica el objetivo calculado por
`brilloAhorroCalculo.ts`. El modo fijo nunca sube el brillo; cuando el valor de partida ya está
por debajo del objetivo, se usa la reducción relativa. El objetivo siempre parte del brillo
apuntado antes del ahorro, no del valor vivo, para que las reconciliaciones no acumulen rebajas.

No hay una señal que identifique quién cambió el brillo. El servicio compara el valor vivo con
el último que aplicó: si divergen más que la tolerancia de cuantización del hardware, cede el
control al usuario, descarta el apunte y no restaura ni vuelve a imponer el objetivo.

El brillo DDC queda grabado en el monitor aunque muera AGS. Por eso el valor previo se guarda
síncronamente en `power-save/config.json` antes de cambiar el hardware y se restaura en el
siguiente arranque. Así la suscripción que persiste `display.json` no adopta como preferencia
del usuario un valor impuesto por el ahorro.

La suspensión falsa mantiene un ciclo de vida distinto y no aplica este ajuste. Para su diseño,
incluida la razón por la que no se baja el brillo al apagar la pantalla, ver
[`docs/suspension-falsa.md`](../../suspension-falsa.md).

## `brightnessctl` siempre con `-c backlight`

Solo se invoca desde `brightness.ts` y desde el respaldo `brillo/` (`gigishell-brillo`, para cuando AGS no
atiende), siempre con `-c backlight`. **Sin dispositivos de clase `backlight` no falla**: cae al primer
dispositivo de clase `leds` y acaba encendiendo el LED de scroll-lock del teclado, devolviendo 0 (fallo mudo
que la UI no puede detectar). Las teclas `XF86MonBrightness*` de `keybinds.lua` no lo llaman: van por
`ags request brightness-up|down` vía `pedir-ags.sh` (aplica al backend que haya y enseña el OSD) con
`gigishell-brillo` de reserva, y `inicializador/init.sh` lo llama con `-c backlight` solo si existe esa clase.

El punto de entrada Rust del respaldo es [`brillo/src/main.rs`](../../../brillo/src/main.rs); sus constantes,
espejo de [`atenuacion.ts`](../../../ags/servicios/pantalla/atenuacion.ts), se comparan en
[`bin/preflight.sh`](../../../bin/preflight.sh).
