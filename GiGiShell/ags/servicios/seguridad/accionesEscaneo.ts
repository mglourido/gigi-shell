import { ejecutar } from "../../utilidades/ejecutar"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

function lanzar(script: string, ...argumentos: string[]) {
  try {
    void ejecutar(prioridadNormal([rutaScriptHypr(script), ...argumentos])).catch(() => {})
  } catch (e) {
    // execAsync puede lanzar de forma síncrona si el script ya no está instalado.
    // El manejador del clic debe poder volver a responder aunque falte el helper.
    console.error(`[seguridad] no se pudo iniciar ${script}:`, e)
  }
}

export const escanearDescargas = () => lanzar("scan-downloads.sh")
export const escanearArchivo = (ruta: string) => lanzar("scan-file.sh", ruta)
export const abrirArchivoAislado = (ruta: string) => lanzar("run-untrusted.sh", ruta)
