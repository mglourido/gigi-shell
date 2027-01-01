# CLAUDE.md — system

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`system/` (ficheros que van a `/etc` y `/usr/local/bin`, **no** se symlinkean: se instalan con `sudo` —
la regla udev de escritura en USB, la carga del módulo `i2c-dev`, los perfiles TLP, el helper de
firmas de ClamAV, el helper de limpieza de disco, el helper de bloqueo de la cámara, el helper de la fila F1–F12 del teclado (`system/teclado/`), el helper y la
preparación de la **hibernación**, la cesión del
botón de encendido a Hyprland, la configuración de SDDM y la unidad systemd de la **protección de
archivos** (`system/guardian/`); ver las secciones de USB, de brillo, de TLP, de ClamAV, de almacenamiento, de
cámara, de hibernación, del botón de encendido y de protección de archivos).

## Prioridad del panel (`system/ananicy/`)

Si se elige dar prioridad al panel, `install.sh` incluye `ananicy-cpp` en la transacción de
paquetes cuando falta. Copia la regla antes de arrancar o recargar el servicio.

`gigishell-ags.rules` es JSON de Ananicy, no una regla de udev, aunque comparta extensión. Ananicy casa
por `argv[0]`: el nombre se lo da `ags/scripts/ananicy/gjs`, y si cambia en un sitio y no en el otro la regla
deja de aplicarse sin ningún error.

## Teclado: F1–F12 (`system/teclado/`)

`gigishell-teclado-fn {estandar|multimedia|status}` fija `hid_apple.fnmode`. Hace falta porque
teclados SONiX como el Calibur V2 PRO se anuncian como teclado de Apple (`05ac:0250`) y el
`fnmode=3` («auto») del kernel solo reconoce como no-Apple una lista fija de nombres: la fila F
manda multimedia y F1–F12 solo salen con Fn. XKB/Hyprland no pueden arreglarlo (el keycode ya llega
cambiado). Persiste con **dos** ficheros, y los dos hacen falta: `modprobe.d` para cargas tardías y
`tmpfiles.d` (escribe en sysfs al arrancar) porque con el hook `keyboard` el módulo suele cargarse
desde el initramfs, que lleva el `modprobe.d` viejo hasta regenerarlo. La presencia del de
`modprobe.d` es el interruptor. Lo usa `ags/servicios/dispositivos/teclasFn.ts`; sin helper o sin
`hid_apple` cargado la fila no se pinta.

Limpieza de `/var/tmp`: fuera `systemd-private-*` (es de servicios vivos). Hibernación: solo se reescribe una línea de
GRUB que se sabe leer entera; si no, se avisa, porque sustituirla borraría parámetros del kernel.
