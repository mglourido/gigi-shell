import GLib from "gi://GLib"
import { programaDeExec } from "./ejecutables.modelo.ts"

/** Busca archivos y carpetas conocidos de la app en el orden de configuración de la sesión. */
export function localizarConfiguracionApp(exec: string, appId: string): string | null {
  const programa = programaDeExec(exec)
  const bin = programa ? GLib.path_get_basename(programa) : ""
  const id = appId.replace(/\.desktop$/, "")
  const idCorto = id.split(".").at(-1) ?? ""
  const nombres = [bin, id, idCorto, bin && `${bin}.conf`, bin && `${bin}rc`]
    .filter((nombre) => nombre && nombre !== "." && nombre !== ".." && !nombre.includes("/"))

  const candidatos = new Set<string>()
  const anadirDirectorio = (directorio: string) => {
    if (!directorio.startsWith("/")) return
    for (const nombre of nombres) candidatos.add(GLib.build_filenamev([directorio, nombre]))
  }
  const kitty = bin === "kitty" ? GLib.getenv("KITTY_CONFIG_DIRECTORY") : null
  if (kitty?.startsWith("/")) candidatos.add(GLib.build_filenamev([kitty, "kitty.conf"]))
  anadirDirectorio(GLib.get_user_config_dir())
  // Antes que las globales: esas son de root y el usuario no puede editarlas.
  const legado = bin || idCorto
  if (legado && nombres.includes(legado)) {
    candidatos.add(GLib.build_filenamev([GLib.get_home_dir(), `.${legado}`]))
  }
  GLib.get_system_config_dirs().forEach(anadirDirectorio)

  for (const ruta of candidatos) {
    if (GLib.file_test(ruta, GLib.FileTest.IS_REGULAR) || GLib.file_test(ruta, GLib.FileTest.IS_DIR)) return ruta
  }
  return null
}
