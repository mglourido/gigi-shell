export type Objeto = Record<string, unknown>

export function esObjeto(valor: unknown): valor is Objeto {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor)
}

const vacio = (v: unknown): boolean =>
  v === undefined || v === null || v === false || v === ""
  || (Array.isArray(v) && v.length === 0) || (esObjeto(v) && Object.keys(v).length === 0)

/** `true` si guardar `limpio` en lugar de `leido` tiraría o cambiaría algo escrito en el fichero.
 *  Lo «vacío» no cuenta: el saneado lo omite en ficheros correctos (`stopOnMatch: false`). */
export function perderiaAlgo(leido: unknown, limpio: unknown): boolean {
  if (vacio(leido)) return false
  if (Array.isArray(leido)) {
    return !Array.isArray(limpio) || limpio.length !== leido.length || leido.some((v, i) => perderiaAlgo(v, limpio[i]))
  }
  if (esObjeto(leido)) return !esObjeto(limpio) || Object.entries(leido).some(([k, v]) => perderiaAlgo(v, limpio[k]))
  return leido !== limpio
}
