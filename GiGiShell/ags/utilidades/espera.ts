import GLib from "gi://GLib"

/** Una espera de GLib que se reemplaza al programarla de nuevo. */
export function crearEspera() {
  let fuente: number | null = null

  function cancelar() {
    if (fuente === null) return
    GLib.source_remove(fuente)
    fuente = null
  }

  function programar(ms: number, ejecutar: () => void) {
    cancelar()
    fuente = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, Math.ceil(ms)), () => {
      fuente = null
      ejecutar()
      return GLib.SOURCE_REMOVE
    })
  }

  return { cancelar, programar }
}
