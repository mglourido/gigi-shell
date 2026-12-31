import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"

function lanzar(script: string, ...argumentos: string[]) {
  void ejecutar([`${GLib.get_user_config_dir()}/hypr/scripts/${script}`, ...argumentos]).catch(() => {})
}

export const escanearDescargas = () => lanzar("scan-downloads.sh")
export const escanearArchivo = (ruta: string) => lanzar("scan-file.sh", ruta)
export const abrirArchivoAislado = (ruta: string) => lanzar("run-untrusted.sh", ruta)
