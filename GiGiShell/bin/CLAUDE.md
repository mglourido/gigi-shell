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
  reinstalar: `sudo install -Dm644 ~/GiGiShell/<f> /etc/xdg/<f>`.
- **Ficheros de las shells:** los crea `shell-local.sh` (lo invoca `link.sh` con el mismo modo). La
  config de bash, zsh y fish va partida en un compartido versionado y un local sin versionar, que es
  el que lee la shell y el que tocan los instaladores; el porqué y qué va en cada uno, en la cabecera
  del script. Lo propio de una máquina (`PATH`, `source` de herramientas) no puede ir en el compartido:
  `preflight --installed` falla si lo ve.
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
- El `-Syu` y la copia a `/etc` se hacen siempre.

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
