# Tema oscuro de las apps KDE (base en `/etc/xdg/kdeglobals`)

**El fallo silencioso.** Con `kdeglobals` versionado y symlinkeado a `~/.config/kdeglobals`, cualquier app KDE que guarde
ajustes globales (Dolphin > Preferencias) reescribe el fichero **entero** con KConfig y pierde los grupos que ningún
proceso vivo vuelve a declarar. Se pierde `[UiSettings]`, justo el que lee `KColorSchemeManager`: Dolphin se abre en tema
**CLARO** aunque `[General] ColorScheme=BreezeDark`, los `[Colors:*]` y `QT_QPA_PLATFORMTHEME=qt6ct` sigan intactos. Y la
escritura caía dentro del repo.

**Hoy la base vive en `/etc/xdg/kdeglobals`** (la instala `install.sh` con sudo) y `~/.config/kdeglobals` es un fichero
local sin symlink. KConfig lee los dos en cascada: el del usuario solo contiene lo que las apps escriben y todo lo demás
(`[UiSettings]` incluido) sale de la base aunque el del usuario lo pierda. Si el del usuario define la misma clave, gana.

- **No vale `XDG_CONFIG_DIRS` apuntando a `$HOME`**: esa variable no llega a los procesos que arranca D-Bus, y Dolphin es
  activable por D-Bus (`org.kde.dolphin.FileManager1`, el «mostrar en carpeta» de Firefox): se abriría en claro solo
  cuando lo lanza otra app. `/etc/xdg` es el valor por defecto de la variable y vale para todos.
- **Editar `~/GiGiShell/kdeglobals` no surte efecto hasta reinstalarlo**: `sudo install -Dm644 ~/GiGiShell/kdeglobals
  /etc/xdg/kdeglobals`. `bin/link.sh` y `bin/preflight.sh --installed` lo comparan con `cmp` y avisan.

`mimeapps.list` sigue el mismo esquema (`/etc/xdg/mimeapps.list`). **No** se usa `~/.local/share/applications/mimeapps.list`:
alguna app la escribe (apareció creada vacía) y enlazarla al repo reabriría el agujero. Ver también
[`bin/CLAUDE.md`](../../../bin/CLAUDE.md) § `link.sh`.
