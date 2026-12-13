// servicios/dispositivos/teclasFn.ts
//
// Interruptor «Teclas F1–F12 estándar» (Ajustes > Dispositivos > Teclado). Solo afecta a los
// teclados que maneja el driver `hid_apple` (los de Apple y muchos clónicos SONiX que se hacen
// pasar por uno): en ellos la fila F manda multimedia por defecto. El trabajo es de root y lo
// hace `/usr/local/bin/gigishell-teclado-fn` (fuente en `system/teclado/`), con el mismo esquema
// que el bloqueo de la cámara (`servicios/camara/bloqueo.ts`): estado por `status` sin sudo,
// cambios por `sudo -n` y relectura después de cada orden para que el interruptor no mienta.
//
// Sin helper o sin driver `hid_apple` cargado, `disponible` queda en falso y la fila no se pinta:
// en un teclado normal la tecla Fn la resuelve el propio firmware y no hay nada que ajustar.
import { createState } from "ags"
import { execAsync } from "ags/process"
import GLib from "gi://GLib"

const HELPER = "/usr/local/bin/gigishell-teclado-fn"

export const [teclasFnEstandar, setTeclasFnEstandar] = createState(false)
export const [teclasFnDisponible, setTeclasFnDisponible] = createState(false)
export const [teclasFnOcupado, setTeclasFnOcupado] = createState(false)

export async function refrescarTeclasFn() {
  if (!GLib.file_test(HELPER, GLib.FileTest.IS_EXECUTABLE)) {
    setTeclasFnDisponible(false)
    return
  }
  try {
    const salida = (await execAsync([HELPER, "status"])).trim()
    setTeclasFnDisponible(salida !== "sin-driver")
    setTeclasFnEstandar(salida === "estandar")
  } catch (e) {
    console.error("[teclado-fn] status:", e)
  }
}

export async function alternarTeclasFn() {
  if (teclasFnOcupado.get() || !teclasFnDisponible.get()) return
  setTeclasFnOcupado(true)
  try {
    // `-n`: un panel no tiene dónde pedir contraseña; sin regla sudoers falla en vez de colgarse.
    await execAsync(["sudo", "-n", HELPER, teclasFnEstandar.get() ? "multimedia" : "estandar"])
  } catch (e) {
    console.error("[teclado-fn] cambio:", e)
  }
  await refrescarTeclasFn()
  setTeclasFnOcupado(false)
}
