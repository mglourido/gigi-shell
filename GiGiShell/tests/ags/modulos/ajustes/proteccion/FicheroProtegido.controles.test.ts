// La tarjeta de un fichero protegido: casillas, quitar, conceder y revocar desde el historial, dar
// permiso a un programa (los intérpretes, en dos pasos) y dejar de proteger con confirmación. El
// daemon es un doble.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { sistema, turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/proteccion.json" with { type: "json" }

const permiso = (programa: string) => ({ programa, leer: true, modificar: false, borrar: false })
const fichero = { id: "f", ruta: "/inventado/notas.txt", estado: "activo", categorias: {}, permisos: [permiso("/opt/editor")] }
const ficheros = estado([fichero] as any[])
const historial = [
  { fecha: 0, pid: 1, programa: "/opt/lector", operacion: "leer", resultado: "denegado" },
  { fecha: 0, pid: 2, programa: "/opt/editor", operacion: "leer", resultado: "automatico" },
  { fecha: 0, pid: 3, programa: "/usr/bin/python3", operacion: "leer", resultado: "denegado" },
]

let m: any
if (!sinAgs) {
  GLib.DateTime = { new_from_unix_local: () => ({ format: () => "01/01 00:00" }) }
  const comunes = await cargarComunes({
    "ags/servicios/seguridad/guardian": {
      ficheros, conceder: espia("conceder"), desproteger: espia("desproteger"), fijarCategoria: espia("categoria"),
      fijarPermiso: espia("permiso"), esInterprete: (e: string) => e.includes("python"),
      pedirHistorial: (_r: string, _n: number, poner: (h: unknown[]) => void) => { espia("historial")(); poner(historial) },
    },
    "ags/servicios/aplicaciones/catalogoInstaladas": { getAppInfos: () => [] },
    "ags/modulos/ajustes/catalogoApps": {
      catalogoAppsInstaladas: () => [{ id: "a", nombre: "Visor Inventado", comando: "visor %F" }],
      filtrarAppsInstaladas: (c: any[], q: string) => c.filter((a) => a.nombre.toLowerCase().includes(q.trim().toLowerCase())),
    },
    "ags/modulos/ajustes/proteccion/SelectorModo": { default: () => ({ tipo: "selector", props: {}, hijos: [], clases: new Set(), senales: new Map(), llamadas: [] }) },
  })
  m = await cargarTsx("ags/modulos/ajustes/proteccion/FicheroProtegido.tsx", { dobles: comunes })
}

const abrir = () => {
  const v = m.default({ inicial: fichero })
  anotado()
  pulsar(porClase(v, "flat")[0])
  assert.deepEqual(anotado().map((a) => a[0]), ["historial"], "el historial se pide al desplegar")
  return v
}

test("casillas, quitar, permitir siempre, revocar y filtro del historial", { skip: sinAgs }, () => {
  const v = abrir()
  const casillas = deTipo(v, "Gtk.CheckButton")
  const marcar = (i: number, activa: boolean) => { casillas[i].active = activa; casillas[i].get_active = () => activa; casillas[i].props.onToggled(casillas[i]) }
  marcar(0, true)
  assert.deepEqual(anotado(), [], "sin cambio no se escribe")
  marcar(1, true)
  assert.deepEqual(anotado(), [["permiso", fichero.ruta, "/opt/editor", true, true, false]])
  pulsar(porClase(v, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["permiso", fichero.ruta, "/opt/editor", false, false, false]])
  const visibles = (texto: string) => deTipo(v, "button").filter((b) => textos(b, false).includes(texto) && valor(b.props.visible) !== false)
  assert.equal(visibles(t.seccion.fichero.permitirSiempre).length, 1, "a un intérprete no se le puede conceder")
  pulsar(visibles(t.seccion.fichero.permitirSiempre)[0])
  pulsar(visibles(t.seccion.fichero.revocar)[0])
  assert.deepEqual(anotado(), [["conceder", fichero.ruta, "/opt/lector", "leer"], ["permiso", fichero.ruta, "/opt/editor", false, false, false]])

  const filas = () => textos(v, false).filter((x) => x.startsWith("01/01")).length
  assert.equal(filas(), 3)
  pulsar(boton(v, t.seccion.fichero.soloDenegados))
  assert.equal(filas(), 2)
  pulsar(boton(v, t.seccion.fichero.todos))
  assert.equal(filas(), 3)
  desmontar()
})

test("dar permiso: se resuelve la ruta real y un intérprete pide una segunda confirmación", { skip: sinAgs }, async () => {
  const v = abrir()
  pulsar(boton(v, t.seccion.fichero.darPermiso))
  const campo = entrada(v, t.seccion.fichero.buscarPrograma)
  sistema.responder = (a) => `${a.at(-1)}\n`
  const escribir = (x: string) => campo.set_text(x)
  escribir("/opt/nuevo")
  campo.props.onActivate(campo)
  await turno()
  assert.deepEqual(anotado(), [["permiso", fichero.ruta, "/opt/nuevo", true, false, false]])
  assert.equal(campo.get_text(), "")

  escribir("/usr/bin/python3 guion.py")
  const anadir = () => pulsar(boton(v, t.seccion.fichero.anadir))
  anadir()
  await turno()
  assert.deepEqual(anotado(), [], "la primera vez solo avisa")
  assert.ok(textos(v).some((x) => x.includes("/usr/bin/python3")))
  anadir()
  await turno()
  assert.deepEqual(anotado(), [["permiso", fichero.ruta, "/usr/bin/python3", true, false, false]])

  escribir("visor")
  sistema.programas.add("visor")
  const sugerida = porClase(v, "dev-row").find((f) => textos(f, false)[0] === "Visor Inventado" && deTipo(f, "button").length === 1)!
  pulsar(deTipo(sugerida, "button")[0])
  await turno()
  assert.deepEqual(anotado(), [["permiso", fichero.ruta, "/falso/bin/visor", true, false, false]])
  sistema.responder = () => ""
  desmontar()
})

test("dejar de proteger pide confirmar y la petición caduca", { skip: sinAgs }, (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] })
  const v = abrir()
  const f = t.seccion.fichero
  pulsar(boton(v, f.dejarDeProteger))
  assert.deepEqual(anotado(), [])
  c.mock.timers.tick(4000)
  pulsar(boton(v, f.dejarDeProteger))
  assert.deepEqual(anotado(), [], "caducada, vuelve a preguntar")
  pulsar(boton(v, f.confirmar))
  assert.deepEqual(anotado(), [["desproteger", fichero.ruta]])
  desmontar()
})
