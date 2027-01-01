import { ejecutar } from "../../utilidades/ejecutar"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

function lanzar(script: string, ...argumentos: string[]) {
  void ejecutar(prioridadNormal([rutaScriptHypr(script), ...argumentos])).catch(() => {})
}

export const escanearDescargas = () => lanzar("scan-downloads.sh")
export const escanearArchivo = (ruta: string) => lanzar("scan-file.sh", ruta)
export const abrirArchivoAislado = (ruta: string) => lanzar("run-untrusted.sh", ruta)
