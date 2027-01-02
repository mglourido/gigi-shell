#!/usr/bin/env bash
# gigishell-guardian: el relevo de un daemon por otro con la protección ya puesta (necesita root).
#
#   sudo bash ~/GiGiShell/guardian/pruebas/relevo.sh
#
# Protege un fichero de usar y tirar y comprueba que sigue denegado: tras una caída, tras
# relevar al daemon con mapas compatibles (que se reutilizan) y ante un binario cuyo mapa
# `protegidos` tiene otro tamaño (que no carga y no se lleva la protección por delante).
#
# No se ejecuta si el servicio está activo o ya hay una política: la suya es temporal y se borra.
# Imprime OK/FALLO por caso y termina con "---- fallos: N" (código de salida N).
set -u

if [ "$(id -u)" -ne 0 ] || [ -z "${SUDO_USER:-}" ]; then
    echo "relevo.sh: ejecútalo con sudo desde tu usuario." >&2
    exit 1
fi

GUARDIAN_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CASA="$(getent passwd "$SUDO_USER" | cut -d: -f6)"
UID_USUARIO="$(id -u "$SUDO_USER")"
CACHE="$CASA/.cache/gigishell/cargo"
RAIZ=/sys/fs/bpf/gigishell-guardian
DATOS=/var/lib/gigishell-guardian

if systemctl is-active --quiet gigishell-guardian.service || [ -e "$RAIZ" ] || [ -e "$DATOS/politica.json" ]; then
    echo "relevo.sh: hay una protección en marcha o una política guardada; no la toco." >&2
    exit 1
fi

como_usuario() { sudo -u "$SUDO_USER" "$@"; }
compilar() { # compilar <carpeta del crate> <target>
    como_usuario env HOME="$CASA" CARGO_TARGET_DIR="$2" \
        bash -c 'export PATH="$HOME/.cargo/bin:$PATH"; cd "$1" && cargo build --release --locked' _ "$1"
}

TMP="$(como_usuario mktemp -d)"
PID=""
HABIA_DATOS=0
[ -d "$DATOS" ] && HABIA_DATOS=1
BIN="$CACHE/guardian/release/gigishell-guardian"
OTRO="$CACHE/guardian-incompatible/release/gigishell-guardian"

limpiar() {
    [ -n "$PID" ] && kill -TERM "$PID" 2>/dev/null && wait "$PID" 2>/dev/null
    [ -x "$BIN" ] && "$BIN" --tras-parada >/dev/null 2>&1
    rm -rf "$RAIZ" "$TMP"
    rm -f "$DATOS/politica.json" "$DATOS/historial.jsonl"
    [ "$HABIA_DATOS" -eq 0 ] && rmdir "$DATOS" 2>/dev/null
}
trap limpiar EXIT

fallos=0
check() { # check <texto> <código>
    if [ "$2" -eq 0 ]; then echo "OK    - $1"; else echo "FALLO - $1"; fallos=$((fallos + 1)); fi
}

echo "== compilando el daemon y una variante con un mapa incompatible =="
compilar "$GUARDIAN_DIR" "$CACHE/guardian" || exit 1
como_usuario cp -r "$GUARDIAN_DIR" "$TMP/crate"
como_usuario sed -i '0,/__uint(max_entries, 4096);/s//__uint(max_entries, 2048);/' "$TMP/crate/src/bpf/guardian.bpf.c"
compilar "$TMP/crate" "$CACHE/guardian-incompatible" || exit 1

FICHERO="$TMP/protegido.txt"
como_usuario sh -c 'echo secreto > "$1"' _ "$FICHERO"
install -d -m 700 "$DATOS"
cat >"$DATOS/politica.json" <<JSON
{ "version": 1, "categorias_por_defecto": {},
  "ficheros": [{ "id": 1, "ruta": "$FICHERO", "dev": 0, "ino": 0, "fsid": 0, "estado": "activo",
                 "anadido": 0, "categorias": {}, "permisos": [] }] }
JSON

denegado() { ! como_usuario cat "$FICHERO" >/dev/null 2>&1 && ! como_usuario chmod 600 "$FICHERO" >/dev/null 2>&1; }
mapa() { bpftool map show pinned "$RAIZ/protegidos" 2>/dev/null | head -1 | cut -d: -f1; }
arrancar() { # arrancar <binario> <registro>: 0 si llega a «activo»
    GUARDIAN_UID="$UID_USUARIO" "$1" >"$2" 2>&1 </dev/null &
    PID=$!
    local i
    for ((i = 0; i < 50; i++)); do
        grep -q 'activo (' "$2" && return 0
        kill -0 "$PID" 2>/dev/null || return 1
        sleep 0.1
    done
    return 1
}
caida() { # como la ve systemd: muerte en seco y después ExecStopPost
    kill -9 "$PID"
    wait "$PID" 2>/dev/null
    PID=""
    "$BIN" --tras-parada
}

echo "== relevo =="
arrancar "$BIN" "$TMP/1.log" || { cat "$TMP/1.log" >&2; exit 1; }
denegado; check "protege el fichero" $?
primero="$(mapa)"

caida
denegado; check "sigue denegando tras una caída" $?

arrancar "$BIN" "$TMP/2.log"; check "el relevo compatible arranca" $?
[ -n "$primero" ] && [ "$(mapa)" = "$primero" ]
check "reutiliza el mapa anclado (id $primero)" $?
denegado; check "sigue denegando tras el relevo" $?
caida

! arrancar "$OTRO" "$TMP/3.log"; check "el binario incompatible no arranca" $?
PID=""
grep -q 'fallo cargando el objeto BPF' "$TMP/3.log"; check "lo dice al fallar la carga" $?
[ "$(mapa)" = "$primero" ]; check "la carga fallida conserva el mapa anterior" $?
denegado; check "sigue denegando con la carga anterior" $?

arrancar "$BIN" "$TMP/4.log"; check "el daemon bueno vuelve a arrancar" $?
kill -TERM "$PID"
wait "$PID" 2>/dev/null
PID=""
[ ! -e "$RAIZ" ] && como_usuario cat "$FICHERO" >/dev/null 2>&1
check "la parada limpia retira la protección" $?

[ "$fallos" -eq 0 ] || tail -n 20 "$TMP"/*.log
echo "---- fallos: $fallos"
exit "$fallos"
