# Diálogo de contraseña de root: hyprpolkitagent

El agente de polkit (la ventana que pide la contraseña al necesitar root) es **`hyprpolkitagent`**,
lanzado desde `hypr/gigishell/autostart.lua`. `polkit-kde-agent` no está instalado.

Desde la 0.2.0 está escrito en hyprtoolkit (enlaza `libhyprtoolkit`), así que **sí se configura**, con
dos ficheros del repo:

- `hypr/hyprtoolkit.conf` — paleta compartida por todas las apps hyprtoolkit (polkit y
  `hyprland-guiutils`). Espeja `ags/estilos/_colores.scss`, que es la fuente de verdad: no hay nada que
  sincronice ambos, hay que cambiarlos a la vez. Colores en `0xAARRGGBB` (alfa primero). Se recarga en
  caliente por inotify.
- `hyprpolkitagent/hyprpolkitagent.conf` — geometría (`general:window_width`, `window_height`,
  `password_field_width`, `show_details`). **No controla el aspecto** (colores, redondeo, fuentes salen de
  la paleta). Se lee **una sola vez al arrancar** el agente: tras editarlo, `pkill hyprpolkitagent` y
  relanzarlo, o cerrar sesión (mismo tropiezo que los `*-monitor.sh`).
- `show_details = true` se conserva a propósito: es la única forma de ver qué acción y comando pide root
  antes de teclear la contraseña, y distingue un prompt inesperado de uno legítimo.

## Trampas

- **El ejecutable está en `/usr/lib/hyprpolkitagent/hyprpolkitagent`** (un directorio que contiene el
  binario), y `autostart.lua` apunta ahí. Si un paquete lo mueve, `hl.exec_cmd` falla en silencio y la
  sesión se queda sin agente hasta que algo pida root a mitad de sesión.
- **`window_width` no tuvo efecto en la 0.1.3** (el ancho lo fijaba el contenido). No está
  comprobado en la 0.2.0: mide antes de fiarte de él.
- **No instales `hyprpolkitagent-git`/`hyprtoolkit-git` de AUR**: el segundo comparte nombre y versión con
  el de chaotic-aur, así que `pacman -Qm` no lo lista y un `-Syu` lo reemplaza, arrastrando
  `aquamarine-git`; además `hyprpolkitagent-git` se recompila contra una hyprtoolkit sin ABI estable y
  falla en silencio, dejando roto el agente de autenticación.
- No se escribe un agente propio dentro de AGS (objeto D-Bus `AuthenticationAgent` más
  `polkit-agent-helper-1` para PAM): cientos de líneas para lo que la config ya da.

## Integración con Ajustes

`hyprpolkitagent` presenta una ventana normal (xdg toplevel). Ajustes es una superficie layer-shell en `OVERLAY`, que wlroots compone por encima de los toplevels; una regla de ventana no invierte ese orden. Alrededor de operaciones privilegiadas, `withPrivilegedPrompt()` baja Ajustes a `BOTTOM` y libera el teclado para que el diálogo quede accesible. Al terminar, Ajustes vuelve a `OVERLAY`. Su contador permite solicitudes solapadas: la ventana solo vuelve arriba cuando acaba la última.
