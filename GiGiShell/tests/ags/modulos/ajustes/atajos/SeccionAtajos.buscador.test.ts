// La sección montada: lo que se escribe en el buscador filtra la lista y explica cuando no hay nada.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { desmontar } from "../../_dobles.ts"
import { cargarComunes, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/atajos.json" with { type: "json" }

const keybinds = estado([] as any[])

let m: any
if (!sinAgs) {
  const dobles = await cargarComunes({ "ags/servicios/escritorios/keybinds": { keybinds, refreshKeybinds: () => {} } })
  m = await cargarTsx("ags/modulos/ajustes/atajos/SeccionAtajos.tsx", { dobles })
}

test("buscar filtra las filas; sin datos o sin coincidencias se dice", { skip: sinAgs }, () => {
  const v = m.default()
  assert.ok(textos(v).includes(t.lista.sinDatos))
  keybinds.poner([{ name: "Ventanas", binds: [{ binding: "SUPER + Q", description: "Cerrar" }, { binding: "SUPER + F", description: "Completa" }] }])
  const filas = () => porClase(v, "kb-ajustes-fila").length
  assert.equal(filas(), 2)
  const [buscador] = porClase(v, "kb-buscador")
  const buscar = (q: string) => { buscador.text = q; buscador.props.onChanged(buscador) }
  buscar("cerr")
  assert.equal(filas(), 1)
  buscar("zzz")
  assert.equal(filas(), 0)
  assert.ok(textos(v).includes(t.lista.vacia))
  buscar("")
  assert.equal(filas(), 2)
  desmontar()
})
