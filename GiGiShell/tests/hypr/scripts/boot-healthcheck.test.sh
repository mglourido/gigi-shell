#!/usr/bin/env bash
# boot-healthcheck.sh: silencio en un equipo sano (cualquier falso positivo se repite en cada
# arranque), cada problema con su dato legible, y el resumen a partir de tres.
# Los falsos imitan el formato real de systemctl, journalctl y systemd-analyze.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades ls grep wc tail mv date mkdir awk paste sort tr sed head cat basename timeout id rm dirname
LOG=$CASA/.cache/gigishell/boot-healthcheck.log
S=$T/sis
anotar notify-send
# Como el real: sin --plain, las unidades caídas llevan «●» delante.
falso systemctl "case \"\$*\" in
  --failed*) m=''; [[ \"\$*\" == *--plain* ]] || m='● '
             while read -r u; do echo \"\$m\$u loaded failed failed Servicio de prueba\"; done < '$S/fallidas';;
  is-failed*) exit 1;;
  *) exit 0;;
esac"
falso journalctl "case \"\$*\" in
  '-b -1 -p err'*) cat '$S/previo_err';;
  '-b -1'*) cat '$S/previo';;
  '-b -p err'*) cat '$S/err';;
  *) cat '$S/journal';;
esac"
falso systemd-analyze "echo \"Startup finished in 1.2s (kernel) + 3s (userspace) = \$(cat '$S/tiempo') \"
echo 'graphical.target reached after 3s in userspace.'"
falso df "cat '$S/df'"
falso ip "cat '$S/ip'"
falso ping "[[ ! -e '$S/sin_red' ]]"
falso swapon ":"
falso sensors "cat '$S/sensors'"
falso rfkill "cat '$S/rfkill'"
falso aplay "echo 'card 0: PCH [Falsa], device 0: X'"
falso lsusb ":"
falso nvidia-smi "echo \"nvidia-smi \$*\" >> '$REG'; exit 1"

copiar boot-healthcheck.sh /sys/class/power_supply "$S/ps" /sys/bus/pci/devices "$S/pci" \
    /sys/module/nvidia "$S/modulo" '/dev/nvme?' "$S/dev/nvme?" '/dev/sd?' "$S/dev/sd?"

sano() {
    rm -rf "${S:?}" "${LOG:?}"; mkdir -p "$S/ps" "$S/pci" "$S/dev"
    : > "$S/fallidas"; : > "$S/err"; : > "$S/previo"; : > "$S/previo_err"; : > "$S/journal"; : > "$S/sensors"; : > "$S/rfkill"
    echo 18.2s > "$S/tiempo"
    mkdir -p "$S/pci/0000:00:00.0"; echo 0x060000 > "$S/pci/0000:00:00.0/class"
    printf '%s\n' 'Filesystem Size Used Avail Use% Mounted on' '/dev/falso1 100G 50G 50G 50% /' 'tmpfs 1G 1G 0 100% /run/x' > "$S/df"
    printf '%s\n' '1: lo: <LOOPBACK,UP> state UNKNOWN' '2: enp0falso: <BROADCAST,UP> state UP' > "$S/ip"
}
revisar() { limpiar_registro; aislado "$BASH_REAL" "$COPIA" > "$T/sal" 2>&1; }
bateria() { mkdir -p "$S/ps/BAT0"; echo Battery > "$S/ps/BAT0/type"; echo "$1" > "$S/ps/BAT0/energy_full"; echo 100 > "$S/ps/BAT0/energy_full_design"; }

sano; revisar
igual "equipo sano: rc 0 sin ruido por la salida" "0:" "$?:$(cat "$T/sal")"
igual "equipo sano: ningún aviso" "" "$(registro)"
contiene "y queda en el log" 'Todo OK' "$(cat "$LOG")"
aislado XDG_CACHE_HOME="$T/cache personalizada" "$BASH_REAL" "$COPIA" > "$T/sal" 2>&1
contiene "escribe el log en la caché XDG" 'Todo OK' "$(cat "$T/cache personalizada/gigishell/boot-healthcheck.log")"

sano; printf 'uno.service\ndos.mount\n' > "$S/fallidas"; revisar
contiene "servicios fallidos por su nombre" '2 servicio\(s\) no arrancaron: uno\.service,dos\.mount' "$(registro)"

# Las líneas sangradas son la continuación de un mensaje (volcados de memoria), no otra fuente.
sano
cat > "$S/err" <<'FIN'
dic 25 10:00:00 equipo systemd-coredump[900]: Process 800 (prueba) of user 1000 dumped core.
                                                     Stack trace of thread 800:
                                                     ELF object binary architecture: AMD x86-64
dic 25 10:00:01 equipo systemd-coredump[901]: otra vez
dic 25 10:00:02 equipo kernel: ACPI BIOS Error (bug): ruido conocido
FIN
revisar
contiene "una fuente, sin contar continuaciones ni ruido" '1 fuente\(s\) con errores: systemd-coredump,? —' "$(registro)"
contiene "«warning» sale como urgencia válida" 'arranque.errores-journal --urgency=normal' "$(registro)"

# Tiempos tal como los escribe systemd (format_timespan)
lento() { sano; echo "$1" > "$S/tiempo"; revisar; grep -c arranque.lento "$REG"; }
igual "29.9 s" 0 "$(lento '29.999s')"
igual "31 s" 1 "$(lento '31.002s')"
igual "1 min y medio segundo (sin campo de segundos)" 1 "$(lento '1min 500ms')"
igual "sin ruido al interpretarlo" "" "$(cat "$T/sal")"
igual "2 min justos" 1 "$(lento '2min')"
igual "más de una hora" 1 "$(lento '1h 2min 3.456s')"
igual "menos de un segundo" 0 "$(lento '950ms')"

sano; bateria 80; revisar; igual "batería al 80 %: sana" "" "$(registro)"
sano; bateria 79; revisar; contiene "al 79 %" 'BAT0: salud al 79%' "$(registro)"

sano; bateria 50; : > "$S/sin_red"; revisar
veces "dos problemas, dos avisos" 2 '^notify-send' "$(registro)"
no_contiene "sin resumen" 'arranque.resumen' "$(registro)"
sano; bateria 50; : > "$S/sin_red"
printf '%s\n' 'Filesystem Size Used Avail Use% Mounted on' '/dev/falso1 100G 95G 5G 95% /media/mis datos' > "$S/df"
revisar
veces "tres, uno solo" 1 '^notify-send' "$(registro)"
contiene "crítico si alguno lo es" 'arranque.resumen --urgency=critical .*3 problemas en el arranque' "$(registro)"

sano; printf '%s\n' 'algo' > "$S/previo"; echo 'kernel: PM: suspend of devices failed' > "$S/previo_err"; revisar
contiene "suspensión fallida del arranque anterior" 'arranque.suspension-fallida' "$(registro)"
sano; echo 'sddm-helper: nowatchdog watchdog timeout' > "$S/previo"; revisar
igual "el log de Xorg dentro de sddm no es un reinicio forzado" "" "$(registro)"

# Una dGPU dormida no se despierta para preguntarle.
sano; mkdir -p "$S/pci/0000:01:00.0/power" "$S/modulo"
echo 0x030200 > "$S/pci/0000:01:00.0/class"; echo 0x10de > "$S/pci/0000:01:00.0/vendor"
echo suspended > "$S/pci/0000:01:00.0/power/runtime_status"
revisar; igual "dormida: ni aviso ni nvidia-smi" "" "$(registro)"
echo active > "$S/pci/0000:01:00.0/power/runtime_status"
revisar; contiene "despierta y sin responder" 'arranque.nvidia-error' "$(registro)"
rmdir "$S/modulo"; revisar; contiene "presente sin driver" 'arranque.nvidia-sin-driver' "$(registro)"

sano; mkdir -p "${LOG%/*}"; printf 'línea %s\n' {1..600} > "$LOG"
revisar
(( $(wc -l < "$LOG") <= 510 )) || fallo "el log no se recorta: $(wc -l < "$LOG") líneas"
fin
