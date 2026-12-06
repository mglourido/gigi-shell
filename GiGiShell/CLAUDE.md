# CLAUDE.md

## Mapa: dónde está cada cosa

Los `CLAUDE.md` de subcarpetas solo se cargan al leer un archivo de esa carpeta, no antes. **Antes de editar en una zona, lee su `CLAUDE.md`** (columna «Leer»): casi todos documentan fallos silenciosos (efecto sin error visible) que se repiten si no se conocen.

| Zona | Qué hay | Leer |
|---|---|---|
| `ags/` | el shell: arquitectura, estado global, estilos y el índice de sus áreas (`modulos/` para la interfaz, `servicios/` para la lógica) | `ags/CLAUDE.md`, y de ahí el de cada área (abajo) |
| `hypr/` | config de Hyprland en **Lua** (`hyprland.lua` + `gigishell/*.lua`; un `hyprland.conf` se ignora), hypridle/hyprlock, scripts, perfiles de GPU y sus trampas | `hypr/CLAUDE.md` (obligatorio antes de tocar un `.lua`: reglas que no te puedes saltar), `docs/hypr-estructura.md` (orden de carga, qué script se dispara desde dónde), `docs/hyprland-modulos.md` (el porqué de cada módulo; una sección por script), `docs/hyprland-lua-migracion.md` |
| `inicializador/` | Arranque de la sesión: repone el estado del hardware y lanza las apps de inicio, repartido en varios scripts | `inicializador/CLAUDE.md` (lista qué hace cada script) |
| `system/` | ficheros de `/etc` y `/usr/local/bin` (udev, TLP, ClamAV, cámara, sudoers, polkit…) | `system/CLAUDE.md` |
| `system/sddm/` | pantalla de login (greeter de SDDM): plantilla y tema | `system/sddm/CLAUDE.md`, `system/sddm/tema/README.md` |
| `system/hibernacion/` | hibernación (suspend-to-disk): helper que la lanza y preparación de lo que necesita (swap, `resume=` en el kernel, initramfs…). Un solo tiempo en la UI pero dos mecanismos debajo: léelo también antes de tocar `ags/servicios/energia/hibernacion.ts` o el listener `hibernate` de `hypridle.conf` | `system/hibernacion/CLAUDE.md`, sección de hibernación de `docs/hyprland-modulos.md` |
| `eventd/` | daemon Rust del monitor de eventos de seguridad (journal, archivos críticos, unidades, SMART, Descargas) | `eventd/CLAUDE.md`, `docs/rust-migracion.md` |
| `almacenamiento/` | binario Rust de análisis y limpieza de disco | `almacenamiento/CLAUDE.md` |
| `guardian/` | daemon Rust root de protección de archivos | `guardian/CLAUDE.md` |
| `brillo/` | binario Rust de respaldo de las teclas de brillo cuando AGS no corre | `brillo/CLAUDE.md` |
| `notif-respaldo/` | binario Rust que guarda las notificaciones que llegan con AGS caído (activación D-Bus) | `notif-respaldo/CLAUDE.md` |
| `vista-escritorio/` | binario Rust de la miniatura en vivo de los escritorios | `vista-escritorio/CLAUDE.md` |
| `transicion-fondo/` | binario Rust de las transiciones «contagio» y «perfil» entre fondos, encima de awww | `transicion-fondo/CLAUDE.md` |
| `audio/` | sonidos de alarmas y notificaciones | `audio/README.md` |
| `bin/`, `install.sh` | symlinks, preflight, verificación pre-push, bootstrap | `bin/CLAUDE.md` (symlinks y el resto de scripts), «Perfiles de aplicación por equipo» de este archivo, `docs/SETUP.md` |

**Documentos de `docs/`:** antes de leer uno, lista sus encabezados con `grep -n '^#' docs/<archivo>.md` y busca también la palabra clave (`grep -n -i '<término>' docs/*.md`). Lee solo las secciones que toques. Si no aparece, prueba variantes (sinónimos, español/inglés, con y sin tilde) y, si sigue sin salir, lee la sección más cercana por tema; el archivo entero solo si es corto, o como último recurso si es muy largo. No asumas que algo no está documentado solo porque una búsqueda no lo encontró.
- Hyprland: `hyprland-modulos.md` (muy largo), `hypr-estructura.md` (directorio de `hypr/`, orden de carga, qué script se dispara desde dónde), `hyprland-lua-migracion.md`, `suspension-falsa.md` (el porqué de la suspensión falsa, que evita los fallos de la S3 real)
- Rust: `rust-migracion.md` (auditoría de qué scripts pasaron a binarios Rust y por qué)
- AGS: `deteccion-juegos.md` (detector de juegos en `ags/servicios/juegos/` y consultas del estado)
- Shells: `shell-local.md` (config de bash/zsh/fish, compartida y local)
- Perfiles por equipo: `anadir-perfiles-por-equipo.md`, `kitty-profiles.md`, `firefox-profiles.md`
- Instalación y características: `caracteristicas.md` (enlazado desde el `README.md`; actualízalo al añadir o quitar una función) · `SETUP.md` · `revision-paquetes-install.md` (revisión de los paquetes de `install.sh`, con lo recortado y por qué)

**Datos de usuario y secretos:** viven en `~/.config/gigishell/` y otras rutas de `$HOME`, fuera del repo. Ver «Configuración de runtime y secretos» más abajo; los JSON que escribe el shell, en `ags/CLAUDE.md` § «User-editable config».


## Qué es esto

`~/GiGiShell` es un escritorio personal Hyprland/Wayland organizado como dotfiles: los archivos reales viven aquí y se "instalan" en sus rutas XDG con **symlinks**, no copias. Los tres componentes que se enlazan a `~/.config` son:

- `ags/`: el shell del escritorio (AGS v2 / Astal, TypeScript + JSX para GTK4). Enlazado a `~/.config/ags`. **Tiene su propio `ags/CLAUDE.md`: léelo antes de tocar código del shell.**
- `hypr/`: config de Hyprland, hyprlock/hypridle, perfiles de GPU y scripts de monitorización en segundo plano. Enlazado a `~/.config/hypr`.
- `inicializador/`: lo que se restaura o abre al empezar la sesión (estado del hardware, apps de inicio), lanzado desde un `exec-once` de Hyprland, no antes de él. Enlazado a `~/.config/inicializador`. Detalle en `inicializador/CLAUDE.md`.

Directorios de apoyo (el resto, en el mapa de arriba):

- `Wallpapers/`: lo usa directamente `wallpaper.sh`, sin symlink.
- `system/`: ficheros para `/etc` y `/usr/local/bin` que **no** se enlazan; se instalan con `sudo`.

`qt6ct/`, `menus/`, `rofi/`, `hyprpolkitagent/`, `kdeglobals` y `mimeapps.list` están en la raíz porque espejan la ruta relativa a `~/.config` de su destino; `mime/` espeja `~/.local/share/mime`. No los agrupes en una carpeta. Los enlaces de `bin/link.sh` salen de ese espejo, salvo `kdeglobals` y `mimeapps.list` (siguiente párrafo).

**`kdeglobals` y `mimeapps.list` no se enlazan a `~/.config`**: son bases que se copian a `/etc/xdg/` (paso de sistema de `install.sh`); los de `~/.config` son locales del usuario, fuera de git. Así, las apps que guardan ajustes (Dolphin, «Abrir con», `xdg-mime default`) no escriben dentro del repo. **Editarlos en el repo no surte efecto hasta reinstalarlos**: `sudo install -Dm644 ~/GiGiShell/<f> /etc/xdg/<f>`. `link.sh` y `preflight.sh` avisan cuando difieren; el motivo de `/etc/xdg`, en la sección «Bases de escritorio» de `bin/link.sh`.

`power-save/config.json` y `orion/favorites.json` viven en `~/.config/power-save/` y `~/.local/share/orion/`, sin symlink: dentro del árbol de git, un `git clean` o un reset los borraría.

## Git

`~/GiGiShell` **no tiene `.git`**: los comandos git fallan desde ahí. Es una subcarpeta de `$HOME` rastreada por un *bare repo* en **`~/.gigishell`**, cuyo work-tree es `$HOME` (el mismo repo rastrea también `.config/`, `.github/`, etc.). Se opera con el alias `gigishell`, es decir `git --git-dir=$HOME/.gigishell --work-tree=$HOME`. Está definido en la config compartida de bash/zsh/fish (ver `install.sh`).

En shells no interactivos el alias puede no existir. Para `status`/`log`/`blame` usa la forma explícita:

```sh
git --git-dir=$HOME/.gigishell --work-tree=$HOME … -- GiGiShell
```

### `~/.config/dolphinrc` (`skip-worktree`)

Este archivo está en la raíz del repo (`.config/dolphinrc`, fuera de `GiGiShell/`), así que `status -- GiGiShell` nunca lo muestra. Existe en el repo, pero **no se rastrea de forma automática**: está marcado `skip-worktree` a propósito. Dolphin lo reescribe en cada uso (p. ej. reordena `[PreviewSettings] Plugins`) y además guarda estado del usuario (pestañas, vista…), así que aparecería siempre en `git status`. Mientras esté marcado, git ignora sus cambios locales (no sale en `status`, `diff` ni `add -A`), y solo se sube cuando tú lo añades a mano. Las rutas son relativas a `$HOME`: ejecuta los comandos desde ahí (`ls-files` y `status` son relativos al directorio actual).

```sh
cd ~
g() { git --git-dir=$HOME/.gigishell --work-tree=$HOME "$@"; }
g update-index --no-skip-worktree .config/dolphinrc   # volver a verlo
g add .config/dolphinrc                               # (y commit)
g update-index --skip-worktree .config/dolphinrc      # volver a ocultarlo
```

Usa una función y no una variable (`G="git …"; $G …`): zsh no separa la variable en palabras y el
comando falla. En shells no interactivos define esa función en la misma llamada.

La marca vive en el índice local del bare repo, no en el repo, así que hay que repetirla en cada máquina (también si `git status` deja de ocultarlo tras un `checkout`/`reset`).

**Lo que de verdad garantiza el perfil de Dolphin es `bin/configurar-dolphin.sh`, no el archivo versionado.** Fija con `kwriteconfig6` solo las claves que importan (miniaturizadores, `RememberOpenedTabs`, `ShowToolTips`, `BrowseThroughArchives`, `DynamicView`) y deja el resto como esté. `aplicar` es idempotente y lo ejecuta `install.sh` (paso 4); `--check` lo usa `bin/preflight.sh`. Para cambiar el perfil, edita el script (la lista de claves y su `--check`); la copia versionada de `dolphinrc` es solo una instantánea que subes cuando quieras.

## Symlinks: instalar, reparar y verificar

Los archivos reales viven aquí y las rutas XDG apuntan a ellos: una edición solo surte efecto
cuando el enlace existe. Detalle, migraciones y fallos silenciosos en **`bin/CLAUDE.md`** (léelo
antes de tocar `bin/link.sh` o `install.sh`).

```sh
bin/link.sh          # crea o repara los symlinks; nunca pisa un directorio o archivo real (avisa)
bin/link.sh --check  # solo informa del estado (sale con 0 si todo está bien)
bin/link.sh --force  # respalda lo que estorbe (en ~/.gigishell-backup-<fecha>) y enlaza
```

`install.sh` es el camino de una máquina nueva: clona el repo bare en `~/.gigishell`, hace checkout
en `$HOME` y ejecuta `link.sh --force`.

## Perfiles de aplicación por equipo

Antes de añadir o modificar la configuración `laptop`/`desktop` de una aplicación, lee
**`docs/anadir-perfiles-por-equipo.md`**: define la estructura común, el contrato del selector
(`auto|laptop|desktop|status`), qué se versiona y qué se genera en local, la integración con
`install.sh` y `preflight`, y las pruebas de instalación limpia.

Las referencias son Kitty (`docs/kitty-profiles.md`, `bin/kitty-profile.sh`) y Firefox
(`docs/firefox-profiles.md`, `bin/firefox-profile.sh`). El perfil activo es siempre local e ignorado
por Git, y `bin/link.sh` no gestiona estas apps: lo hace su selector. La regla aplica también si solo
tocas `install.sh`, `bin/preflight.sh`, reglas de ignore o la documentación de perfiles. No crees un
mecanismo de perfiles independiente salvo que las limitaciones de la aplicación estén documentadas
en ese fichero.

## Cómo trabajar aquí

**Confirma antes de decidir la experiencia de usuario.** Asegúrate de tener claro qué pide el
usuario antes de cambiar nada. Si una elección cambia el comportamiento visible, la disposición, el
flujo o la interacción, pregúntalo en vez de inferir la intención.

**Piensa el cambio entero antes de editar.** Revisa el flujo de datos, los puntos de integración y
los casos límite que toca, y anticipa incompatibilidades, regresiones y mantenimiento futuro. Como
norma, cada componente va en su propio archivo: se lee menos y varios componentes pueden tocarse a
la vez sin colisionar. Mantenlos juntos solo si de verdad mejora la cohesión.

**Recursos y fiabilidad.** AGS es parte del escritorio: un fallo te deja sin interfaz.
- La RAM, el disco y la CPU son restricciones de primera clase. Evita fugas, cachés o escrituras
  persistentes sin un beneficio claro y el trabajo pesado en rutas calientes. Se prioriza el bajo
  consumo sobre el «código bonito»: un poco de código extra está bien si no cambia el coste en
  ejecución; las asignaciones extra, los objetos retenidos o decenas de MB de RAM desperdiciados, no.
- Prefiere actualizaciones por eventos (estado, suscripciones, señales existentes) a sondeos o
  temporizadores.
- **Todo lo que se actualice de forma continua lleva un límite de frecuencia; lo que el usuario
  provoca y sigue con la vista (entrada y salida de paneles, hover, arrastres), no:** eso va a los
  Hz de la pantalla a propósito. Lo de fondo declara el tope que tiene sentido para él y lo pasa por
  `topeFps()` (`ags/servicios/pantalla/fps.ts`). **Nunca una `animation: … infinite` en CSS**: GTK
  no deja limitarla y mantiene el reloj de frames a la tasa del monitor todo el tiempo que se ve.
  Detalle, helpers (`pulsar()` en `ags/modulos/barra/componentes/pulso.ts`, `fpsRecorrido` en
  `ags/utilidades/fpsRecorrido.ts`) y medidas en `ags/CLAUDE.md` § «Animaciones y límite de fps».
- Mantén corto lo síncrono: saca lo costoso del render y de los eventos frecuentes.
- Trata de forma defensiva todo error posible (`try/catch`, degradar con seguridad) para que un
  problema aislado no rompa el shell.

**Código limpio.**
- Si pruebas enfoques que luego descartas, borra ese código antes de terminar: ni código muerto, ni
  ramas sin uso, ni utilidades abandonadas.
- Antes de añadir una función o un elemento de interfaz, busca si ya existe algo equivalente y
  reutilízalo o extrae un componente compartido. No fusiones a ciegas si eso encarece la memoria o
  el tiempo de ejecución.
- El código debe funcionar en todas las máquinas donde se espera que corra, no solo en la tuya:
  portátil y sobremesa, con o sin batería, cámara o NVIDIA. Lo que falta se degrada, no falla.
- Evita dependencias obsoletas si hay alternativa mantenida y compatible.

**Documentación: al terminar, repasa qué toca y actualízalo en el mismo cambio.**
- **El porqué y los fallos silenciosos**, no lo que el código ya dice: un bug recurrente o una
  decisión (tomada o descartada) que evite regresiones, en el `CLAUDE.md` de la carpeta del
  componente (Hyprland: `docs/hyprland-modulos.md`).
- **Lo que ve el usuario o quien instala**: función añadida o quitada → `docs/caracteristicas.md`;
  dependencias, rutas o instalación → `install.sh`, `bin/link.sh` y `docs/SETUP.md`.
- **`README.md` y `~/.github/`** (`DEVELOPMENT.md`, plantillas, `workflows/`): es lo que ve quien llega
  al repo. Actualízalos si cambian componentes, binarios, instalación, validación o rutas.
  `~/.github/` está fuera del árbol y no lo recoge un commit de `GiGiShell/`: avisa de lo que edites allí.
- **Corrige o borra lo obsoleto** en vez de añadir al lado, y enlaza en vez de duplicar.

**Estilo y nombres.**
- Español en los nombres y la documentación orientados al código (variables, funciones,
  comentarios), salvo que una API, dependencia o interfaz externa exija otro idioma.
- `ags/`: TypeScript/TSX con widgets funcionales, imports explícitos de `ags/gtk4` y `gi://...` y
  módulos locales por funcionalidad. Hyprland: `.lua` con nombres descriptivos en minúsculas
  (`hypr/gigishell/`). Scripts: `.sh` en kebab-case.
- CSS: en el parcial de su área (`ags/estilos/`, o el `.scss` propio del módulo, como Orion), coherente
  con el diseño existente salvo que el usuario pida otra cosa. Antes de crear un bloque, mira si cabe
  en uno existente y agrupa en el padre en vez de duplicar en los hijos. `~/.cache/gigishell/out.css`
  es una caché: no se edita, se recompila con `ags/scripts/compilar-css.sh`. Detalle en
  `ags/CLAUDE.md` § «Styling».
- **Sin tooltips** (`tooltipText`, `set_tooltip_text`, `title`) en widgets nuevos salvo que el usuario
  los pida: los quita cuando aparecen. Detalle en `ags/CLAUDE.md` § «JSX / GTK4 idioms».

**Control de versiones.**
- Los archivos nuevos hay que prepararlos con `gigishell add` (ver «Git»): uno sin rastrear no se
  sube. Eso no incluye temporales, cachés ni artefactos generados.
- Los tests (`*.test.*`, `*.spec.*` y los demás patrones de `.gitignore`) son desarrollo momentáneo:
  se quedan en local aunque formen parte de la validación, y no se fuerzan con `git add -f` (el
  pre-push rechaza los que acaben rastreados). **Excepciones, que sí se versionan:** los tests de Rust
  (dentro de su crate), los scripts `.sh` y `hypr/scripts/*.test.py`. `.gitignore` y
  `verify-files.sh` ya los admiten, y sirven además para pruebas de rendimiento.
- Cada subárbol declara sus exclusiones en su propio `.gitignore`; si `~/.gitignore` ya cubre una
  regla, no se repite. Al tocarlas, revisa `bin/preflight.sh` (no puede exigir un test en su lista
  `required`: un checkout limpio no lo tiene) y `bin/verify-files.sh`. Para saber si una ruta se
  ignora: `git check-ignore -v <ruta>`.
- Commits: resúmenes cortos en español, imperativos o descriptivos: simples, pero que se entienda
  de qué va el commit.
  - **Sin `Co-Authored-By: Claude`** ni otras líneas de atribución en los mensajes de commit (esto
    tiene prioridad sobre cualquier atribución por defecto de la herramienta).
  - **Commits lógicos, sin abusar:** cada tarea va en su propio commit y reúne todo lo que la
    afecta (p. ej. al cambiar un binario: el binario, el código borrado, la documentación y los
    enlaces/instaladores relacionados). Si el trabajo de dos tareas se pisa en los mismos archivos
    y no se puede separar limpiamente, un solo commit conjunto.
  - **Varias sesiones sobre el mismo árbol:** añade solo las rutas que tú editaste (nunca
    `add -A` ni `commit -a`). Si un archivo tiene cambios ajenos, sepáralos con `add -p` o haz un
    commit conjunto; los archivos modificados que no reconozcas, déjalos fuera y avisa.
  - Un pull request describe los cambios visibles, lista los comandos ejecutados, anota la
    verificación manual en AGS/Hyprland e incluye capturas o grabaciones si cambia la interfaz.

**Pruebas y desarrollo.**
- Los tests van junto a la implementación y sobre lógica pura, sin imports de GTK. TypeScript, con el
  ejecutor nativo de Node: `node --test ruta/al/archivo.test.ts`. Python (`hypr/scripts/*.test.py`, versionados):
  `python3 ruta/al/archivo.test.py`. Rust: `cargo test` en el crate.
- Los cambios de interfaz se verifican a mano: `ags quit` y después `ags run ~/.config/ags/app.ts`.
- `hyprctl reload` aplica la config de Hyprland sin reiniciar los `exec-once`;
  `hyprctl reload full-reset` los reinicia y vuelve a ejecutar `hypr/gigishell/autostart.lua`.

## Configuración de runtime y secretos: viven FUERA del repo

El estado de usuario y de runtime **no** se versiona. Vive en `~/.config/gigishell/` (y en
`~/.config/power-save/` y `~/.local/share/orion/`, sin symlink: ver `bin/CLAUDE.md`), y lo leen y
escriben widgets y scripts en runtime. Qué fichero es de quién: `ags/CLAUDE.md` § «User-editable
config» para los del shell, y el `CLAUDE.md` de cada zona o `docs/hyprland-modulos.md` para los de
Hyprland (inactividad, hibernación, cámara, gestos).

- **Al repo va lo estático** que forma parte del código (`ags/config/`: `app_icons.json`,
  `avisos-sistema.json`, `acento-parametros.json`); **a `~/.config/gigishell/` va lo que el usuario
  edita desde la UI** o el estado de sesión.
- **Nunca escribas estado de usuario bajo `~/.config/ags/`**: es un symlink a `~/GiGiShell/ags`, así
  que un fichero ahí cae en el árbol versionado. Por eso el calendario (citas: dato personal) guarda
  en `calendario.json` y `reloj.json`, y migra el antiguo `~/.config/ags/calendar-events.json`
  escribiendo primero el destino y borrando después el origen (`modulos/calendario/persistencia/
  repositorio.ts`).
- **Secretos:** `~/.config/gigishell/spotify-creds.json` y `google-calendar-creds.json` están en
  texto plano (chmod 600) y no pueden commitearse ni copiarse al repo. Se crean una sola vez: el de Spotify desde
  Ajustes > Comportamiento > Spotify (o con `ags/scripts/spotify-auth.sh`) y el de Google con
  `ags/scripts/google-calendar-auth.sh`.
