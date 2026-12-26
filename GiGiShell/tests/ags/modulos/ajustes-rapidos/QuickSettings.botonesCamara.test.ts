// Botones y selectores del submenú de cámara: elegir cámara, probar, restablecer, bloquear y los
// controles numéricos y de lista. Todo lo que toca el dispositivo es un doble.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, pulsar, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { turno } from "../../servicios/energia/_falsos.ts"
import { anotado, desmontar, espia } from "../_dobles.ts"
import { asentar, ponerReloj } from "./_reloj.ts"

const camaras = [
  { clave: "c1", nodo: "/dev/video8", nombre: "Frontal inventada" },
  { clave: "c2", nodo: "/dev/video9", nombre: "Externa inventada" },
]
const controles = [
  { nombre: "brightness", tipo: "int", valor: 10, min: 0, max: 100, paso: 1, inactivo: false, opciones: [] },
  { nombre: "power_line_frequency", tipo: "menu", valor: 1, min: 0, max: 2, inactivo: false, opciones: [{ valor: 1, etiqueta: "50 Hz" }, { valor: 2, etiqueta: "60 Hz" }] },
]

let menu: any
if (!sinAgs) {
  ponerReloj()
  const shell = await cargarTsx("ags/estado/shell.tsx")
  const m = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", {
    exportar: ["QsCamaraMenu"],
    dobles: {
      "ags/estado/shell": shell,
      "gi://AstalWp": { default: { get_default: () => null } },
      "gi://AstalBluetooth": { default: { get_default: () => null } },
      "gi://AstalNetwork": { default: { get_default: () => null } },
      "ags/servicios/pantalla/controls": { DisplaySelect: (p: any) => widget("DisplaySelect", p) },
      "ags/componentes/InlineEditableValue": { InlineEditableValue: (p: any) => widget("Valor", p) },
      "ags/componentes/Interruptor": { default: (p: any) => widget("Interruptor", p) },
      "ags/utilidades/deslizador": { conectarCambioDeslizador: () => {} },
      "ags/servicios/camara/dispositivos": { camaras: createState(camaras)[0], hayCamara: createState(true)[0] },
      "ags/servicios/camara/controles": {
        etiquetaControl: (n: string) => n,
        leerControles: async (nodo: string) => { espia("leer")(nodo); return controles },
        fijarControl: async (nodo: string, n: string, v: number) => { espia("fijar")(nodo, n, v); return true },
        restablecerControles: async (nodo: string) => { espia("restablecer")(nodo); return controles },
      },
      "ags/servicios/camara/persistencia": {
        estadoCamara: createState({ preferida: "" })[0], fijarPreferida: espia("preferida"),
        olvidarCamara: espia("olvidar"), recordarControl: espia("recordar"),
      },
      "ags/servicios/camara/uso": { camaraEnUso: createState(false)[0], usoCamara: createState([])[0], descripcionUso: () => "" },
      "ags/servicios/camara/bloqueo": {
        alternarBloqueo: espia("bloqueo"), bloqueoDisponible: true,
        bloqueoOcupado: createState(false)[0], camaraBloqueada: createState(false)[0],
      },
      "ags/servicios/camara/vistaPrevia": { abrirVistaPrevia: (c: any) => espia("vista")(c.clave), cerrarVistaPrevia: () => {} },
    },
  })
  menu = m.QsCamaraMenu({ onBack: espia("volver") })
  shell.setQuickSettingsVisible(true)
  shell.setQsView("camara")
}

const reposar = async () => { for (let i = 0; i < 5; i++) await turno(); await asentar() }
const de = (tipo: string) => arbol(menu).filter((n) => n.tipo === tipo)

test("probar, bloquear y volver", { skip: sinAgs }, async () => {
  await reposar()
  anotado()
  const [probar, restablecer] = porClase(menu, "qs-camara-btn")
  assert.ok(restablecer)
  pulsar(probar)
  de("Interruptor")[0].props.alAlternar()
  pulsar(porClase(menu, "qs-icon-btn")[0])
  assert.deepEqual(anotado().map((a) => a.slice(0, 2)).map((a) => a[0]), ["vista", "bloqueo", "volver"])
})

test("número y lista se escriben en el dispositivo y se recuerdan; restablecer además olvida", { skip: sinAgs }, async () => {
  anotado()
  de("Valor")[0].props.onCommit(40)
  await reposar()
  assert.deepEqual(anotado().filter((a) => a[0] === "fijar"), [["fijar", "/dev/video8", "brightness", 40]])
  de("DisplaySelect").at(-1)!.props.onSelect("2")
  await reposar()
  assert.deepEqual(anotado().filter((a) => a[0] === "fijar"), [["fijar", "/dev/video8", "power_line_frequency", 2]])
  pulsar(porClase(menu, "restablecer")[0])
  await reposar()
  const hecho = anotado()
  assert.ok(hecho.some((a) => a[0] === "restablecer" && a[1] === "/dev/video8"))
  assert.ok(hecho.some((a) => a[0] === "olvidar" && a[1] === "c1"))
})

test("elegir la otra cámara la recuerda como preferida y lee sus controles", { skip: sinAgs }, async () => {
  const selector = de("DisplaySelect").find((s) => typeof s.props.options === "function" && s.props.options().some((o: any) => o.value === "c2"))!
  anotado()
  selector.props.onSelect("c2")
  await reposar()
  const hecho = anotado()
  assert.deepEqual(hecho.filter((a) => a[0] !== "leer"), [["preferida", "c2"]])
  assert.ok(hecho.some((a) => a[0] === "leer" && a[1] === "/dev/video9"))
  desmontar()
})
