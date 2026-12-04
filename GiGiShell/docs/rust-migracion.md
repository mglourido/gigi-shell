# Binarios Rust del shell

Conclusión de la auditoría del 2026-09-06: **ningún script tiene un problema de CPU que Rust
resuelva** (los monitores en reposo cuestan ~0 %). Lo que Rust sí mejora es el **número de
procesos** y la **mantenibilidad**. Los binarios son
obligatorios: no hay respaldo en shell ni en TypeScript. Solo quedan los que actúan **durante la
sesión** ante un fallo real: `notif-respaldo` y `brillo` con AGS caído, y el fundido de awww si
`gigishell-transicion-fondo` falla al cambiar de fondo.

Regla: un `.sh` que cuesta ~0 y funciona se queda en shell. Los one-shot, los botones y los
wrappers de CLIs (`udisksctl`, `pacman`, `clamscan`, `rofi`) no se migran nunca: shell es el
lenguaje correcto para orquestar programas.

## Diseño: un solo daemon, `gigishell-eventd`

- Crate en `eventd/` (raíz de GiGiShell, sin symlink: no es config). Binario en
  `~/.local/bin/gigishell-eventd`, instalado con `eventd/instalar.sh` o con el paso del
  instalador `bash install.sh`. **Rust es obligatorio** para instalar el shell: sin `cargo`
  el instalador lanza el instalador oficial de rustup (`curl … https://sh.rustup.rs | sh`) y,
  si sigue sin haberlo, cancela la instalación (`asegurar_rust`). Un binario que no compile no
  detiene el instalador: lo anota en el resumen final diciendo qué deja de funcionar.
- `bin/preflight.sh --installed` falla si el binario falta y avisa si es **más viejo que
  `eventd/src`**: un binario sin recompilar tras cambiar una regla seguiría aplicando la vieja
  sin ningún síntoma.
- **Sin tokio: un hilo por fuente.** Journal en el principal (`sd_journal_wait`), inotify en otro
  (`poll(2)` con el plazo de su ventana de agrupación), unidades y SMART en otros dos (`sleep`
  entre pasadas). Los sondeos llaman a programas que pueden tardar segundos (`smartctl` despierta
  discos) y en un solo bucle retrasarían los avisos del journal. Cuatro hilos quietos no cuestan
  nada; tokio compensaría con decenas de fuentes, no con cuatro.
- **Dependencias mínimas**: `libc` y `serde_json`. sd-journal por FFI directa (ocho funciones,
  `build.rs` enlaza `libsystemd`).
- **Contrato**: avisos con id `x-gigishell-event` por `notify-send`, y las claves de
  `security.json` (releídas en caliente). **No depende de AGS**: la vigilancia de seguridad tiene
  que sobrevivir a un crash del shell.
- **Lo lanza `hypr/gigishell/autostart.lua`** (`~/.local/bin/gigishell-eventd`). Son dos procesos:
  un supervisor que relanza al trabajador si se cae (y avisa) y, tras 5 caídas en 10 min, avisa
  en crítico y se detiene.
- **Una sola instancia, y la nueva gana** (`flock` en `$XDG_RUNTIME_DIR/gigishell-eventd.pid`):
  relanzar es volver a ejecutarlo.

## Dónde se compila: `~/.cache/gigishell/cargo/<crate>`, nunca dentro del repo

Vale para los dos crates, `eventd/` y `guardian/`, y para cualquiera que se añada. `target/`
dentro del árbol llegó a pesar **~1,1 GB** solo en `guardian/` (707 MB de `debug/`, 298 MB de
`release/` con LTO, más `doc/`): espacio muerto en la carpeta del repo, que además es la que se
respalda. Todo lo que hay en `target/` se regenera, así que su sitio es la caché.

- **`<crate>/.cargo/config.toml`** fija `[build] target-dir = "../../.cache/gigishell/cargo/<crate>"`.
  Es relativo a la carpeta del crate (así lo resuelve cargo), no admite `~` ni variables, y da
  la ruta buena solo con el repo en `~/GiGiShell` — la misma suposición que el resto del sistema.
  Con él, un `cargo build`/`test`/`doc` lanzado a mano cae también en la caché.
- **`instalar.sh`** no se fía del config: exporta `CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/<crate>"`
  (la variable gana al config) y copia el binario desde `$CARGO_TARGET_DIR/release/`.
- **`guardian/pruebas/*.sh` corren con `sudo`**: ahí `$HOME` es el de root, así que el binario se
  busca en la caché del usuario que lanzó sudo (`getent passwd "$SUDO_USER"`).
- **`almacenamiento/`** (`gigishell-almacenamiento`, 2026-10-25) es el tercer crate: análisis y
  limpieza de Ajustes > Almacenamiento. Lo llaman directamente AGS y `limpieza-arranque.sh`. Es una
  excepción consciente a «los wrappers de CLIs no se migran»: análisis y limpieza salen del mismo
  planificador para que lo que promete la cifra sea lo que se libera. Motivo completo en la
  subsección «Un planificador» de `docs/hyprland-modulos.md`. Ruta de compilación en `.cargo/config.toml` e `instalar.sh`.
- **`brillo/`** (`gigishell-brillo`, 2026-11-03) es el respaldo de las teclas de brillo cuando AGS no
  atiende: mueve el tramo de hardware (backlight o DDC/CI) sin OSD ni gamma. Ver `brillo/CLAUDE.md`.
  Ruta de compilación en `.cargo/config.toml` e `instalar.sh`.
- **`notif-respaldo/`** (`gigishell-notif-respaldo`, 2026-11-03) guarda las notificaciones que llegan
  con AGS caído. Es el primer crate con D-Bus (`zbus` 5, API bloqueante) y el único que no lanza
  nadie: lo arranca el bus por activación. Ver `notif-respaldo/CLAUDE.md`. Ruta de compilación en
  `.cargo/config.toml` e `instalar.sh`.
- **`transicion-fondo/`** (`gigishell-transicion-fondo`, 2026-11-27) dibuja la transición «contagio»
  entre fondos con EGL/GLES 3 sobre `wayland-client`, encima de awww. Es un binario efímero (vive
  ~1,3 s por cambio) que lanza `hypr/scripts/wallpaper.sh`; si falla, awww cambia con un fundido. Tiene su
  propio `.cargo/config.toml` e `instalar.sh` (que pasa los tests antes de instalar) y `opt-level = 3`
  en release: el mapa de contagio (Dijkstra sobre ~150 000 celdas) y el redimensionado son su ruta
  caliente. Ver `transicion-fondo/CLAUDE.md`.
- **La misma ruta está escrita a mano en varios sitios**: en guardian, `.cargo/config.toml`,
  `instalar.sh` y las dos pruebas; en eventd, `.cargo/config.toml` e `instalar.sh`. Si cambia en uno, cambiarla en todos; buscar con
  `grep -rn 'gigishell/cargo' ~/GiGiShell`. Un crate nuevo necesita su propio `.cargo/config.toml`:
  si falta, `cargo` vuelve a crear `target/` dentro del repo sin ningún aviso (git no lo ve porque
  `.gitignore` sigue ignorando `*/target/`, justamente por eso no se nota).
- **`[profile.dev] debug = "line-tables-only"`** en los `Cargo.toml`: los backtraces conservan
  fichero y línea, pero sin la información de variables y tipos de cada dependencia, que era casi
  todo `target/debug`. Si alguna vez hace falta depurar con gdb/lldb viendo variables, quitarlo
  en local, no en el repo.
- Borrar la caché (`rm -rf ~/.cache/gigishell/cargo`) es seguro: los binarios instalados
  (`~/.local/bin/gigishell-eventd`, `/usr/local/bin/gigishell-guardian`) son copias. El precio es
  una compilación desde cero (~15 s guardian, menos eventd) en el siguiente `instalar.sh`.

### Binarios optimizados para la CPU del equipo

`install.sh` pregunta «¿Crear binarios optimizados para la CPU de este equipo?» (o lo toma de
`RUST_NATIVO=0|1`). Con «sí», todos los `instalar.sh` compilan con `-C target-cpu=native`: el
instalador compila en el equipo donde se usa, así que el binario no tiene que correr en otro.

- **La elección se guarda** en `~/.config/gigishell/compilacion-rust.conf` (`nativo=`, `cpu=`), con
  `install.sh` como único escritor. La lee `bin/rust-optimizacion.sh`, que cargan con `source` los
  siete `instalar.sh`. No pasa por una variable de `install.sh` porque los avisos de reintento y
  de preflight mandan recompilar con `bash <crate>/instalar.sh` a mano, y ese reintento volvería sin
  aviso a un binario genérico. `GIGISHELL_RUST_NATIVO=0|1` pisa el fichero para una compilación suelta.
- **`target-cpu=native` y no `x86-64-v3`/`v4`**: native activa todas las extensiones de la CPU
  (AVX2, AVX-512, BMI2, FMA…) y su modelo de planificación. Es un superconjunto de cualquier nivel;
  añadir un nivel solo podría quitar extensiones.
- **El `opt-level` no cambia**: cada `Cargo.toml` elige `3` donde hay ruta caliente
  (vista-escritorio, transicion-fondo) y `"s"` en los daemons que pasan el día dormidos, donde
  pesa más la RAM. LTO, `codegen-units = 1` y `panic = "abort"` ya estaban en todos.
- **Sin PGO ni BOLT**: piden una carga representativa y `llvm-profdata`/`llvm-bolt`, y ninguno de
  estos binarios tiene una ruta caliente que lo amortice. `-Z build-std` exige nightly.
- **El BPF de guardian no cambia**: lo compila clang para el target `bpf`; `RUSTFLAGS` no le llega.
- **Riesgo aceptado**: en otra CPU un binario nativo puede morir con SIGILL, y no necesariamente al
  arrancar. `bin/preflight.sh` compara `cpu=` con el modelo actual y pide volver a ejecutar
  `install.sh` si cambió. Cargo guarda las flags en su huella: cambiar de elección recompila solo.

## Qué se queda en shell

Aparte y **sin Rust**: `screencast-monitor.sh` y `updates-monitor.sh` pueden pasar a servicios
Astal dentro de AGS (ya corre, ya pinta esos datos en la barra). Es la forma más barata de quitar
procesos. `battery-monitor.sh` NO: un aviso de batería baja tiene que sobrevivir a AGS.

No se tocan: ClamAV (el coste son los ~200 MB de firmas que recarga libclamav, igual desde Rust),
`gestos.py` (MediaPipe no tiene ecosistema Rust razonable), y todos los scripts on-demand.

## Pendiente

- Los botones de los avisos («Lanzar aislado», «Escanear igualmente», «Actualizar firmas») no
  se han pulsado en vivo: en modo simulado solo se imprimen. El camino es `notify-send --wait -A`.
- Opcional, solo si el mantenimiento lo pide: `usb-monitor`, `camara-monitor`, `bt-monitor`, `wifi-monitor`.
- Las reglas de kernel se han probado con líneas sintéticas (`--stdin` y `cargo test`); las de
  sistema, además, en vivo con `logger -t sudo …`. Un evento real de kernel (OOM, E/S) solo se
  verá cuando ocurra.
