// servicios/seguridad/virustotal.ts — la clave de VirusTotal, desde Ajustes > Seguridad > Antivirus.
//
// Quien consulta es gigishell-eventd (`eventd/src/virustotal.rs`), que relee el fichero en cada
// análisis: guardarla lo activa y borrarla lo apaga, sin reiniciar nada. Aquí se comprueba una vez
// al guardarla: una clave mala no daría ningún error visible, solo analizaría siempre ClamAV.
//
// La clave va a `curl` por stdin: en los argumentos se vería en `ps`.

import { createState } from "ags"
import textos from "../../textos/ajustes/seguridad.json" with { type: "json" }
import { probarClave } from "./virustotalCliente.ts"
import { hayClave, guardarCredencial, quitarCredencial } from "./virustotalCredenciales.ts"

const FORMATO = /^[A-Za-z0-9]+$/

export const [virustotalActivo, establecerActivo] = createState(hayClave())
export const [comprobandoClave, establecerComprobando] = createState(false)
/** Último fallo, ya redactado; vacío si no lo hay. */
export const [errorClave, establecerError] = createState("")

/** El usuario pudo poner o quitar el fichero a mano. */
export function sincronizarVirustotal(): void {
  establecerActivo(hayClave())
}

/** Comprueba la clave y la guarda. `true` si quedó guardada. */
export async function guardarClave(escrita: string): Promise<boolean> {
  if (comprobandoClave.get()) return false
  const t = textos.virustotal.errores
  const clave = escrita.trim()
  if (!FORMATO.test(clave)) {
    establecerError(t.formato)
    return false
  }
  establecerError("")
  establecerComprobando(true)
  try {
    const codigo = await probarClave(clave)
    // 429: sin cupo ahora mismo, pero la clave vale.
    if (codigo !== 200 && codigo !== 429) {
      establecerError(codigo === 401 || codigo === 403 ? t.rechazada : t.red)
      return false
    }
    const guardada = await guardarCredencial(clave)
    sincronizarVirustotal()
    if (!guardada) establecerError(t.guardar)
    return guardada
  } catch {
    establecerError(t.guardar)
    return false
  } finally {
    establecerComprobando(false)
  }
}

export function quitarClave(): void {
  quitarCredencial()
  establecerError("")
  sincronizarVirustotal()
}
