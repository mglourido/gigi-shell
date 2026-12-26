// El submenú de la cámara: lo que se escribe en el dispositivo y solo entonces se recuerda, y qué
// pasa al desenchufarla con el menú abierto.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { turno } from "../../servicios/energia/_falsos.ts"
import { asentar, ponerReloj } from "./_reloj.ts"

const camara = { clave: "c1", nodo: "/dev/video9", nombre: "Cámara inventada" }
const [camaras, ponerCamaras] = createState([camara])
const control = { nombre: "power_line_frequency", tipo: "bool", valor: 0, min: 0, max: 1, inactivo: false, opciones: [] }
const hecho: unknown[][] = []
let acepta = true
let atras = 0

let menu: any, shell: any
if (!sinAgs) {
  ponerReloj()
  shell = await cargarTsx("ags/estado/shell.tsx")
  const m = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", {
    exportar: ["QsCamaraMenu"],
    dobles: {
      "ags/estado/shell": shell,
      "gi://AstalWp": { default: { get_default: () => null } },
      "gi://AstalBluetooth": { default: { get_default: () => null } },
      "gi://AstalNetwork": { default: { get_default: () => null } },
      "ags/servicios/camara/dispositivos": { camaras, hayCamara: createState(true)[0] },
      "ags/servicios/camara/controles": {
        etiquetaControl: (n: string) => n,
        leerControles: async (nodo: string) => { hecho.push(["leer", nodo]); return [control] },
        fijarControl: async (...a: unknown[]) => { hecho.push(["fijar", ...a]); return acepta },
        restablecerControles: async (nodo: string) => { hecho.push(["restablecer", nodo]); return [control] },
      },
      "ags/servicios/camara/persistencia": {
        estadoCamara: createState({ preferida: "" })[0], fijarPreferida: () => {},
        olvidarCamara: (c: string) => { hecho.push(["olvidar", c]) },
        recordarControl: (c: { clave: string }, n: string, v: number) => { hecho.push(["recordar", c.clave, n, v]) },
      },
      "ags/servicios/camara/uso": {
        camaraEnUso: createState(false)[0], usoCamara: createState([])[0], descripcionUso: () => "",
      },
      "ags/servicios/camara/bloqueo": {
        alternarBloqueo: () => {}, bloqueoDisponible: true,
        bloqueoOcupado: createState(false)[0], camaraBloqueada: createState(false)[0],
      },
      "ags/servicios/camara/vistaPrevia": {
        abrirVistaPrevia: () => {}, cerrarVistaPrevia: () => { hecho.push(["cerrarVista"]) },
      },
    },
  })
  menu = m.QsCamaraMenu({ onBack: () => { atras++ } })
}

const reposar = async () => { for (let i = 0; i < 5; i++) await turno(); await asentar() }
const interruptor = () => arbol(menu).filter((n) => n.tipo === "Interruptor").at(-1)

test("al abrirlo lee los controles de la cámara y al salir cierra la vista previa", { skip: sinAgs }, async () => {
  shell.setQuickSettingsVisible(true)
  shell.setQsView("camara")
  await reposar()
  assert.deepEqual(hecho, [["leer", "/dev/video9"]])
  hecho.length = 0
  shell.setQsView("main")
  assert.deepEqual(hecho, [["cerrarVista"]])
  shell.setQsView("camara")
  await reposar()
})

test("un cambio se escribe en el dispositivo y solo se recuerda si lo acepta", { skip: sinAgs }, async () => {
  hecho.length = 0
  interruptor().props.alAlternar()
  await reposar()
  assert.deepEqual(hecho, [["fijar", "/dev/video9", control.nombre, 1],
    ["recordar", "c1", control.nombre, 1], ["leer", "/dev/video9"]])
  hecho.length = 0
  acepta = false
  interruptor().props.alAlternar()
  await reposar()
  assert.deepEqual(hecho, [["fijar", "/dev/video9", control.nombre, 1]])
})

test("desenchufarla con el menú abierto vuelve atrás y cierra la vista previa", { skip: sinAgs }, () => {
  hecho.length = 0
  ponerCamaras([])
  assert.equal(atras, 1)
  assert.deepEqual(hecho, [["cerrarVista"]])
})
