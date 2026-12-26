// Las flechas de paginación de Ajustes: piden la página anterior o siguiente y se desactivan en los
// extremos.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { deTipo } from "../../_dobles.ts"
import { cargarComunes, estado } from "../_comunes.ts"

let m: any
if (!sinAgs) m = (await cargarComunes())["ags/modulos/ajustes/componentes/PaginacionAjustes"]

test("anterior y siguiente, con los extremos desactivados", { skip: sinAgs }, () => {
  const pagina = estado(0)
  const paginas = estado(3)
  const pedidas: number[] = []
  const v = m.default({ pagina, paginas, alCambiar: (n: number) => { pedidas.push(n); pagina.poner(n) } })
  const [anterior, siguiente] = deTipo(v, "button")
  const activos = () => [valor(anterior.props.sensitive), valor(siguiente.props.sensitive)]
  assert.deepEqual(activos(), [false, true])
  pulsar(siguiente)
  pulsar(siguiente)
  assert.deepEqual(activos(), [true, false])
  pulsar(anterior)
  assert.deepEqual(pedidas, [1, 2, 1])
  assert.ok(textos(v).some((x) => x.includes("2") && x.includes("3")))
})
