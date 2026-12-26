// Los indicadores de cámara, captura de pantalla y modo gestos: qué dicen, cuándo se ven y que al
// desmontarlos (RanuraCondicionalBarra lo hace en cada uso) no quede ninguna suscripción.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, textos } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { desmontar, deTipo } from "../../../_dobles.ts"

const contado = <T>(inicial: T) => {
  const [leer, poner] = createState(inicial)
  let oyentes = 0
  const suscribir = leer.subscribe
  leer.subscribe = (fn: () => void) => { oyentes++; const baja = suscribir(fn); return () => { oyentes--; baja() } }
  return { leer, poner, oyentes: () => oyentes }
}
const camara = contado({ quien: "" })
const gestos = contado({ mano: false, estado: "activo" })
const captura = contado({ active: false })

let cam: any, ges: any, cap: any
if (!sinAgs) {
  const dobles = {
    "ags/servicios/camara/uso": { usoCamara: camara.leer, descripcionUso: (u: any) => `En uso: ${u.quien}` },
    "ags/servicios/gestos/estado": { gestos: gestos.leer, descripcionGestos: (g: any) => `Gestos ${g.estado}` },
    "ags/servicios/pantalla/captura": { datosCapturaPantalla: captura.leer },
    "ags/servicios/pantalla/capturaDatos": { tooltipCaptura: (d: any) => d.active ? "Grabando" : "" },
    "ags/modulos/barra/componentes/indicadorCapsula": { registrarIndicadorCapsula() {} },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
    "ags/modulos/barra/componentes/pulso": { pulsar() {} },
  }
  const ruta = "ags/modulos/barra/indicadores/sistema"
  cam = await cargarTsx(`${ruta}/Camara.tsx`, { dobles })
  ges = await cargarTsx(`${ruta}/Gestos.tsx`, { dobles })
  cap = await cargarTsx(`${ruta}/CapturaPantalla.tsx`, { dobles })
}

test("cámara: el título dice quién la usa y sigue los cambios", { skip: sinAgs }, () => {
  camara.poner({ quien: "app-x" })
  const w = cam.default()
  assert.equal(w.titulo(), "En uso: app-x")
  camara.poner({ quien: "app-y" })
  assert.equal(w.titulo(), "En uso: app-y")
  desmontar()
  assert.equal(camara.oyentes(), 0)
})

test("gestos: icono encendido con mano, glifo de espera en pausa y sin fugas", { skip: sinAgs }, () => {
  const w = ges.default()
  const icono = deTipo(w, "label")[0]
  const estado = () => [textos(w, false)[0], icono.props.cssClasses().slice(2)]
  const normal = estado()[0]
  assert.deepEqual(estado()[1], [])
  gestos.poner({ mano: true, estado: "activo" })
  assert.deepEqual(estado(), [normal, ["viendo"]])
  gestos.poner({ mano: true, estado: "espera" })
  assert.deepEqual(estado()[1], ["en-espera"], "en espera no dice «te veo»")
  assert.notEqual(estado()[0], normal)
  assert.equal(w.titulo(), "Gestos espera")
  desmontar()
  assert.equal(gestos.oyentes(), 0)
})

test("captura de pantalla: solo se ve mientras algo está capturando", { skip: sinAgs }, () => {
  const w = cap.default()
  assert.equal(w.props.visible(), false)
  captura.poner({ active: true })
  assert.equal(w.props.visible(), true)
  assert.equal(w.titulo(), "Grabando")
  captura.poner({ active: false })
  assert.equal(w.props.visible(), false)
  desmontar()
})
