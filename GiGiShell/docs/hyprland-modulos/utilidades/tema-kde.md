# Tema oscuro de las apps KDE (base en `/etc/xdg/kdeglobals`)

**El fallo silencioso.** Con `kdeglobals` versionado y symlinkeado a `~/.config/kdeglobals`, cualquier app KDE que guarde
ajustes globales (Dolphin > Preferencias) reescribe el fichero **entero** con KConfig y pierde los grupos que ningún
proceso vivo vuelve a declarar. Se pierde `[UiSettings]`, justo el que lee `KColorSchemeManager`: Dolphin se abre en tema
**CLARO** aunque `[General] ColorScheme=BreezeDark`, los `[Colors:*]` y `QT_QPA_PLATFORMTHEME=qt6ct` sigan intactos. Y la
escritura caía dentro del repo.

KConfig combina los archivos `kdeglobals` de `XDG_CONFIG_DIRS` con el del usuario en
`XDG_CONFIG_HOME`. GTK y las asociaciones MIME siguen su propio orden XDG para `mimeapps.list`.
Las apps guardan cambios en archivos locales editables.

- Con la búsqueda estándar, el instalador ofrece las bases de GiGiShell en `/etc/xdg` cuando las
  apps todavía no encuentran el archivo. Si la que hay es una versión anterior de la de GiGiShell, la
  actualiza; si es ajena o está editada, la conserva y muestra la orden para reemplazarla.
- Con `XDG_CONFIG_DIRS` personalizado, `link.sh` y `preflight.sh --installed` comprueban los
  directorios configurados en orden. Si excluyes `/etc/xdg`, instala tus bases en uno de los
  directorios que sí consulta la sesión.
- Las apps iniciadas por D-Bus usan el entorno de activación de la sesión. Cambiar
  `XDG_CONFIG_DIRS` solo en una terminal afecta a los procesos que arrancan desde esa terminal.
- Si una base antigua del usuario es un enlace al repo, `link.sh` lo retira cuando encuentra
  una base global visible. Cuando falta esa base en una sesión con directorios personalizados,
  convierte el enlace en un archivo local para conservar sus valores.
