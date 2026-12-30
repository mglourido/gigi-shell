// El buscador de Ajustes > Atajos: filtra por combinación o descripción y no deja grupos vacíos.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/atajos/SeccionAtajos.tsx", {
  exportar: ["filtrar"],
  dobles: { "ags/servicios/escritorios/keybinds": {} },
})

const grupos = [
  { name: "Ventanas", binds: [
    { binding: "SUPER + Q", description: "Cerrar ventana" }, { binding: "SUPER + F", description: "Pantalla completa" },
  ] },
  { name: "Sistema", binds: [{ binding: "SUPER + L", description: "Bloquear" }] },
]
const resumen = (consulta: string) => m.filtrar(grupos, consulta).map((f: any) => f.texto ?? f.binding)

test("sin consulta salen todos, con cada grupo delante de los suyos", { skip: sinAgs }, () => {
  assert.deepEqual(resumen("  "), ["Ventanas", "SUPER + Q", "SUPER + F", "Sistema", "SUPER + L"])
})

test("filtra sin distinguir mayúsculas y omite los grupos sin coincidencias", { skip: sinAgs }, () => {
  assert.deepEqual(resumen("BLOQ"), ["Sistema", "SUPER + L"])
  assert.deepEqual(resumen("super + f"), ["Ventanas", "SUPER + F"])
  assert.deepEqual(resumen("nada"), [])
})

test("las claves de fila son estables y distintas", { skip: sinAgs }, () => {
  const ids = m.filtrar(grupos, "").map((f: any) => f.id)
  assert.equal(new Set(ids).size, ids.length)
})
