import System from "system"
import { createState } from "ags"
import { crearEspera } from "../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../utilidades/intervalos.ts"
import { alCambiarReloj } from "./cambiosReloj.ts"
import { alReanudar } from "./reanudacion.ts"
import { actualizarTiempoSuspendido } from "./tiempoTranscurrido.ts"

const MINUTO_MS = 60_000
const [ticReloj, establecerTicReloj] = createState(0)
export { ticReloj }

const espera = crearEspera()

function alinear() {
  espera.programar(msHastaSiguienteTickAscendente(Date.now(), MINUTO_MS), refrescar)
}

function refrescar() {
  // GJS guarda la zona horaria de `Date` y no ve un cambio de /etc/localtime (`GLib.DateTime` sí).
  System.clearDateCaches()
  // Antes de avisar: quien repinta con el tic ya cuenta la suspensión.
  actualizarTiempoSuspendido()
  // Cada tic corrige la fase tras cambios externos y retrasos del bucle.
  alinear()
  establecerTicReloj(ticReloj.get() + 1)
}

alinear()
alReanudar(refrescar)
alCambiarReloj(refrescar)
