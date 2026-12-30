import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { compararRutas } from "./antivirusDatos"

const LOTE_LECTURA = 500

export type Entrada = { ruta: string; carpeta: boolean }

/** Entradas de una carpeta en el orden en que las recorre eventd, sin seguir enlaces (él tampoco). */
export function listarCarpeta(carpeta: string, alAcabar: (entradas: Entrada[]) => void): () => void {
  const cancelable = new Gio.Cancellable()
  const entradas: Entrada[] = []
  const acabar = () => {
    if (!cancelable.is_cancelled()) alAcabar(entradas.sort((a, b) => compararRutas(a.ruta, b.ruta)))
  }
  Gio.File.new_for_path(carpeta).enumerate_children_async("standard::name,standard::type",
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_LOW, cancelable, (origen, resultado) => {
      let enumerador: Gio.FileEnumerator
      try {
        enumerador = origen!.enumerate_children_finish(resultado)
      } catch {
        return acabar()
      }
      const seguir = () => enumerador.next_files_async(LOTE_LECTURA, GLib.PRIORITY_LOW, cancelable, (_e, r) => {
        let leidas: Gio.FileInfo[] = []
        try {
          leidas = enumerador.next_files_finish(r)
        } catch { /* se enseña lo leído */ }
        for (const info of leidas) {
          const tipo = info.get_file_type()
          if (tipo !== Gio.FileType.DIRECTORY && tipo !== Gio.FileType.REGULAR) continue
          try {
            entradas.push({ ruta: `${carpeta}/${info.get_name()}`, carpeta: tipo === Gio.FileType.DIRECTORY })
          } catch { /* nombre que no es UTF-8 */ }
        }
        if (leidas.length > 0) seguir()
        else { enumerador.close_async(GLib.PRIORITY_LOW, null, null); acabar() }
      })
      seguir()
    })
  return () => cancelable.cancel()
}
