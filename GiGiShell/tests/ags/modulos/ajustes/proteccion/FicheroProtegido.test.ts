// Dar permiso a un programa sobre un fichero protegido: el daemon lo identifica por la ruta REAL del
// ejecutable, así que un enlace o un nombre suelto tienen que resolverse antes.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { ejecutados, sistema } from "../../../servicios/energia/_falsos.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/proteccion/FicheroProtegido.tsx", {
  exportar: ["resolverEjecutable", "nombreLegible"],
  dobles: {
    "ags/servicios/seguridad/guardian": {},
    "ags/servicios/aplicaciones/catalogoInstaladas": {
      getAppInfos: () => [{ get_executable: () => "/usr/bin/editor", get_name: () => "Editor Inventado" }],
    },
  },
})

test("se resuelve el primer argumento con `realpath`, buscando en el PATH si no es una ruta", { skip: sinAgs }, async () => {
  sistema.programas.add("editor")
  sistema.responder = () => "/opt/editor/bin/editor-real\n"
  ejecutados.length = 0
  assert.equal(await m.resolverEjecutable("  editor --nuevo %F"), "/opt/editor/bin/editor-real")
  assert.equal(await m.resolverEjecutable("/usr/bin/otro -x"), "/opt/editor/bin/editor-real")
  assert.deepEqual(ejecutados, [["realpath", "-e", "/falso/bin/editor"], ["realpath", "-e", "/usr/bin/otro"]])
})

test("un programa que no existe no da ruta", { skip: sinAgs }, async () => {
  assert.equal(await m.resolverEjecutable("fantasma"), null)
  assert.equal(await m.resolverEjecutable("   "), null)
  sistema.responder = () => { throw new Error("No existe") }
  assert.equal(await m.resolverEjecutable("/no/existe"), null)
})

test("el nombre legible es el de la app que lanza ese binario, o el propio binario", { skip: sinAgs }, () => {
  assert.equal(m.nombreLegible("/opt/x/editor"), "Editor Inventado")
  assert.equal(m.nombreLegible("/usr/bin/desconocido"), "desconocido")
})
