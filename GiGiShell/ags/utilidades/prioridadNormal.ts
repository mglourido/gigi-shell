// utilidades/prioridadNormal.ts
//
// Con Ananicy el panel puede correr con `nice` negativo (`system/ananicy/`) y todo hijo lo hereda.
// Las apps y los trabajos pesados pasan por aquí para no competir de igual a igual con él. Lo que
// alimenta una animación del propio panel (`cava`, la vista en vivo de los escritorios) no: si se
// queda sin CPU, se congela lo que se está mirando.

import GLib from "gi://GLib"

/** `argv` a `nice 0` si el panel va por encima; si no, tal cual. Se lee al lanzar: Ananicy la aplica tarde. */
export function prioridadNormal(argv: string[]): string[] {
  try {
    const [, contenido] = GLib.file_get_contents("/proc/self/stat")
    const stat = new TextDecoder().decode(contenido)
    // `nice` es el campo 19; se cuenta tras el `)` porque el nombre del proceso puede llevar espacios.
    const nice = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[16])
    // `nice` suma a lo heredado, y subir el valor no pide privilegios.
    if (nice < 0) return ["nice", "-n", String(-nice), ...argv]
  } catch (_) { /* sin /proc se lanza como siempre */ }
  return argv
}
