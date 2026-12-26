// El aviso que mide la espera del fondo al iniciar sesión: cuándo sale, qué guarda cada respuesta y
// que no deja ventanas ni temporizadores detrás.
import assert from "node:assert/strict"
import test, { beforeEach } from "node:test"
import { arbol, createState, textos, universal } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { relojes, vencer } from "../../servicios/energia/_falsos.ts"
import t from "../../../../ags/textos/ajustes/wallpapers.json" with { type: "json" }

const [medir, setMedir] = createState(true)
const guardado: number[] = []
let edad: number | null = 12_300
let monitores = 2
let destruidas = 0
const TECLA = { escape: 27, a: 97 }

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/medicion-arranque/MedicionArranque.tsx", {
    exportar: ["ventanas"],
    dobles: {
      "ags/gtk4": { Gtk: universal("Gtk"), Gdk: { KEY_Escape: TECLA.escape }, Astal: universal("Astal") },
      "ags/gtk4/app": {
        default: { get_monitors: () => Array.from({ length: monitores }, (_, i) => ({ i })) },
      },
      "ags/modulos/ajustes/preferences": {
        ESPERA_ARRANQUE_MAX: 10, medirEsperaArranque: medir, setMedirEsperaArranque: setMedir,
        setEsperaArranqueFondo: (s: number) => guardado.push(s),
      },
      "ags/modulos/medicion-arranque/edadHyprland": { edadHyprlandMs: () => edad },
    },
  })
}

/** Abre el aviso y devuelve sus ventanas, con `destroy` contado. */
function abrir() {
  setMedir(true)
  m.iniciarMedicionArranque()
  const ventanas = [...m.ventanas]
  for (const v of ventanas) v.destroy = () => destruidas++
  return ventanas
}
const nodo = (v: any, tipo: string) => arbol(v).find((n) => String(n?.tipo).includes(tipo))
const tecla = (v: any, k: number) => nodo(v, "EventControllerKey").props.onKeyPressed(null, k)
const clic = (v: any) => nodo(v, "GestureClick").props.onPressed()
const cerrado = () => assert.deepEqual([m.ventanas.length, relojes.size, medir()], [0, 0, false])

beforeEach(() => { guardado.length = 0; destruidas = 0; edad = 12_300; monitores = 2; relojes.clear() })

test("sin medición pendiente no construye nada", { skip: sinAgs }, () => {
  setMedir(false)
  m.iniciarMedicionArranque()
  assert.deepEqual([m.ventanas.length, relojes.size], [0, 0])
})

test("un aviso por monitor, con su texto; repetir la llamada no duplica", { skip: sinAgs }, () => {
  const ventanas = abrir()
  m.iniciarMedicionArranque()
  assert.equal(m.ventanas.length, 2)
  assert.equal(relojes.size, 1)
  for (const v of ventanas) assert.ok(textos(v).includes(t.medicion.aviso) && textos(v).includes(t.medicion.ayuda))
  tecla(ventanas[0], TECLA.escape)
})

test("una tecla o un clic guardan lo que lleva Hyprland arrancado y cierran todo", { skip: sinAgs }, () => {
  for (const responder of [(v: any[]) => tecla(v[0], TECLA.a), (v: any[]) => clic(v[1])]) {
    guardado.length = 0
    destruidas = 0
    const ventanas = abrir()
    responder(ventanas)
    responder(ventanas)
    assert.deepEqual(guardado, [12.3 > 10 ? 10 : 12.3], "acotado al máximo del ajuste, y una sola vez")
    assert.equal(destruidas, 2)
    cerrado()
  }
  edad = 4200
  guardado.length = 0
  clic(abrir()[0])
  assert.deepEqual(guardado, [4.2])
})

test("Escape, 30 s sin respuesta o no hallar Hyprland cancelan sin tocar la espera", { skip: sinAgs }, () => {
  tecla(abrir()[0], TECLA.escape)
  cerrado()
  abrir()
  vencer()
  cerrado()
  edad = null
  clic(abrir()[0])
  cerrado()
  assert.deepEqual(guardado, [])
  assert.equal(destruidas, 6)
})
