# CLAUDE.md

## Mapa: dónde está cada cosa

Los `CLAUDE.md` de subcarpetas solo se cargan al leer un archivo de esa carpeta, no antes. **Antes de editar en una zona, lee su `CLAUDE.md`** (columna «Leer»): casi todos documentan fallos silenciosos (efecto sin error visible) que se repiten si no se conocen.

| Zona | Qué hay | Leer |
|---|---|---|
| `ags/` | el shell: arquitectura, estado global, estilos y áreas (`modulos/` para la interfaz, `servicios/` para la lógica) | `ags/CLAUDE.md` y la guía de área para límites de edición; para el funcionamiento de cada función, empieza en el índice de [`docs/hyprland-modulos/`](docs/hyprland-modulos/README.md), [`docs/suspension-falsa.md`](docs/suspension-falsa.md) o [`docs/deteccion-juegos.md`](docs/deteccion-juegos.md) |
| `hypr/` | config de Hyprland en **Lua** (`hyprland.lua` + `gigishell/*.lua`; un `hyprland.conf` se ignora), hypridle/hyprlock, scripts, perfiles de GPU y sus trampas | `hypr/CLAUDE.md` (obligatorio antes de tocar un `.lua`: reglas que no te puedes saltar), `docs/hypr-estructura.md` (orden de carga, qué script se dispara desde dónde), `docs/hyprland-modulos/` (el porqué de cada módulo: un documento por script o grupo, índice en su `README.md`) |
| `inicializador/` | Arranque de la sesión: repone el estado del hardware y lanza las apps de inicio, repartido en varios scripts | `inicializador/CLAUDE.md` (lista qué hace cada script) |
| `system/` | ficheros de `/etc` y `/usr/local/bin` (udev, TLP, ClamAV, cámara, sudoers, polkit…) | `system/CLAUDE.md` |
| `system/sddm/` | pantalla de login (greeter de SDDM): plantilla y tema | `system/sddm/CLAUDE.md`, `system/sddm/tema/README.md` |
| `system/hibernacion/` | hibernación (suspend-to-disk): helper que la lanza y preparación de lo que necesita (swap, `resume=` en el kernel, initramfs…). Un solo tiempo en la UI pero dos mecanismos debajo: léelo también antes de tocar `ags/servicios/energia/hibernacion.ts` o el listener `hibernate` de `hypridle.conf` | `system/hibernacion/CLAUDE.md`, `docs/hyprland-modulos/energia/hibernacion.md` |
| `eventd/` | daemon Rust del monitor de eventos de seguridad (journal, archivos críticos, unidades, SMART, Descargas) | `eventd/CLAUDE.md` |
| `almacenamiento/` | binario Rust de análisis y limpieza de disco | `almacenamiento/CLAUDE.md` |
| `guardian/` | daemon Rust root de protección de archivos | `guardian/CLAUDE.md` |
| `brillo/` | binario Rust de respaldo de las teclas de brillo cuando AGS no corre | `brillo/CLAUDE.md` |
| `notif-respaldo/` | binario Rust que guarda las notificaciones que llegan con AGS caído (activación D-Bus) | `notif-respaldo/CLAUDE.md` |
| `vista-escritorio/` | binario Rust de la miniatura en vivo de los escritorios | `vista-escritorio/CLAUDE.md` |
| `transicion-fondo/` | binario Rust de las transiciones «contagio» y «perfil» entre fondos, encima de awww | `transicion-fondo/CLAUDE.md` |
| `tests/` | tests de TypeScript, Python, Bash y Lua, con el mismo árbol que el código; opcionales al instalar | «Pruebas y desarrollo» de este archivo |
| `audio/` | sonidos de alarmas y notificaciones | `audio/README.md` |
| `bin/`, `install.sh` | symlinks, preflight, verificación pre-push, bootstrap | `bin/CLAUDE.md` (symlinks, instalador, compilación de los binarios Rust y el resto de scripts), «Perfiles de aplicación por equipo» de este archivo, `docs/SETUP.md` |

**Buscar código y contexto sin leer de más.** El repo es pequeño (~1000 archivos) pero tiene archivos enormes: `ags/modulos/ajustes-rapidos/QuickSettings.tsx`, `ags/estado/preferencias.ts`, `install.sh`. No los leas enteros: ubica con `rg -n` y lee solo el tramo (`Read` con `offset`/`limit`). `rg` es herramienta de desarrollo, no dependencia del shell (`install.sh` no lo instala); si falta, `grep -rn` hace lo mismo.
- **Código:** `rg -n -M 200 '<símbolo>' -g '!*.md' -g '!Wallpapers'`. Excluir `*.md` evita que la prosa de `docs/` ahogue los resultados; la lógica está en `ags/servicios/<área>/`, la interfaz en `ags/modulos/<área>/` y los textos visibles de Ajustes en `ags/textos/ajustes/*.json` (para llegar al componente desde un texto de pantalla, busca la cadena literal).
- **El porqué:** `rg -n -i '<término>' -g '*.md'` (docs, `CLAUDE.md` y READMEs a la vez). `rg --files -g CLAUDE.md` lista todas las guías por zona. Si no aparece, prueba variantes (sinónimos, español/inglés, con y sin tilde) y no asumas que algo no está documentado solo porque una búsqueda no lo encontró.
- **Un documento de `docs/`:** lista sus encabezados con `rg -n '^#{2,3} ' docs/<archivo>.md`, no con `^#`: así no salen los comentarios de los bloques de shell (en `SETUP.md`). Lee la sección con `Read` desde su línea hasta el siguiente encabezado; si es larga, baja un nivel (`'^#{4,} '`) o busca la palabra clave dentro. El archivo entero solo si es corto.
- Hyprland: `hyprland-modulos/` (una carpeta por área, un documento por módulo; empieza por su `README.md`), `hypr-estructura.md` (directorio de `hypr/`, orden de carga, qué script se dispara desde dónde), `suspension-falsa.md` (el porqué de la suspensión falsa, que evita los fallos de la S3 real)
- Rust: `bin/CLAUDE.md` § «Binarios Rust» (qué va en Rust y qué en shell, compilación en caché, tests y CPU nativa)
- AGS: `deteccion-juegos.md` (detector de juegos en `ags/servicios/juegos/` y consultas del estado)
- Shells: la cabecera de `bin/shell-local.sh` (config de bash/zsh/fish, compartida y local)
- Perfiles por equipo: `anadir-perfiles-por-equipo.md`, `kitty-profiles.md`, `firefox-profiles.md`
- Instalación y características: `caracteristicas.md` (enlazado desde el `README.md`; actualízalo al añadir o quitar una función) · `SETUP.md` · `revision-paquetes-install.md` (decisiones sobre los paquetes de `install.sh`: lo retirado y lo que parece redundante)

**Datos de usuario y secretos:** viven en `~/.config/gigishell/` y otras rutas de `$HOME`, fuera del repo. Ver «Configuración de runtime y secretos» más abajo; los JSON que escribe el shell, en `ags/CLAUDE.md` § «User-editable config».


## Qué es esto

`~/GiGiShell` es un escritorio personal Hyprland/Wayland organizado como dotfiles: los archivos reales viven aquí y se "instalan" en sus rutas XDG con **symlinks**, no copias. Los tres componentes que se enlazan a `~/.config` son:

- `ags/`: el shell del escritorio (AGS v2 / Astal, TypeScript + JSX para GTK4). Enlazado a `~/.config/ags`. **Tiene su propio `ags/CLAUDE.md`: léelo antes de tocar código del shell.**
- `hypr/`: config de Hyprland, hyprlock/hypridle, perfiles de GPU y scripts de monitorización en segundo plano. Enlazado a `~/.config/hypr`.
- `inicializador/`: lo que se restaura o abre al empezar la sesión (estado del hardware, apps de inicio), lanzado desde un `exec-once` de Hyprland, no antes de él. Enlazado a `~/.config/inicializador`. Detalle en `inicializador/CLAUDE.md`.

Directorios de apoyo (el resto, en el mapa de arriba):

- `Wallpapers/`: lo usa directamente `wallpaper.sh`, sin symlink.
- `system/`: ficheros para `/etc` y `/usr/local/bin` que **no** se enlazan; se instalan con `sudo`.

`qt6ct/`, `menus/`, `rofi/`, `hyprpolkitagent/`, `kdeglobals` y `mimeapps.list` están en la raíz porque espejan la ruta relativa a `~/.config` de su destino; `mime/` espeja `~/.local/share/mime`. No los agrupes en una carpeta. Los enlaces de `bin/link.sh` salen de ese espejo, con dos excepciones que no son symlinks:

- **`kdeglobals` y `mimeapps.list`** son bases que se copian a `/etc/xdg/`: **editarlos en el repo no surte efecto hasta reinstalarlos** (`sudo install -Dm644 ~/GiGiShell/<f> /etc/xdg/<f>`).
- **`power-save/config.json` y `orion/favorites.json`** viven fuera del árbol (`~/.config/power-save/`, `~/.local/share/orion/`): dentro, un `git clean` o un reset los borraría.

El porqué de ambas, en `bin/CLAUDE.md` § `link.sh`.

## Git

`~/GiGiShell` **no tiene `.git`**: los comandos git fallan desde ahí. Es una subcarpeta de `$HOME` rastreada por un *bare repo* en **`~/.local/share/gigishell/repo.git`**, cuyo work-tree es `$HOME` (el mismo repo rastrea también `.config/`, `.github/`, etc.). Se opera con el alias `gigishell`, es decir `git --git-dir=$HOME/.local/share/gigishell/repo.git --work-tree=$HOME`. Está definido en la config compartida de bash/zsh/fish (ver `install.sh`).

En shells no interactivos el alias puede no existir: define esta función en la misma llamada. **No uses una variable** (`G="git …"; $G …`): zsh no la separa en palabras y el comando falla. Las rutas son relativas al directorio actual, así que trabaja desde `$HOME`:

```sh
cd ~ && g() { git --git-dir=$HOME/.local/share/gigishell/repo.git --work-tree=$HOME "$@"; }
g status --short -- GiGiShell
```

`.config/dolphinrc` está en la raíz del repo (fuera de `GiGiShell/`) y marcado `skip-worktree` a propósito: no sale en `status`, `diff` ni `add -A`, y solo se sube añadiéndolo a mano. Motivo y comandos: `bin/CLAUDE.md` § `dolphinrc`. Los fondos de `Wallpapers/` y las imágenes de `.config/fastfetch/images/` ya versionados llevan la misma marca (allí mismo).

## Instalaciones admitidas

Usa las rutas y formatos vigentes de GiGiShell: **sin retrocompatibilidad con instalaciones anteriores**. Si un cambio deja obsoletos datos ya guardados (formato, claves o rutas; p. ej. la configuración de notificaciones del usuario):

- **Avisa en la sesión antes de hacerlo:** qué datos dejan de valer, qué se perdería, y pregunta si se quita la compatibilidad con la versión vieja.
- **Por defecto se quita:** sin migraciones, alias ni búsquedas alternativas, y se borra lo que el cambio deje obsoleto. Solo se mantiene si lo pido.
- Los datos de este equipo se adaptan a mano; indica qué habría que hacer en otros.

## Symlinks

Los archivos reales viven aquí y las rutas XDG apuntan a ellos: una edición solo surte efecto cuando el enlace existe. `bin/link.sh` los crea o repara (`--check` solo informa; `--force` respalda lo que estorbe y enlaza; nunca pisa un archivo real sin avisar). `install.sh` es el camino de una máquina nueva: clona el repo bare en `~/.local/share/gigishell/repo.git`, hace checkout en `$HOME` y ejecuta `link.sh --force`. Detalle de las rutas y comprobaciones en **`bin/CLAUDE.md`** (léelo antes de tocar `link.sh` o `install.sh`).

## Perfiles de aplicación por equipo

Antes de añadir o modificar la configuración `laptop`/`desktop` de una aplicación (también si solo tocas `install.sh`, `bin/preflight.sh`, reglas de ignore o la documentación de perfiles), lee **`docs/anadir-perfiles-por-equipo.md`**: estructura común, contrato del selector (`auto|<perfil>|list|current|status`), qué se versiona y qué se genera en local, integración con `install.sh` y `preflight`, y pruebas de instalación limpia. Referencias: Kitty (`docs/kitty-profiles.md`, `bin/kitty-profile.sh`) y Firefox (`docs/firefox-profiles.md`, `bin/firefox-profile.sh`). El perfil activo es siempre local e ignorado por Git y `bin/link.sh` no gestiona estas apps (lo hace su selector). No crees un mecanismo de perfiles independiente salvo que las limitaciones de la aplicación estén documentadas en ese fichero.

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
- **El funcionamiento, el uso y las decisiones generales de diseño**, incluidos los fallos que un
  usuario o mantenedor debe poder entender sin leer el código, viven en el documento canónico de
  `docs/`. Amplía el documento existente o crea uno bajo el área correspondiente, y enlázalo desde
  su índice.
- **Los `CLAUDE.md` orientan el trabajo en el repo**: indican dónde está la fuente, qué guía leer y
  qué restricciones especiales hay al editar. No repiten la explicación de `docs/`; enlazan a ella.
  Conserva allí solo instrucciones concretas para quien edita que no ayuden a un usuario final.
- **Los comentarios de código** explican invariantes locales que no se deducen del bloque y cuya
  violación causaría un error o una regresión. Las explicaciones generales se escriben en `docs/`
  y se enlazan desde el `CLAUDE.md` pertinente si hace falta.
- **Lo que ve el usuario o quien instala**: función añadida o quitada → `docs/caracteristicas.md`;
  dependencias, rutas o instalación → `install.sh`, `bin/link.sh` y `docs/SETUP.md`.
- **`README.md` y `~/.github/`** (`DEVELOPMENT.md` y plantillas): es lo que ve quien llega
  al repo. Actualízalos si cambian componentes, binarios, instalación, validación o rutas.
  `~/.github/` está fuera del árbol y no lo recoge un commit de `GiGiShell/`: avisa de lo que edites allí.
- **Corrige o borra lo obsoleto** en vez de añadir al lado, y enlaza en vez de duplicar.

**Estilo y nombres.**
- Español en los nombres y la documentación orientados al código (variables, funciones,
  comentarios), salvo que una API, dependencia o interfaz externa exija otro idioma.EL README.md es en Inglés.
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
- **Los tests se versionan, y solo en `tests/`** (el pre-push rechaza los que estén fuera). Van aparte porque
  son opcionales: `install.sh` pregunta si vas a desarrollar y, si no, los excluye con sparse-checkout (junto a `~/.github/`; el alias `gigishell` depende de que exista `tests/ejecutar.sh`). Por eso
  nada del shell puede depender de esa carpeta. Los de Rust siguen dentro de su crate. El repo es
  público: datos de ejemplo inventados, nunca rutas, redes o dispositivos reales.
- Cada subárbol declara sus exclusiones en su propio `.gitignore`; si `GiGiShell/gitignore-home`
  (las reglas de `$HOME`, cargadas con `core.excludesFile`; ya no hay `~/.gitignore`) cubre una
  regla, no se repite. Al tocarlas, revisa `bin/preflight.sh` (no puede exigir un test en su lista
  `required`: son opcionales) y `bin/verify-files.sh`. Para saber si una ruta se
  ignora: `git check-ignore -v <ruta>`.
- Commits: `[ETIQUETA] resumen`, con el resumen corto en español, imperativo o descriptivo: simple, pero
  que se entienda de qué va el commit.
  - **La etiqueta es obligatoria en todos los commits** y dice su propósito principal: `[TEST]` (tests,
    incluidos los arreglos que destapan), `[FIX]` (corrección), `[FEAT]` (función o cambio de
    comportamiento), `[REFACTOR]`, `[DOCS]` y `[CHORE]` (instalación y mantenimiento). El código con sus
    tests y documentación lleva la etiqueta del cambio (`[FEAT]`, `[FIX]`…), no `[TEST]` ni `[DOCS]`.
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
- **Los tests van en `tests/`**, en la misma ruta que su código (`ags/x/y.ts` → `tests/ags/x/y.test.ts`), y sobre
  lógica pura, sin imports de GTK. Los de Rust viven en su crate.
- **Suite completa del shell.** Antes de dar por bueno un cambio cubierto por la suite, ejecútala desde
  `GiGiShell/` en un equipo con el escritorio instalado, fuera de cualquier jaula y con Bash 5.1 o posterior.

  ```sh
  bash bin/preflight.sh --installed && bash tests/ejecutar.sh --jaulas-en-paralelo
  ```

  El ejecutor paraleliza la lógica TypeScript de AGS con `TRABAJOS_TEST` (una plaza por CPU disponible, hasta
  16 por defecto). Luego ejecuta las jaulas con `JAULAS_TEST` (7 por defecto, limitado por `TRABAJOS_TEST`).
  Con al menos cuatro plazas efectivas para jaulas, Barra y Ajustes reparten sus casos en varios grupos.
  Si siete jaulas saturan la GPU o la RAM, prueba `JAULAS_TEST=4 bash tests/ejecutar.sh --jaulas-en-paralelo`.
  `TRABAJOS_TEST=1` o ejecutar dentro de una jaula (`GIGI_JAULA`) desactiva el paralelismo de las jaulas.
- **Comprueba el objetivo de 10 minutos.** Usa el `Tiempo total` del resumen y, si lo supera, revisa las
  duraciones por prueba o grupo. Compara el mismo conjunto de pruebas en el mismo equipo. Revisa los
  fallos, los `OMITIDO` y los saltos de los contratos antes de dar la suite por validada. `PLAZO_TEST`
  cambia el límite por prueba o grupo.
- **Iteración y diagnóstico.** Pasa un texto para filtrar por ruta. Por ejemplo,
  `bash tests/ejecutar.sh --jaulas-en-paralelo tests/contratos/barra-real.test.py` repite solo esa suite.
  Usa `TRABAJOS_TEST=1` con ese filtro si necesitas reproducir un fallo en serie.
  En un entorno sin escritorio, `bash tests/ejecutar.sh --sin-jaulas ags/` permite comprobar la lógica de AGS
  (Node 22.18 o posterior para TypeScript). `--sin-jaulas` prevalece si se combina con `--jaulas-en-paralelo`.
  Los demás contratos del sistema siguen necesitando sus dependencias. Para un cambio en Rust, ejecuta
  `cargo test` desde el crate afectado. La suite completa ya pasa los crates de `tests/binarios.txt`
  (`--solo-binarios` solo esos, `--sin-binarios` los salta); cuenta su compilación aparte al comparar con el
  objetivo del shell.
- **`tests/contratos/` es la excepción:** no refleja un fichero de código ni es hermético. Comprueba en solo
  lectura lo que el shell da por hecho del sistema real (Hyprland, comandos, `/sys`, D-Bus, `gi`) y valida el
  config con tus ajustes reales copiados a un `HOME` temporal. Un rojo tras actualizar paquetes es la señal buscada.
  `atajos-reales` pulsa cada atajo en un Hyprland sin pantalla, con ventanas y el shell reales, dentro de una jaula
  (`_jaula_hyprland.py`): un atajo nuevo sin caso ni exclusión con motivo lo pone en rojo. `orion-real` maneja Orion y
  Temas en esa jaula pulsando sus botones (`_accesibilidad.py`) y falla si el shell registra un error.
  `ajustes-real` hace lo mismo con Ajustes: todas las secciones, abrir y cerrar sin procesos colgados, lo que se guarda
  y los JSON estropeados.
  `barra-real` abre y cierra cada menú de la barra, pulsa sus iconos y enciende y apaga sus interruptores, sin errores,
  procesos ni superficies sobrantes; lee red, batería, discos y Bluetooth del equipo con `bus_real=True` (solo lectura,
  por `xdg-dbus-proxy`; sin él esas pruebas se saltan). `barra-pantalla-real` comprueba los gestos con Ctrl, conectar
  y desconectar monitores y, con varias resoluciones y escalas, que la barra y sus paneles caben y se pintan. `barra-dispositivos-real`
  prueba batería, USB, Spotify y micrófono con aparatos simulados dentro de la jaula (`_dispositivos_falsos.py`, sobre
  las interfaces D-Bus instaladas): en estos tres contratos de la barra, que falte un programa es un fallo, no un salto.
  `transicion-real` cambia el fondo con el binario instalado en esa jaula, a escala fraccionaria y escondiéndole
  las extensiones Wayland opcionales.
- Los cambios de interfaz se verifican a mano: `ags/scripts/compilar-css.sh`, `ags quit` y después `ags/scripts/arrancar.sh` (acaba en `ags run` con la prioridad de Ananicy; `ags run` no recompila el CSS: sin el primer paso ves los estilos viejos).
- `hyprctl reload` aplica la config de Hyprland sin reiniciar los `exec-once`;
  `hyprctl reload full-reset` los reinicia y vuelve a ejecutar `hypr/gigishell/autostart.lua`.

## Configuración de runtime y secretos: viven FUERA del repo

El estado de usuario y de runtime **no** se versiona. Vive en `~/.config/gigishell/` (y en `~/.config/power-save/` y `~/.local/share/orion/`, sin symlink) y lo leen y escriben widgets y scripts. Qué fichero es de quién: `ags/CLAUDE.md` § «User-editable config» para los del shell, y el `CLAUDE.md` de cada zona o el documento del módulo en `docs/hyprland-modulos/` para los de Hyprland (inactividad, hibernación, cámara, gestos).

- **Al repo va lo estático** que forma parte del código (`ags/config/`: `app_icons.json`, `avisos-sistema.json`, `acento-parametros.json`); **a `~/.config/gigishell/` va lo que el usuario edita desde la UI** o el estado de sesión.
- **Nunca escribas estado de usuario bajo `~/.config/ags/`**: es un symlink a `~/GiGiShell/ags`, así que un fichero ahí cae en el árbol versionado (por eso el calendario guarda en `calendario.json` y `reloj.json`).
- **Secretos:** `spotify-creds.json`, `google-calendar-creds.json` y `virustotal-creds.json` (`~/.config/gigishell/`, texto plano, chmod 600) no pueden commitearse ni copiarse al repo. Se crean una sola vez: el de Spotify desde Ajustes > Comportamiento > Spotify (o `ags/scripts/spotify-auth.sh`), el de Google con `ags/scripts/google-calendar-auth.sh` y el de VirusTotal desde Ajustes > Seguridad > Antivirus.
