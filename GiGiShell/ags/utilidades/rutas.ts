// utilidades/rutas.ts
//
// Raíz del repositorio para recursos que AGS lee directamente del árbol, como
// `Wallpapers/` y `audio/`. Se deriva del destino del symlink `~/.config/ags`;
// si AGS se ejecuta desde una copia sin symlink, usa la ruta canónica instalada.

import GLib from "gi://GLib"

function resolverRaiz(): string {
  const enlace = `${GLib.get_user_config_dir()}/ags`
  try {
    const destino = GLib.file_read_link(enlace)
    const absoluto = GLib.path_is_absolute(destino)
      ? destino
      : GLib.build_filenamev([GLib.path_get_dirname(enlace), destino])
    return GLib.path_get_dirname(GLib.canonicalize_filename(absoluto, null))
  } catch {
    return `${GLib.get_home_dir()}/GiGiShell`
  }
}

export const RAIZ_REPO = resolverRaiz()
