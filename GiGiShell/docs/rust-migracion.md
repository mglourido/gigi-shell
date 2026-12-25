# Binarios Rust del shell

Siete binarios Rust hacen lo que tiene que sobrevivir a AGS, lo concurrente y lo que tiene una ruta
caliente. **Son obligatorios**: no hay respaldo en shell ni en TypeScript. Solo hay respaldos que
actúan durante la sesión ante un fallo real: `notif-respaldo` y `brillo` cuando AGS está caído, y el
fundido de awww si `gigishell-transicion-fondo` falla.

| Binario | Qué hace | Cómo vive | Detalle |
|---|---|---|---|
| `gigishell-eventd` | Monitor de seguridad: journal, archivos críticos, unidades, SMART y Descargas | Daemon de sesión, lo lanza `hypr/gigishell/autostart.lua` | `eventd/CLAUDE.md` |
| `gigishell-guardian` | Protección de archivos (BPF LSM + fanotify), apagada de fábrica | Daemon root en `/usr/local/bin` | `guardian/CLAUDE.md` |
| `gigishell-almacenamiento` | Análisis y limpieza de Ajustes > Almacenamiento | Bajo demanda: lo llaman AGS y `limpieza-arranque.sh` | `almacenamiento/CLAUDE.md` |
| `gigishell-brillo` | Teclas de brillo cuando AGS no responde | Bajo demanda, desde el bind de `keybinds.lua` | `brillo/CLAUDE.md` |
| `gigishell-notif-respaldo` | Guarda las notificaciones que llegan con AGS caído | Lo arranca el bus por activación D-Bus; se va cuando vuelve AGS | `notif-respaldo/CLAUDE.md` |
| `gigishell-vista-escritorio` | Miniatura en vivo de un escritorio | Vive mientras la miniatura está abierta | `vista-escritorio/CLAUDE.md` |
| `gigishell-transicion-fondo` | Transiciones «contagio» y «perfil» entre fondos, sobre awww | Efímero (~1,3 s por cambio), lo lanza `wallpaper.sh` | `transicion-fondo/CLAUDE.md` |

Todos se instalan en `~/.local/bin` salvo `guardian`. Los compila `<crate>/instalar.sh`, que también
llama `install.sh`.

## Qué va en Rust y qué en shell

- **Rust:** lo que debe sobrevivir a un fallo de AGS (seguridad, brillo, notificaciones), lo que
  reduce procesos o concurre (eventd), y las rutas calientes (miniaturas, transiciones).
- **Shell:** los one-shot, los botones y los wrappers de CLIs (`udisksctl`, `pacman`, `clamscan`,
  `rofi`). Un `.sh` que cuesta ~0 y funciona se queda. Migrar no baja la CPU en reposo (los monitores
  ya cuestan ~0 %): lo que mejora es el número de procesos y el mantenimiento.
- **Excepción deliberada:** `almacenamiento` envuelve CLIs, pero análisis y limpieza salen del mismo
  planificador para que lo que promete la cifra sea lo que se libera. Motivo en
  «Un planificador, no dos programas», de `hyprland-modulos/almacenamiento/README.md`.
- **Se quedan en shell sin Rust:** `usb-monitor`, `camara-monitor`, `bt-monitor`, `wifi-monitor`,
  `screencast-monitor.sh` y `updates-monitor.sh`. Los dos últimos podrían pasar a servicios Astal
  dentro de AGS, que ya corre y pinta esos datos. `battery-monitor.sh` no: un aviso de batería baja
  tiene que sobrevivir a AGS. ClamAV no se toca (el coste son los ~200 MB de firmas que carga
  libclamav, igual desde Rust) ni `gestos` (MediaPipe no tiene ecosistema Rust razonable).

## Instalación y comprobación

**Rust es obligatorio** para instalar el shell: sin `cargo`, `asegurar_rust` (en `install.sh`) lanza
el instalador oficial de `rustup` y, si sigue sin haberlo, cancela. Un binario que no compile no
detiene el instalador: lo anota en el resumen final diciendo qué deja de funcionar. Al actualizar solo se
compilan los pendientes (`bin/rust-al-dia.sh`).

**Los tests se pueden saltar** (lo pregunta `install.sh`; de fábrica, se pasan): `tests=0` en
`compilacion-rust.conf`, que lee `probar_crate` (`bin/rust-optimizacion.sh`). Solo se escribe el «no»:
añadir una línea en todos los equipos cambiaría la fecha del fichero y recompilaría los siete binarios.

**Se puede borrar tras compilar** (lo pregunta `install.sh` a quien no desarrolla). No se guarda la
elección: si no hay Rust, se propone borrarlo; si ya estaba, conservarlo. Así una actualización
nunca borra un Rust que el usuario instaló después por su cuenta. En un equipo que lo borró, al
actualizar `asegurar_rust` se retrasa hasta el primer binario pendiente (`compilar_rust`): llamarlo al
principio, como en la instalación, descargaría Rust en cada actualización aunque no hubiera nada que
compilar.

`bin/preflight.sh --installed` falla si un binario falta y avisa si es **más viejo que su código**:
uno sin recompilar tras cambiar una regla seguiría aplicando la vieja sin ningún síntoma.

## `gigishell-eventd`

- **Sin tokio: un hilo por fuente.** Journal en el principal (`sd_journal_wait`), inotify en otro
  (`poll(2)` con el plazo de su ventana de agrupación), unidades y SMART en otros dos (`sleep` entre
  pasadas). Los sondeos llaman a programas que pueden tardar segundos (`smartctl` despierta discos) y
  en un solo bucle retrasarían los avisos del journal.
- **Dependencias mínimas:** `libc` y `serde_json` (y `zip` en eventd, para analizar los ZIP grandes por partes). sd-journal va por FFI directa y `build.rs` enlaza
  `libsystemd`.
- **Contrato:** avisos con id `x-gigishell-event` por `notify-send`, y las claves de `security.json`
  (releídas en caliente). **No depende de AGS**: la vigilancia tiene que sobrevivir a su caída.
- **Supervisor y trabajador:** son dos procesos. El supervisor relanza al trabajador si se cae (y
  avisa); tras 5 caídas en 10 min avisa en crítico y se detiene.
- **Una sola instancia, y la nueva gana** (`flock` en `$XDG_RUNTIME_DIR/gigishell-eventd.pid`):
  relanzar es volver a ejecutarlo, así que `hyprctl reload full-reset` no lo duplica.

## Dónde se compila: `~/.cache/gigishell/cargo/<crate>`, nunca dentro del repo

`target/` puede pasar de 1 GB por crate (debug, release con LTO, doc) y es espacio muerto en la
carpeta que se respalda. Todo lo que contiene se regenera, así que su sitio es la caché.

- **`<crate>/.cargo/config.toml`** fija `[build] target-dir = "../../.cache/gigishell/cargo/<crate>"`.
  Es relativo a la carpeta del crate, no admite `~` ni variables, y da la ruta buena solo con el repo
  en `~/GiGiShell`, la misma suposición que el resto del sistema. Con él, un `cargo build`, `test` o
  `doc` a mano cae también en la caché.
- **`instalar.sh`** no se fía del config: exporta `CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/<crate>"`
  (la variable gana al config) y copia el binario desde `$CARGO_TARGET_DIR/release/`.
- **`guardian/pruebas/*.sh` corren con `sudo`**: ahí `$HOME` es el de root, así que buscan el binario
  en la caché del usuario que lanzó sudo (`getent passwd "$SUDO_USER"`).
- **Un crate nuevo necesita su propio `.cargo/config.toml`.** Si falta, `cargo` vuelve a crear
  `target/` dentro del repo sin avisar (git no lo ve porque `.gitignore` ignora `*/target/`, y por eso
  no se nota). La ruta está escrita a mano en el config y en el `instalar.sh` de cada crate, y también
  en las pruebas de guardian: si cambia, hay que cambiarla en todos
  (`grep -rn 'gigishell/cargo' ~/GiGiShell`).
- **Perfil `release`** común: `lto`, `codegen-units = 1` y `panic = "abort"`. El `opt-level` es `3`
  donde hay ruta caliente (`vista-escritorio`, `transicion-fondo`: el mapa de contagio es un Dijkstra
  sobre ~150 000 celdas) y `"s"` en los daemons que pasan el día dormidos, donde pesa más la RAM.
- **`[profile.dev] debug = "line-tables-only"`**: los backtraces conservan fichero y línea, pero sin
  la información de variables y tipos de cada dependencia, que era casi todo `target/debug`. Para
  depurar con gdb o lldb viendo variables, quítalo en local, no en el repo.
- Borrar `~/.cache/gigishell/cargo` es seguro: los binarios instalados son copias. El precio es
  compilar desde cero en el siguiente `instalar.sh`. `install.sh` lo borra al terminar si no se
  desarrolla (`limpiar_temporales`), salvo que algún binario no se haya compilado.

### Binarios optimizados para la CPU del equipo

`install.sh` pregunta «¿Crear binarios optimizados para la CPU de este equipo?» (o lo toma de
`RUST_NATIVO=0|1`). Con «sí», todos los `instalar.sh` compilan con `-C target-cpu=native`: se compila
en el equipo donde se usa, así que el binario no tiene que correr en otro.

- **La elección se guarda** en `~/.config/gigishell/compilacion-rust.conf` (`nativo=`, `cpu=`), con
  `install.sh` como único escritor. La lee `bin/rust-optimizacion.sh`, que cargan con `source` los
  siete `instalar.sh`. No pasa por una variable de `install.sh` porque los avisos de reintento y de
  preflight mandan recompilar con `bash <crate>/instalar.sh` a mano, y ese reintento volvería sin
  aviso a un binario genérico. `GIGISHELL_RUST_NATIVO=0|1` pisa el fichero en una compilación suelta.
- **`native` y no `x86-64-v3`/`v4`:** activa todas las extensiones de la CPU (AVX2, AVX-512, BMI2,
  FMA…) y su modelo de planificación. Es un superconjunto de cualquier nivel.
- **Sin PGO ni BOLT:** piden una carga representativa y `llvm-profdata`/`llvm-bolt`, y ninguno de
  estos binarios tiene una ruta caliente que lo amortice. `-Z build-std` exige nightly.
- **El BPF de guardian no cambia:** lo compila clang para el target `bpf`; `RUSTFLAGS` no le llega.
- **Riesgo aceptado:** en otra CPU un binario nativo puede morir con SIGILL, y no necesariamente al
  arrancar. `bin/preflight.sh` compara `cpu=` con el modelo actual y pide volver a ejecutar
  `install.sh` si cambió. Cargo guarda las flags en su huella: cambiar de elección recompila solo.

## Sin probar en vivo

- Los botones de los avisos («Lanzar aislado», «Escanear igualmente», «Actualizar firmas»): en modo
  simulado solo se imprimen. El camino es `notify-send --wait -A`.
- Las reglas de kernel de eventd se probaron con líneas sintéticas (`--stdin` y `cargo test`) y las de
  sistema, además, en vivo con `logger -t sudo …`. Un evento real de kernel (OOM, E/S) solo se verá
  cuando ocurra.
