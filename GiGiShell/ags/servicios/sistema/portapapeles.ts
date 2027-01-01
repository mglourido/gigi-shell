import { ejecutar } from "../../utilidades/ejecutar"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"

export function activarHistorialPortapapeles(activo: boolean) {
  const ruta = rutaScriptHypr("clipboard-history.sh")
  void ejecutar([ruta, activo ? "start" : "stop"]).catch(() => {})
}

export function limpiarPortapapeles() {
  const ruta = rutaScriptHypr("limpiar-portapapeles.sh")
  void ejecutar([ruta, "limpiar"]).catch(error => console.error("[portapapeles] No se pudo limpiar:", error))
}
