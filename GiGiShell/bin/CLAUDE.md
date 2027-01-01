# bin/

Scripts de instalación y mantenimiento. Qué hace cada uno está en su cabecera; aquí solo lo que no
sale de leerlos: el porqué y los fallos silenciosos.

## `link.sh`: symlinks

Una edición en el repo solo surte efecto cuando la ruta XDG canónica apunta de vuelta a él. Los
enlaces están en su array `LINKS` (no los copies aquí). Es idempotente y nunca pisa un fichero o
directorio real: avisa, y `--force` lo respalda en `~/.gigishell-backup-<fecha>` antes de enlazar.

- **Un destino que cae dentro del repo destruye el origen.** Pasa si algún ancestro del destino es
  un symlink hacia `GiGiShell` (típico al afinar una entrada de directorio a archivo suelto): `ln` y
  el respaldo de `--force` escriben sobre el origen. `link.sh` retira esos enlaces heredados, aborta
  si el destino sigue resolviendo dentro y restaura desde git un origen que quedó como symlink.
- **Las migraciones se hacen una sola vez y no pisan lo ya migrado:** `gigios` → `gigishell` (queda
  un symlink en la ruta vieja porque una sesión abierta sigue escribiendo allí),
  `~/.config/ags/config/` → `~/.config/gigishell/` y la foto de perfil desde `~/.cache/gigios/`.
  - `ags/config/` **no** se migra entero: `app_icons.json`, `tamanos_iconos.json`,
    `avisos-sistema.json` y `acento-parametros.json` son datos versionados del shell. Migrarlos deja AGS sin iconos ni avisos.
  - El `calendar-events.json` antiguo lo migra AGS al arrancar (`modulos/calendario/persistencia/
    repositorio.ts`), no `link.sh`: solo AGS sabe convertirlo al esquema nuevo.
  - `lib/migracion-xdg.sh` recupera ajustes del directorio predeterminado si el destino XDG
    todavía no los tiene. La ampliación de ajustes tiene una marca propia para completar una
    migración anterior sin volver a importar credenciales.
- **Foto de perfil:** una sola copia en `~/.local/share/gigishell/face.png`, nunca versionada (es
  personal). Va en `XDG_DATA_HOME` y no en la caché porque nada la regenera: un limpiador de caché la
  borraría para siempre. Ajustes la endereza por EXIF, la recorta cuadrada y la guarda a 1024 px
  (`ags/modulos/ajustes/cuenta/avatar.ts`).
- **`power-save` y `orion`** viven directamente en su ruta XDG (`~/.config/power-save/`,
  `~/.local/share/orion/`), sin symlink: dentro del árbol, un `git clean` o un reset los borraría.
  `link.sh` solo migra los restos del esquema viejo.
- **`kdeglobals` y `mimeapps.list` no son symlinks:** son bases que se copian a `/etc/xdg/` (si
  fueran symlinks, las apps que guardan ajustes escribirían dentro del repo). `link.sh` avisa si no
  están o difieren (`cmp`), y solo retira los symlinks viejos de `~/.config` cuando la base ya
  existe; antes dejaría las apps KDE en tema claro. Editarlas en el repo no surte efecto hasta
  reinstalar: `sudo install -Dm644 ~/GiGiShell/<f> /etc/xdg/<f>` (o volver a pasar `install.sh`).
- **Ficheros de las shells:** los crea `shell-local.sh` (lo invoca `link.sh` con el mismo modo). La
  config de bash, zsh y fish va partida en un compartido versionado y un local sin versionar, que es
  el que lee la shell y el que tocan los instaladores; el porqué y qué va en cada uno, en la cabecera
  del script. Zsh usa `ZDOTDIR` o `$XDG_CONFIG_HOME/zsh`, y Fish usa `$XDG_CONFIG_HOME/fish`.
  Si el checkout y la ruta activa difieren, se enlazan los compartidos que faltan desde `~/.config`.
  Lo propio de una máquina (`PATH`, `source` de herramientas) va en el local.
- **`core.hooksPath`** se re-aplica hacia `GiGiShell/.githooks/` y **`core.excludesFile`** hacia `GiGiShell/gitignore-home`: son configuración local y no viajan en el repo. Esas reglas (credenciales, binarios, ficheros locales de las shells) eran un `~/.gitignore`; en la raíz de `$HOME` el repo ya solo rastrea `.github/`, que GitHub exige ahí. `~/.gitconfig` y `~/.zshenv` no se versionan: el primero lleva datos personales y el segundo lo crea `shell-local.sh`.

### Con `install.sh`

El paso 3 ejecuta `link.sh --force` con `LINK_BASES_DIFERIDAS=1`: las bases de `/etc/xdg` las instala
el paso 4 (hace falta `sudo`), y sin la variable una base ausente haría fallar el paso 3 sin salida
posible reejecutando. Tras instalarlas, el paso 4 vuelve a pasar `link.sh` para retirar los
symlinks viejos.

**Todas las preguntas van al principio**, antes de cambiar nada, y también la contraseña de sudo
(`sudo_prime`, que la mantiene viva): el usuario contesta y se va. Un paso que pregunte a mitad deja la
instalación parada sin que nadie lo vea. Ojo con las órdenes que piden contraseña por su cuenta: `chsh`
va con `sudo` por eso.

**Los temporales se borran al final si no se desarrolla** (`limpiar_temporales`). Las cachés de yay, paru y
Go son del usuario: solo se quita lo que no estaba antes de instalar paquetes. Por eso, tras una
instalación interrumpida, lo que dejó cuenta como previo y se conserva.

**Actualizar** (`--actualizar`, o la opción 1 del menú que sale si ya está instalado) recorre los mismos
pasos que la instalación, no es un script aparte:

- Las preguntas de configuración pasan por `preguntar_eleccion`, que al actualizar devuelve el valor
  predeterminado. **Una pregunta nueva debe usarla y proponer lo elegido antes**: con `preguntar_si_no`
  volvería a preguntar en cada actualización, y con un valor fijo desharía la elección sin avisar.
- **No se guarda qué versión se instaló.** `rust-al-dia.sh` compara la fecha del binario con la de su
  código; un fallo de compilación se reintenta solo. Comparar commits olvidaría lo que falló. Si un crate
  pasa a depender de algo fuera de su carpeta, añádelo a `fuentes`, o no se recompilará al cambiar.
- `compilacion-rust.conf` cuenta como fuente, así que solo se reescribe si cambia.
- Ejecutado desde el disco, el script es el de la versión vieja: descarga y se relanza con el de origin,
  salvo que la copia local tenga cambios sin subir (`relanzar_instalador_nuevo`).
- El `-Syu` y la copia a `/etc` se hacen siempre, salvo las bases de `/etc/xdg`: solo se actualizan si
  coinciden con alguna versión del historial del repo (`base_xdg_es_nuestra`). Una ajena o editada se conserva.
- **Las rutas de servicio elegidas viven en `gigishell/rutas-servicios.json`** (`rutas-guardadas.sh`), que también
  escribe Ajustes. Una ruta guardada manda aunque el servicio no la lea, y si no sirve no se instala nada: detectar
  otra dejaría una segunda copia sin decirlo. sudo es la excepción: sin la confirmación de `visudo` se restaura lo anterior.

## `dolphinrc`: `skip-worktree`

`.config/dolphinrc` está en la raíz del repo (fuera de `GiGiShell/`), así que `status -- GiGiShell`
nunca lo muestra. Existe en el repo, pero **no se rastrea de forma automática**: está marcado
`skip-worktree` a propósito. Dolphin lo reescribe en cada uso (p. ej. reordena
`[PreviewSettings] Plugins`) y además guarda estado del usuario (pestañas, vista…), así que
aparecería siempre en `git status`. Mientras esté marcado, git ignora sus cambios locales (no sale en
`status`, `diff` ni `add -A`) y solo se sube cuando lo añades a mano. Las rutas son relativas a
`$HOME`: ejecuta los comandos desde ahí. `g` es la función del `CLAUDE.md` raíz § «Git».

```sh
cd ~
g update-index --no-skip-worktree .config/dolphinrc   # volver a verlo
g add .config/dolphinrc                               # (y commit)
g update-index --skip-worktree .config/dolphinrc      # volver a ocultarlo
```

La marca vive en el índice local del bare repo, no en el repo, así que hay que repetirla en cada
máquina (también si `git status` deja de ocultarlo tras un `checkout`/`reset`).

**Lo que de verdad garantiza el perfil de Dolphin es `configurar-dolphin.sh`, no el archivo
versionado.** Fija con `kwriteconfig6` solo las claves que importan (miniaturizadores,
`RememberOpenedTabs`, `ShowToolTips`, `BrowseThroughArchives`, `DynamicView`) y deja el resto como
esté. `aplicar` es idempotente y lo ejecuta `install.sh` (paso 4); `--check` lo usa `preflight.sh`.
Para cambiar el perfil, edita el script (la lista de claves y su `--check`); la copia versionada de
`dolphinrc` es solo una instantánea que subes cuando quieras.

## `Wallpapers/` e imágenes de fastfetch: también `skip-worktree`

Las dos carpetas (`GiGiShell/Wallpapers/` y `~/.config/fastfetch/images/`) funcionan igual: lo del repo
va en `!PROPIOS-SHELL/` y el resto es del usuario. `install.sh` las trata juntas (`CARPETAS_IMAGENES`):
pregunta por cada una, guarda lo que haya antes del checkout y lo devuelve después.

Se versionan, pero `install.sh` las marca tras cada checkout para que cambiarlas o
borrarlas no salga en `status`, `diff` ni `add -A`. Una imagen **nueva** se sube con `gigishell add`, como
siempre. Para subir un cambio o un borrado de una ya versionada hay que quitarle antes la marca:

```sh
cd ~
g update-index --no-skip-worktree "GiGiShell/Wallpapers/<fondo>"  # o ".config/fastfetch/images/…"
g add "GiGiShell/Wallpapers/<fondo>"                             # (y commit)
g update-index --skip-worktree "GiGiShell/Wallpapers/<fondo>"    # si no lo has borrado
```

## Binarios Rust

Los siete (`eventd`, `guardian`, `almacenamiento`, `brillo`, `notif-respaldo`, `vista-escritorio` y
`transicion-fondo`) **son obligatorios**: no hay respaldo en shell ni en TypeScript. Los compila
`<crate>/instalar.sh`, que también llama `install.sh`, y van a `~/.local/bin` salvo `guardian`
(`/usr/local/bin`). Qué hace cada uno, en el `CLAUDE.md` de su carpeta.

### Qué va en Rust y qué en shell

- **Rust:** lo que debe sobrevivir a un fallo de AGS (seguridad, brillo, notificaciones), lo que
  reduce procesos o concurre (eventd), y las rutas calientes (miniaturas, transiciones).
- **Shell:** los one-shot, los botones y los wrappers de CLIs (`udisksctl`, `pacman`, `clamscan`,
  `rofi`). Un `.sh` que cuesta ~0 y funciona se queda. Migrar no baja la CPU en reposo (los monitores
  ya cuestan ~0 %): lo que mejora es el número de procesos y el mantenimiento.
- **Excepción deliberada:** `almacenamiento` envuelve CLIs, pero análisis y limpieza salen del mismo
  planificador para que lo que promete la cifra sea lo que se libera. Motivo en
  «Un planificador, no dos programas», de `docs/hyprland-modulos/almacenamiento/README.md`.
- **Se quedan en shell sin Rust:** `usb-monitor`, `camara-monitor`, `bt-monitor`, `wifi-monitor`,
  `screencast-monitor.sh` y `updates-monitor.sh`. Los dos últimos podrían pasar a servicios Astal
  dentro de AGS, que ya corre y pinta esos datos. `battery-monitor.sh` no: un aviso de batería baja
  tiene que sobrevivir a AGS. ClamAV no se toca (el coste son los ~200 MB de firmas que carga
  libclamav, igual desde Rust) ni `gestos` (MediaPipe no tiene ecosistema Rust razonable).

### Instalación y comprobación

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

### Dónde se compila: `~/.cache/gigishell/cargo/<crate>`, nunca dentro del repo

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
  desarrolla (`limpiar_temporales`), aunque se conserve Rust, salvo que algún binario
  no se haya compilado (el reintento la aprovecha).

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

## Otros scripts

| Script | Para qué |
|---|---|
| `preflight.sh` | comprueba que el checkout está completo (`--installed`: también las herramientas). No puede exigir un test en su lista `required`: son opcionales |
| `verify-files.sh` | hook de pre-push: rechaza tests fuera de `tests/` y ejecutables disfrazados y optimiza sin pérdida los PNG de `Wallpapers/` y de `~/.config/fastfetch/images/`, con todas sus subcarpetas (`oxipng`; busca por extensión: un PNG llamado `.icon` se lo salta) y los `.oga` de `audio/` (`flac --ogg --best`, con `--serial-number=1`: sin él el número de serie Ogg es aleatorio y cada pasada cambiaría los bytes, deteniendo el push en bucle) |
| `kitty-profile.sh`, `firefox-profile.sh` | selector de perfil por equipo; ver `docs/anadir-perfiles-por-equipo.md` |
| `configurar-dolphin.sh` | fija con `kwriteconfig6` las claves del perfil de Dolphin; sustituye a versionar `dolphinrc` |
| `configurar-vscode.sh` | fija el almacén de secretos de VS Code fuera del repo |
| `generar-hyprcursor.sh` | genera la mitad hyprcursor de un tema de puntero XCursor |
| `rust-al-dia.sh` | dice si el binario de un crate es posterior a su código; `install.sh` lo usa al actualizar |
| `rust-optimizacion.sh` | se carga con `source` desde los `instalar.sh` de los crates Rust; no es ejecutable |

Firefox: el `Default=1` de `[ProfileN]` no es el perfil que usa; manda la sección de la instalación (`installs.ini`,
con nombre `[<hash>]`, o `[Install<hash>]` en `profiles.ini`). Equivocarse deja `status` en OK sobre un perfil muerto.
