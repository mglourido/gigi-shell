import { createState } from "ags"
import { crearEspera } from "../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../utilidades/intervalos.ts"
import { alCambiarReloj } from "./cambiosReloj.ts"
import { alReanudar } from "./reanudacion.ts"

const MINUTO_MS = 60_000
const [ticReloj, establecerTicReloj] = createState(0)
export { ticReloj }

const espera = crearEspera()

function alinear() {
  espera.programar(msHastaSiguienteTickAscendente(Date.now(), MINUTO_MS), refrescar)
}

function refrescar() {
  // Cada tic corrige la fase tras cambios externos y retrasos del bucle.
  alinear()
  establecerTicReloj(ticReloj.get() + 1)
}

alinear()
alReanudar(refrescar)
alCambiarReloj(refrescar)
