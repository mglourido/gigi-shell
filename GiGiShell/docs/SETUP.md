# Instalar GiGiShell

## Instalación

En **Arch Linux o CachyOS**, con conexión a Internet y un usuario con `sudo`:

```sh
curl -fsSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | bash
```

El instalador configura también integraciones de bajo nivel desde `system/` (reglas, helpers root, SDDM y ajustes de kernel). El mapa de destinos y sus guías está en [Integración con el sistema](sistema/README.md).

El instalador:

- exige un ayudante de AUR (`yay` o `paru`; si no hay ninguno, pregunta cuál instalar);
- actualiza el sistema e instala todas las dependencias en una sola transacción
  `-Syu --needed`. La lista está en `install_packages()`, dentro de `install.sh`;
- exige Rust: si `cargo` no responde, instala `rustup` y compila los binarios `gigishell-*`
  en `~/.local/bin`;
- clona el repo bare `~/.local/share/gigishell/repo.git` y hace checkout en `$HOME`; lo que estorbe se mueve a
  `~/.gigishell-backup-<fecha>/`;
- crea los enlaces de `~/.config/ags`, `~/.config/hypr` y demás rutas XDG (`bin/link.sh`);
- genera los ficheros locales de bash, zsh y fish (`bin/shell-local.sh`; su
  cabecera explica el reparto entre compartido y local), elige los perfiles de Kitty y Firefox y detecta el perfil de GPU;
- compila el CSS de AGS, prepara el tema de puntero, configura Dolphin y VS Code;
- genera `es_ES.UTF-8` si falta (con `sudo`): es el `LC_TIME` de las fechas que fija `hypr/gigishell/env.lua`;
- copia a `/etc` y `/usr/local/bin` (con `sudo`) los ficheros de `system/`, activa SDDM y descarga
  las firmas de ClamAV;
- valida el resultado con `bin/preflight.sh` y resume al final lo que no pudo hacer.

Si usas un `XDG_CONFIG_HOME` absoluto distinto de `~/.config`, el instalador crea allí los
enlaces de la sesión. Los locales de Fish van en `$XDG_CONFIG_HOME/fish`. Los de Zsh van en `ZDOTDIR` o,
si está sin definir, en `$XDG_CONFIG_HOME/zsh`. Los archivos compartidos del checkout
siguen bajo `~/.config` y se enlazan desde las rutas activas si falta el archivo.

### Actualizar

Si GiGiShell ya está instalado, el mismo comando pregunta qué hacer (`--actualizar` elige la primera opción sin
preguntar):

- **Actualizar** (Intro): conserva todas tus elecciones sin volver a preguntarlas, avanza hasta `origin/main`,
  actualiza el sistema (`-Syu`) y solo compila y prueba los binarios Rust que han cambiado, faltan o fallaron.
  No toca la hibernación ni el shell de inicio.
- **Reinstalación completa:** repite todos los pasos y preguntas. No borra tus ajustes.

Sin terminal y sin `--actualizar` se hace la instalación completa. Un `git pull` en otro clon no actualiza lo desplegado en `$HOME`.

### Qué pregunta

Todas las preguntas y la contraseña de `sudo` salen al principio, antes de cambiar nada; después puedes dejarlo
trabajando. Solo se para a mitad si pides confirmar tú los paquetes.

Intro acepta el valor de fábrica. Al reinstalar, en perfiles, fondos, imágenes de fastfetch, desarrollo, documentación,
binarios nativos, tests y prioridad del panel propone lo que elegiste antes.

| Pregunta | De fábrica | Si dices que sí (o la eliges) |
|---|---|---|
| Perfil de Kitty y de Firefox | `auto` | Permite forzar `laptop` o `desktop`. |
| ¿Preparar la hibernación? | no | Crea un swapfile de varios GiB y modifica el arranque (GRUB). |
| ¿Instalar los fondos? | sí | Sin ellos se ve un fondo negro ([detalle](#fondos-de-pantalla)). |
| ¿Instalar las imágenes de fastfetch? | sí | Sin ellas sale el logo ASCII de la distribución ([detalle](#imágenes-de-fastfetch)). |
| ¿Vas a desarrollar GiGiShell? | no | Añade las herramientas de desarrollo, `~/.github/`, los tests y la orden `gigishell` ([detalle](#desarrollo-y-tests)). |
| ¿Borrar Rust y cargo tras compilar? | sí; no si ya los tenías | Quita `rustup`, `~/.cargo`, `~/.rustup`. No se pregunta si vas a desarrollar (se conservan) ni si Rust viene de un paquete del sistema. Si algún binario no se compila, se conservan. Al actualizar se descargan de nuevo solo si hay algo que compilar, y se vuelven a borrar. |
| ¿Instalar la documentación? | sí | Carpeta `docs/` ([detalle](#documentación)). |
| ¿Binarios optimizados para esta CPU? | no | No funcionarán en otro PC. |
| ¿Ejecutar los tests? | sí | Los de cada binario Rust antes de instalarlo (si fallan, no se instala) y, si vas a desarrollar, los de `tests/` al final. |
| ¿Dar prioridad al panel con la CPU saturada? | sí | Si falta `ananicy-cpp`, lo instala junto con los demás paquetes. Configura Ananicy para que el panel use `nice -6` al volver a iniciar sesión. |
| ¿Sustituir tu gestor de energía por TLP? | no | Solo en portátiles que ya tengan otro activo. |
| ¿`yay` o `paru`? | `yay` | Solo si no tienes ninguno. |
| ¿Cambiar el shell a Zsh? | sí | Solo si tu shell de inicio es otro. |
| ¿Instalar los paquetes sin pedir confirmación? | sí | Con «no», pacman se para a que confirmes y puedes revisar los PKGBUILD de AUR. También sale al actualizar. |

Sin preguntar, además de lo de la lista de arriba: activa SDDM si no tienes otro gestor de sesión, con **inicio
automático sin contraseña** (`SDDM_AUTOLOGIN=0` para que la pida); en portátiles sin otro gestor de energía instala y
activa TLP; y cede el botón de encendido a Hyprland en vez de apagar el equipo.

Al terminar, si no vas a desarrollar, borra lo que solo servía para compilar:

- `~/.cache/gigishell/cargo`, la compilación de los binarios Rust (puede ocupar varios GB). Se borra aunque conserves
  Rust, pero se guarda si algún binario falló, para aprovecharla al reintentarlo;
- lo que la instalación haya añadido a las cachés de `yay`, `paru` y Go (lo que ya tuvieras no se toca).

Al actualizar se conserva la elección de Ananicy; si nunca la hiciste, no se activa: sale en la reinstalación completa.
Con `--sin-paquetes`, la pregunta solo aparece si `ananicy-cpp.service` ya está activo o habilitado.
La elección queda en `$XDG_CONFIG_HOME/gigishell/ananicy-ags` (por defecto bajo
`~/.config`). Para desactivarla, escribe `no` en ese archivo y vuelve a iniciar sesión.
Si retiras GiGiShell de todos los usuarios del equipo, puedes borrar también
`/etc/ananicy.d/gigishell-ags.rules` y recargar Ananicy si está activo.

Conserva las copias de
seguridad y los paquetes descargados en `/var/cache/pacman/pkg`, que se limpian desde Ajustes > Almacenamiento.

### Opciones

Sin opciones se hace la instalación completa (o se pregunta, si ya está instalado). Las opciones y variables están al principio de
`install.sh`, que es la referencia. Las más usadas:

| Opción o variable | Efecto |
|---|---|
| `--actualizar` | Pone al día un equipo ya instalado e instala los paquetes que falten según la elección de desarrollo. Se puede juntar con `--sin-paquetes`. |
| `--sin-paquetes` | Todo salvo instalar paquetes (otra distro, o dependencias ya puestas). |
| `--solo-paquetes` | Solo instala los paquetes. Añade los de desarrollo si los tests ya están instalados. |
| `GIGISHELL_BRANCH=<rama>` | Instala otra rama en vez de `main`. |
| `KITTY_PROFILE`, `FIREFOX_PROFILE` | `auto` (por defecto), `conservar` o un nombre de `profiles/` de esa aplicación. Ver [Kitty](kitty-profiles.md) y [Firefox](firefox-profiles.md). |
| `RUST_NATIVO=1\|0` | Compila los binarios para la CPU de este equipo o genéricos; sin valor, pregunta. |
| `INSTALL_HIBERNATION=1` | Prepara la hibernación (swapfile y `resume=`); requiere reiniciar. |
| `SDDM_AUTOLOGIN=0` | SDDM pide contraseña en vez de entrar solo. |
| `ASSUME_YES=1` | Confirma pacman y omite la revisión de PKGBUILD, sin preguntarlo. Necesario si no hay terminal (entonces se toman los valores de fábrica); con terminal, las preguntas de la tabla siguen saliendo. |

Se combinan con el pipe: `curl -fsSL <url> | KITTY_PROFILE=desktop bash -s -- --sin-paquetes`.

### Sin gestionar paquetes

Con `--sin-paquetes` el instalador no instala nada, así que las dependencias de `install_packages()`
tienen que estar ya en el equipo. En otra distro hay que traducir esa lista a mano. Lo
imprescindible: Hyprland y sus utilidades (`hyprlock`, `hypridle`, `hyprsunset`, `uwsm`, los portales),
AGS v2 con las librerías Astal (`aylurs-gtk-shell-git` y `libastal-meta`, de AUR), `gjs`,
`gtk4-layer-shell`, `dart-sass`, `awww`, `mpvpaper` y `ffmpeg` (fondos de vídeo), `rofi`, `cliphist`, `wl-clipboard`, `pipewire` con
`wireplumber`, `networkmanager`, `bluez`, `clamav`, `firejail` y Rust.

## Después del instalador

1. **Cierra la sesión y vuelve a entrar** (SDDM, shell por defecto y variables de entorno). Desde una TTY:
   `uwsm start hyprland.desktop`; en un display manager, la sesión **Hyprland (uwsm)**.
2. **GPU:** el instalador ya eligió un perfil y dice cuál. Si no te vale, ver [Perfil de GPU](#perfil-de-gpu).
3. **Opcional:** Spotify (Ajustes > Comportamiento > Spotify, o `~/.config/ags/scripts/spotify-auth.sh`),
   Google Calendar (`~/.config/ags/scripts/google-calendar-auth.sh`), foto de perfil
   (Ajustes > Cuenta) y sensores (`sudo sensors-detect`, solo para la temperatura de CPU; sin eso el
   monitor de temperatura no la reporta, sin fallar).
4. **Comprueba:**

   ```sh
   ~/GiGiShell/bin/preflight.sh --installed
   ```

## Perfil de GPU

El perfil activo es el nombre escrito en `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil`, un fichero local de una
línea que no se versiona. El instalador lo escribe leyendo las clases PCI de `/sys`, y **nunca pisa
uno que ya exista**.

| Hardware detectado | Perfil |
|---|---|
| NVIDIA + iGPU (Intel/AMD) y batería | `laptop-hibrida` (juegos pesados con `prime-run`) |
| NVIDIA sin iGPU, o NVIDIA sin batería | `sobremesa-nvidia` |
| AMD sin NVIDIA y sin batería | `sobremesa-amd` |
| Intel sin NVIDIA, o AMD con batería | `integrada` (no configura nada, a propósito) |

Para cambiarlo (por ejemplo, tras cambiar la tarjeta), escribe el nombre y **cierra sesión y vuelve a
entrar**: `hyprctl reload` no quita variables de entorno ya exportadas.

```sh
printf '%s\n' sobremesa-amd > "${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil"
hyprctl configerrors
```

Sin fichero, o con un nombre que no existe, no se aplica ninguno y Hyprland avisa en pantalla en cada
inicio, pero arranca igual. Para Steam/Proton en AMD hacen falta además `lib32-mesa` y
`lib32-vulkan-radeon` (repositorio `multilib`).

## Notificaciones: un solo daemon

`AstalNotifd` (dentro de AGS) es el servidor de notificaciones. Si hay otro (`dunst`, `mako`), se
queda con el nombre de D-Bus y el shell no recibe ninguna notificación: el historial sale vacío y
AGS lo avisa con un banner. No basta con no lanzarlo, porque `dunst` se reactiva solo por
D-Bus con la primera notificación. Hay que enmascararlo:

```sh
systemctl --user mask dunst.service
systemctl --user stop dunst.service
busctl --user list | grep org.freedesktop.Notifications   # debe apuntar al PID de gjs
```

No hace falta reiniciar AGS ni desinstalar `dunst`.

## Desarrollo y tests

Si activas el modo de desarrollo, el instalador añade `~/.github/`, los tests
(`~/GiGiShell/tests/`), el alias `gigishell` y los paquetes `neovim`, `github-cli`,
`oxipng`, `flac` y `xdg-dbus-proxy`. Los tests sirven para comprobar, por ejemplo tras una
actualización, que la lógica sigue funcionando.

```sh
~/GiGiShell/tests/ejecutar.sh                  # todos, también los binarios Rust, que compila; no cambia nada del equipo
~/GiGiShell/tests/ejecutar.sh antivirus        # solo los que lleven ese texto en la ruta
~/GiGiShell/tests/ejecutar.sh --solo-binarios  # solo los de los binarios Rust
~/GiGiShell/tests/ejecutar.sh --sin-binarios   # todos menos esos
```

No cubren la interfaz ni la instalación: para esta, `~/GiGiShell/bin/preflight.sh --installed`. Puedes
cambiar la elección al reinstalar. Los paquetes ya instalados se conservan al desactivar el modo.

## Documentación

El instalador pregunta si quieres la carpeta `~/GiGiShell/docs/` (de fábrica, sí). El shell no la usa. Para ponerla o
quitarla después, repite el instalador y cambia la respuesta. El índice para orientarte está en
[`docs/README.md`](README.md): reúne instalación, uso del shell, arquitectura y guías de módulos.

## Fondos de pantalla

El instalador pregunta si quieres los fondos incluidos. Si dices que no, no se descargan:
`Wallpapers/` queda vacía para los tuyos y se ve el fondo negro predeterminado
(`hypr/fondo-predeterminado.jpg`). Para instalarlos después, repite el instalador y responde que sí.
Los fondos que ya haya en la carpeta, tuyos o del repo, no se borran ni se reemplazan en ningún caso.

Los fondos son las imágenes (`jpg`, `jpeg`, `png`, `webp`) de `~/GiGiShell/Wallpapers/` y los vídeos
(`mp4`, `webm`, `mkv`, `mov`, `m4v`, `avi`, `gif`) de `~/Vídeos/Fondos/` (la carpeta de vídeos de
`xdg-user-dir VIDEOS` + `Fondos`; créala tú). La lista de formatos está en
`hypr/scripts/lib/formatos-fondo.json`. Puedes organizarlos en subcarpetas, de un solo nivel: al
mover un fondo conserva su grupo, sus franjas y sus ajustes. De un fondo de Wallpaper
Engine copia el vídeo suelto: las carpetas con `project.json` se ignoran. Los vídeos se versionan como el resto si los añades con
`gigishell add` (GitHub rechaza ficheros de más de 100 MB). Al iniciar sesión `wallpaper.sh` elige uno
al azar. Para cambiarlo en caliente:

```sh
~/.config/hypr/scripts/wallpaper.sh                    # otro al azar
~/.config/hypr/scripts/wallpaper.sh ~/Vídeos/Fondos/mi-video.mp4
```

Desde Orion (`SUPER+ALT+Space` > *Temas*) hay una rejilla con aplicar, aleatorio y el interruptor de
fondo aleatorio al iniciar. La carpeta se vigila: copiar o borrar un fondo se refleja sin reiniciar AGS.
`imagemagick` genera las miniaturas en `~/.cache/gigishell/wp-thumbs/`; es regenerable.

## Imágenes de fastfetch

Al abrir una terminal con zsh o fish, la función `saludo_fastfetch_gigishell` limpia la pantalla y enseña fastfetch
con una imagen al azar de `~/.config/fastfetch/images/`; escribe `saludo_fastfetch_gigishell` para sacar otra. El instalador pregunta
si quieres las incluidas, que van en la subcarpeta `!PROPIOS-SHELL/`. Si dices que no, y no hay
ninguna otra, sale el logo ASCII de la distribución.

Las tuyas (`png`, `jpg`, `jpeg`, `webp`) van sueltas en `images/` o en las subcarpetas que quieras, de cualquier
nivel. Como con los fondos, las que ya haya no se borran ni se reemplazan al actualizar.

## Foto de perfil

Es opcional y privada: vive solo en `${XDG_DATA_HOME:-$HOME/.local/share}/gigishell/face.png`, fuera del repo. Se pone desde
**Ajustes > Cuenta**, que la endereza, la recorta al cuadrado y la reduce a 512×512. Copiar un fichero
a esa ruta a mano también vale, pero sin recorte. La leen `hyprlock` y el avatar de AGS; sin ella,
AGS muestra las iniciales.

## Configuración de Hyprland fuera de la ruta habitual

`bin/link.sh` instala los enlaces de Hyprland, AGS e Inicializador bajo
`${XDG_CONFIG_HOME:-$HOME/.config}`. Define `XDG_CONFIG_HOME` antes de instalar y de iniciar
la sesión para que ambos pasos usen la misma ubicación.

Si inicias Hyprland con `Hyprland -c "/ruta alternativa/mi-config.lua"`, GiGiShell usa los
módulos y scripts que acompañan esa configuración. Si mueves solo el archivo de entrada,
los recursos se cargan desde el enlace `hypr` instalado en XDG. Al iniciar la sesión,
Hyprland comunica el directorio de recursos a AGS, los atajos y los servicios que lanza.

## Rutas de configuración de los servicios

Se eligen en **Ajustes → Sistema → Rutas de configuración** o en una instalación interactiva, al
activar «Personalizar las rutas de configuración por servicio» (por defecto, **No**). Los dos sitios
guardan lo mismo, en `gigishell/rutas-servicios.json` dentro de tu directorio de configuración
(`$XDG_CONFIG_HOME`), y las actualizaciones lo respetan. Un servicio sin ruta se detecta.

Guardar una ruta **no mueve ficheros ni configura el servicio**: dice dónde buscar. El inicio de
sesión automático (SDDM) y la preparación de la hibernación (sudo) la usan enseguida; las demás, la
siguiente vez que actualices. En el instalador, Intro deja una ruta como está y `auto` la detecta.

El instalador escribe en la ruta elegida aunque el servicio no la lea todavía, y avisa. No escribe en
directorios que pueda modificar alguien que no sea root. En sudo, si `visudo` no confirma la regla en
esa ruta, conserva lo que hubiera. Para que cada servicio lea su ruta:

- **KDE y asociaciones MIME:** la base global debe quedar en un directorio de `XDG_CONFIG_DIRS`
  administrado por root. Si la detecta, el instalador conserva la que ya encuentra la sesión.
- **udev, módulos del kernel y logind:** admiten sus drop-ins persistentes de `/etc` y
  `/usr/local/lib`, incluidos alias del mismo directorio. Se respeta el orden de búsqueda y se
  conserva un archivo o una máscara activa. El instalador comprueba que la regla de udev sea
  válida y que `systemd-analyze cat-config systemd/logind.conf` muestre el ajuste efectivo.
- **SDDM:** puedes indicar el directorio físico al que apunta `/etc/sddm.conf.d`. SDDM y Ajustes
  deben ver el mismo archivo: SDDM solo lee `/etc/sddm.conf.d`. SDDM conserva la precedencia de
  su configuración principal y de otros drop-ins.
- **sudo:** se detectan los `includedir` absolutos de la política válida. Se comprueba la política
  completa con `visudo` y se restaura la regla anterior si la nueva falla o queda fuera de ella.

Los demás archivos del sistema, como `fstab` o la configuración de GRUB, siguen las rutas que
establezca la distribución. La regla udev que bloquea la cámara tampoco se personaliza: la escribe un
programa de root con la ruta fija.

### Rutas detectadas durante la sesión

- El perfil de GPU se lee de `XDG_CONFIG_HOME`.
- El monitor de archivos de eventd vigila `autostart/` y `systemd/user/` en
  `XDG_CONFIG_HOME`, así como los autostarts globales de `XDG_CONFIG_DIRS`.
- Orion consulta los directorios XDG de Documentos y Descargas para buscar
  ejecutables y conserva las carpetas adicionales elegidas en sus ajustes.
- Google Calendar guarda el token de sesión en `XDG_RUNTIME_DIR`. Si esa variable
  no contiene una ruta absoluta, el token se conserva en memoria.

En Arch Linux y CachyOS, el instalador está preparado para los destinos de
pacman, SDDM y los paquetes Qt de esas distribuciones. Para un layout distinto,
comprueba `DBPath`, `CacheDir` y `LogFile` en la configuración de pacman,
los directorios de sesiones y tema en SDDM, y las rutas de plugins y QML del
Qt instalado. La preparación de hibernación presupone GRUB y el esquema
`/boot/grub/grub.cfg` y `/boot/initramfs*.img`.

## Qué vive fuera del repo

El estado de usuario y los secretos nunca se versionan. Para conservar el mismo estado en otro equipo,
copia estas rutas:

| Ruta | Qué guarda |
|---|---|
| `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/` | preferencias, pantalla, notificaciones, alarmas, calendario y seguridad |
| `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/gpu-perfil` | perfil de GPU de esta máquina |
| `${XDG_DATA_HOME:-$HOME/.local/share}/orion/` | favoritos e historial de Orion |
| `${XDG_CONFIG_HOME:-$HOME/.config}/power-save/config.json` | umbral y opciones de ahorro de energía |
| `${XDG_DATA_HOME:-$HOME/.local/share}/gigishell/face.png` | foto de perfil |

Con directorios XDG personalizados, `bin/link.sh` recupera los almacenes persistentes que versiones
anteriores escribían en las rutas por defecto. Conserva los originales y da prioridad a los archivos
que ya existen en el destino.

Las credenciales (`spotify-creds.json`, `google-calendar-creds.json`, `virustotal-creds.json`) están en texto plano en
`${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/` con permisos `0600`. No hay llavero a propósito: bajo Hyprland pedía la contraseña
en cada arranque. Es más limpio regenerarlas con sus scripts de autorización que copiarlas. Por la misma
razón, el instalador fija `"password-store": "basic"` en `~/.vscode/argv.json` para que VS Code no
pregunte por un llavero en cada arranque (`bin/configurar-vscode.sh aplicar`).

Lo que se regenera solo y no hace falta copiar: `~/.cache/gigishell/` (CSS compilado, miniaturas,
índice de Descargas, log del chequeo de arranque) y `~/.cache/ags/`.

## Solución de problemas

| Síntoma | Qué hacer |
|---|---|
| El instalador termina con avisos | Los repite al final. Corrige y vuelve a ejecutarlo: es idempotente. |
| Falta un enlace o apunta mal | `~/GiGiShell/bin/link.sh --check` informa; `--force` repara y respalda lo que estorbe. |
| AGS no arranca o falla algo | `ags quit && ~/.config/ags/scripts/arrancar.sh`: los errores salen por esa terminal. |
| `sass: command not found` | `sudo pacman -S --needed dart-sass`, repite el instalador o `~/.config/ags/scripts/compilar-css.sh --forzar`. |
| Error de la config de Hyprland | `hyprctl configerrors`, o `Hyprland --verify-config -c ~/.config/hypr/hyprland.lua`. |
| Un binario Rust no compiló | Lo dice el resumen final. Reintenta con `bash ~/GiGiShell/<crate>/instalar.sh` (por ejemplo `eventd/`). `preflight.sh --installed` marca los que faltan o están desactualizados. |
| El antivirus no analiza | Faltan las firmas: `sudo /usr/local/bin/gigishell-clamav-update update`. Después se revisan solas al iniciar sesión. |
| El brillo del monitor externo no aparece | Falta el módulo `i2c-dev` (DDC/CI): lo carga `/etc/modules-load.d/i2c-dev.conf`, que instala el instalador. |
| Hibernar sale apagado en Ajustes | Reinicia tras `INSTALL_HIBERNATION=1`, o repite `sudo bash ~/GiGiShell/system/hibernacion/gigishell-hibernacion-setup.sh`. |
| El instalador se detiene por `hyprland-git`, `hyprutils-git` o `hyprlang-git` | Se rechaza a propósito una pila `-git` mezclada con la estable. Quita los `-git` con `sudo pacman -S hyprland hyprutils hyprlang` **sin `--noconfirm`** (su respuesta por defecto es no retirarlos) y repite el instalador. `hyprqt6engine` tampoco se usa: Qt va por `qt6ct` y Breeze. |

## Contribuir

Responde que sí a «¿Vas a desarrollar GiGiShell?» en el instalador. El repo es el bare
`~/.local/share/gigishell/repo.git`, con el alias `gigishell` (ver el `CLAUDE.md` de la raíz). Se clona sin las
versiones antiguas de los archivos: git las descarga cuando hacen falta, así que ver diffs viejos pide conexión. El remoto
se configura por HTTPS; para hacer push, cámbialo a SSH con
`gigishell remote set-url origin git@github.com:mglourido/gigi-shell.git`. No hay CI: antes de un
pull request ejecuta `~/GiGiShell/bin/preflight.sh`. El hook `pre-push` (ver
[`DEVELOPMENT.md`](../../.github/DEVELOPMENT.md)) comprueba los tipos de archivo y lo escanea con ClamAV.
