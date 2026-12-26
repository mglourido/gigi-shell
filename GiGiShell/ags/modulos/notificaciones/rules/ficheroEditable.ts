// modulos/notificaciones/rules/ficheroEditable.ts
// Los ficheros de reglas se pueden editar a mano, y al cargarlos el saneado descarta lo que no
// entiende. Guardar encima borraría eso mismo: con errores dentro no se escribe nada, el cambio
// pedido en Ajustes no se aplica y se avisa. El fichero queda como estaba hasta arreglarlo.
import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import textos from "../../../textos/ajustes/notificaciones.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear.ts"
import { cargarJsonCrudo } from "../estado/persistencia.ts"
import { esObjeto, perderiaAlgo, type Objeto } from "../estado/saneado.ts"

interface Opciones<T> {
  ruta: string
  etiqueta: string
  /** Lo que el almacén entiende del fichero, o sea lo que escribiría. */
  sanear: (leido: Objeto, descartes: string[]) => T
  /** El fichero ya está arreglado: sustituir lo que hay en memoria. */
  recargar: (datos: T) => void
}

function avisar(aviso: { titulo: string; cuerpo: string }, ruta: string): void {
  const fallo = (e: unknown) => console.error("[notif] no se pudo avisar:", e)
  // `execAsync` lanza síncrono si falta el binario.
  try {
    void execAsync(["notify-send", "-a", "GiGiShell",
      "-h", "string:x-gigishell-source:system",
      "-h", "string:x-gigishell-event:notificaciones.reglas-sin-guardar",
      aviso.titulo, formatearTexto(aviso.cuerpo, { fichero: ruta.split("/").pop()! })]).catch(fallo)
  } catch (e) { fallo(e) }
}

export function ficheroEditable<T>({ ruta, etiqueta, sanear, recargar }: Opciones<T>) {
  function leer() {
    const leido = GLib.file_test(ruta, GLib.FileTest.EXISTS) ? cargarJsonCrudo(ruta, etiqueta) : {}
    const descartes: string[] = []
    const datos = sanear(esObjeto(leido) ? leido : {}, descartes)
    return { datos, descartes, roto: !esObjeto(leido) || perderiaAlgo(leido, datos) }
  }

  const registrar = (descartes: string[]) => {
    for (const d of descartes) console.warn(`[notif ${etiqueta}] ${ruta}: ${d}`)
  }

  const inicial = leer()
  registrar(inicial.descartes)
  let roto = inicial.roto

  return {
    inicial: inicial.datos,
    get roto() { return roto },
    /** Antes de CADA cambio, y antes de calcularlo: relee el disco. `false` = no tocar nada. */
    puedeGuardar(): boolean {
      const ahora = leer()
      if (ahora.roto) {
        roto = true
        registrar(ahora.descartes)
        console.warn(`[notif ${etiqueta}] ${ruta} tiene errores: no se guarda`)
        avisar(textos.ficheroRoto.sinGuardar, ruta)
        return false
      }
      if (!roto) return true
      // Recién arreglado: el cambio pedido se calculó sobre lo anterior y podría pisar el arreglo.
      roto = false
      recargar(ahora.datos)
      avisar(textos.ficheroRoto.releido, ruta)
      return false
    },
  }
}
