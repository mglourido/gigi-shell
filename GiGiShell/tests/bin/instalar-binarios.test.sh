#!/usr/bin/env bash
# Los `<crate>/instalar.sh`: compilan y copian los binarios que usa el shell (guardian, además, con
# sudo). Se ejecutan sobre una copia del árbol con `cargo`, `sudo` y `systemctl` falsos.
source "$(dirname "$0")/../hypr/scripts/_aislado.sh"

utilidades dirname readlink install mkdir grep sed tail
ARBOL=$T/arbol
mkdir -p "$ARBOL/bin" "$ARBOL/system/guardian"
cp "$RAIZ/bin/rust-optimizacion.sh" "$ARBOL/bin/"
cp "$RAIZ/system/guardian/gigishell-guardian.service" "$ARBOL/system/guardian/"

CRATES=()
for manifiesto in "$RAIZ"/*/Cargo.toml; do
    crate=$(basename "$(dirname "$manifiesto")")
    mkdir -p "$ARBOL/$crate"
    [[ -f "$RAIZ/$crate/instalar.sh" ]] || { fallo "$crate no tiene instalar.sh"; continue; }
    cp "$RAIZ/$crate/instalar.sh" "$ARBOL/$crate/"
    [[ $crate == guardian ]] || CRATES+=("$crate")
done
(( ${#CRATES[@]} >= 6 )) || fallo "se esperaban al menos seis binarios de usuario" "${CRATES[*]}"

# `cargo` falso: apunta desde dónde y cómo se le llama; FALLA=test|build lo hace fallar ahí.
cargo_falso() {
    falso cargo "echo \"cargo \$* [\${PWD##*/}] \$CARGO_TARGET_DIR\" >> '$REG'
[[ \$1 == \"\${FALLA:-}\" ]] && exit 101
if [[ \$1 == build ]]; then
    mkdir -p \"\$CARGO_TARGET_DIR/release\"
    printf nuevo > \"\$CARGO_TARGET_DIR/release/gigishell-\${PWD##*/}\"
fi"
}
anotar busctl

for crate in "${CRATES[@]}"; do
    destino=$CASA/.local/bin/gigishell-$crate
    objetivo=$CASA/.cache/gigishell/cargo/$crate
    rm -f "${BIN:?}/cargo"

    salida=$(aislado "$BASH_REAL" "$ARBOL/$crate/instalar.sh" 2>&1); codigo=$?
    igual "$crate sin cargo: código" 1 "$codigo"
    contiene "$crate sin cargo lo dice" "Falta cargo" "$salida"
    [[ ! -e $destino ]] || fallo "$crate sin cargo instaló algo"

    cargo_falso
    limpiar_registro
    salida=$(aislado "$BASH_REAL" "$ARBOL/$crate/instalar.sh" 2>&1); codigo=$?
    igual "$crate: código ($salida)" 0 "$codigo"
    igual "$crate: tests antes de compilar, en su carpeta y con su caché" \
        "cargo test --release --quiet [$crate] $objetivo
cargo build --release --quiet [$crate] $objetivo" "$(grep '^cargo' "$REG")"
    [[ -x $destino && $(< "$destino") == nuevo ]] || fallo "$crate no quedó instalado y ejecutable en ~/.local/bin"

    for paso in test build; do
        printf viejo > "$destino"
        aislado FALLA=$paso "$BASH_REAL" "$ARBOL/$crate/instalar.sh" >/dev/null 2>&1; codigo=$?
        (( codigo != 0 )) || fallo "$crate: falla cargo $paso y sale con 0"
        igual "$crate: falla cargo $paso y el binario anterior sigue" viejo "$(< "$destino")"
    done

    # Un fallo al copiar tampoco debe quitar el binario que seguía funcionando.
    falso install 'exit 1'
    printf viejo > "$destino"
    aislado "$BASH_REAL" "$ARBOL/$crate/instalar.sh" >/dev/null 2>&1; codigo=$?
    (( codigo != 0 )) || fallo "$crate: falla install y sale con 0"
    igual "$crate: falla install y el binario anterior sigue" viejo "$(< "$destino")"
    rm -f "${BIN:?}/install"
    utilidades install
done

# ── notif-respaldo: además, la activación D-Bus ──────────────────────────────
destino=$CASA/.local/bin/gigishell-notif-respaldo
servicio=$CASA/datos/dbus-1/services/org.freedesktop.Notifications.service
falso busctl "exit 1"
salida=$(aislado XDG_DATA_HOME="$CASA/datos" "$BASH_REAL" "$ARBOL/notif-respaldo/instalar.sh" 2>&1); codigo=$?
igual "sin poder recargar el bus, instala igual" 0 "$codigo"
contiene "y avisa" "no se pudo recargar el bus" "$salida"
igual "el servicio D-Bus apunta al binario instalado" \
    "[D-BUS Service]
Name=org.freedesktop.Notifications
Exec=$destino" "$(< "$servicio")"
rm -f "${servicio:?}"
aislado FALLA=build XDG_DATA_HOME="$CASA/datos" "$BASH_REAL" "$ARBOL/notif-respaldo/instalar.sh" >/dev/null 2>&1
[[ ! -e $servicio ]] || fallo "sin binario no se declara la activación"

# ── guardian ─────────────────────────────────────────────────────────────────
printf 'capability,landlock,yama,bpf\n' > "$T/lsm"
texto=$(< "$ARBOL/guardian/instalar.sh")
[[ $texto == */sys/kernel/security/lsm* ]] || fallo "guardian/instalar.sh ya no mira el LSM"
printf '%s\n' "${texto//\/sys\/kernel\/security\/lsm/$T\/lsm}" > "$ARBOL/guardian/instalar.sh"

falso id 'echo "${UID_FALSO:-1234}"'
anotar clang bpftool
falso systemctl "echo \"systemctl \$*\" >> '$REG'; [[ -e '$T/activo' ]]"
# `sudo` nunca ejecuta nada: apunta la orden y guarda lo que le llegue por la entrada.
falso sudo "echo \"sudo \$*\" >> '$REG'
if [[ \"\$*\" == *'/dev/stdin '* ]]; then
    while IFS= read -r l; do printf '%s\n' \"\$l\"; done > '$T/unidad'
fi"

guardian() { limpiar_registro; aislado "$@" 2>&1; }
INSTALAR=("$BASH_REAL" "$ARBOL/guardian/instalar.sh")

salida=$(guardian UID_FALSO=0 "${INSTALAR[@]}"); codigo=$?
igual "como root: código" 1 "$codigo"
no_contiene "como root no instala" '^sudo|^cargo' "$(registro)"

rm -f "${BIN:?}/clang" "${BIN:?}/bpftool"
salida=$(guardian "${INSTALAR[@]}"); codigo=$?
igual "sin clang ni bpftool: código" 1 "$codigo"
contiene "nombra lo que falta" 'Faltan: clang bpftool' "$salida"
no_contiene "y no sigue" '^sudo|^cargo' "$(registro)"
anotar clang bpftool

printf 'capability,landlock,yama\n' > "$T/lsm"
salida=$(guardian "${INSTALAR[@]}"); codigo=$?
igual "sin BPF LSM: código" 1 "$codigo"
no_contiene "sin BPF LSM no instala" '^sudo|^cargo' "$(registro)"
printf 'capability,landlock,yama,bpf\n' > "$T/lsm"

salida=$(guardian FALLA=test "${INSTALAR[@]}"); codigo=$?
(( codigo != 0 )) || fallo "guardian: fallan los tests y sale con 0"
no_contiene "con los tests en rojo no se toca el sistema" '^sudo' "$(registro)"

objetivo=$CASA/.cache/gigishell/cargo/guardian
salida=$(guardian "${INSTALAR[@]}"); codigo=$?
igual "instalación: código ($salida)" 0 "$codigo"
igual "instalación apagada: lo que pide con sudo" \
    "sudo install -Dm755 $objetivo/release/gigishell-guardian /usr/local/bin/gigishell-guardian
sudo install -Dm644 categorias.json /usr/local/share/gigishell-guardian/categorias.json
sudo install -Dm644 /dev/stdin /etc/systemd/system/gigishell-guardian.service
sudo systemctl daemon-reload" "$(grep "^sudo" "$REG")"
contiene "la unidad lleva el UID del usuario" '^Environment=GUARDIAN_UID=1234$' "$(< "$T/unidad")"
no_contiene "no queda la plantilla" '__UID__' "$(grep -v '^#' "$T/unidad")"

: > "$T/activo"
guardian "${INSTALAR[@]}" >/dev/null
contiene "ya encendido: se reinicia con el binario nuevo" '^sudo systemctl restart gigishell-guardian.service$' "$(registro)"
no_contiene "instalar nunca lo habilita" '^sudo systemctl (enable|start)' "$(registro)"

salida=$(guardian "${INSTALAR[@]}" --quitar); codigo=$?
igual "--quitar: código" 0 "$codigo"
contiene "--quitar lo apaga antes" '^sudo systemctl disable --now gigishell-guardian.service$' "$(head -n1 "$REG")"
contiene "--quitar borra binario y unidad" '^sudo rm -f /usr/local/bin/gigishell-guardian /etc/systemd/system/gigishell-guardian.service$' "$(registro)"
no_contiene "la política del usuario no se borra" '/var/lib' "$(registro)"
no_contiene "--quitar no compila" '^cargo' "$(registro)"

fin
