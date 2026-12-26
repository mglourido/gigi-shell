// La tarjeta de suspensión falsa: cada control cambia su ajuste y no el del vecino, y el estado dice
// cuánto falta para suspender de verdad.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, componenteVacio, createState, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import textos from "../../../../../ags/textos/ajustes/energia.json" with { type: "json" }

const AJUSTES = ["Bloquear", "NoMolestar", "SilenciarNotificaciones", "SilenciarReloj", "ApagarLeds",
  "ApagarBluetooth", "SilenciarAudio", "SustituirReal", "PerfilTlp", "PerfilEnergia", "MinutosSuspensionReal"]
const estado: Record<string, any> = {}
const power: Record<string, any> = {}
for (const a of AJUSTES) {
  const [leer, poner] = createState(a.startsWith("Perfil") ? "no-tocar" : a.startsWith("Minutos") ? 0 : false)
  estado[a] = leer
  power[`sf${a}`] = leer
  power[`setSf${a}`] = poner
}
const [activa, ponerActiva] = createState(false)
const [restante, ponerRestante] = createState(null as number | null)
const [despierto, ponerDespierto] = createState(false)

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/energia/SuspensionFalsa.tsx", {
  dobles: {
    "ags/modulos/ajustes/componentes": Object.fromEntries(
      ["AjusteInterruptor", "TarjetaAjustes", "TextoInformativo", "TituloAjuste"].map((n) => [n, componenteVacio(n)])),
    "ags/servicios/energia/powerState": power,
    "ags/servicios/energia/tlp": { tlpAvailable: true },
    "ags/servicios/energia/suspensionFalsa/perfilEnergia": { ppdDisponible: true },
    "ags/servicios/energia/mantenerDespierto": { mantenerDespiertoActivo: despierto },
    "ags/servicios/energia/suspensionFalsa": { suspensionFalsaActiva: activa, segundosParaSuspensionReal: restante },
  },
})

const nodos = () => arbol(m.default())
const activos = () => AJUSTES.filter((a) => estado[a]() === true)

test("cada interruptor lee y cambia su propio ajuste", { skip: sinAgs }, () => {
  const t = textos.suspensionFalsa
  const casos = [[t.bloquear, "Bloquear"], [t.noMolestar, "NoMolestar"],
    [t.silenciarNotificaciones, "SilenciarNotificaciones"], [t.silenciarReloj, "SilenciarReloj"], [t.leds, "ApagarLeds"],
    [t.bluetooth, "ApagarBluetooth"], [t.audio, "SilenciarAudio"], [t.sustituir, "SustituirReal"]] as const
  const interruptores = nodos().filter((n) => n.tipo === "AjusteInterruptor")
  assert.equal(interruptores.length, casos.length)
  for (const [texto, ajuste] of casos) {
    const i = interruptores.find((n) => n.props.titulo === texto.titulo)
    i.props.alAlternar()
    assert.deepEqual(activos(), [ajuste])
    assert.equal(valor(i.props.activo), true, ajuste)
    i.props.alAlternar()
    assert.deepEqual(activos(), [])
  }
})

test("los perfiles y el plazo van cada uno a lo suyo", { skip: sinAgs }, () => {
  const [tlp, ppd] = nodos().filter((n) => n.tipo === "Segmentado")
  tlp.props.onSelect("ahorro")
  ppd.props.onSelect("balanced")
  nodos().find((n) => n.tipo === "InlineEditableValue").props.onCommit(45)
  assert.deepEqual([estado.PerfilTlp(), estado.PerfilEnergia(), estado.MinutosSuspensionReal()], ["ahorro", "balanced", 45])
  power.setSfMinutosSuspensionReal(0)
})

test("el estado cuenta en minutos, al final en segundos, y explica por qué no hay plazo", { skip: sinAgs }, () => {
  const linea = () => nodos().map((n) => valor(n.props?.label))
    .find((v) => typeof v === "string" && v.startsWith(textos.suspensionFalsa.activa)) ?? ""
  assert.equal(linea(), "")
  ponerActiva(true)
  assert.ok(linea().endsWith(textos.suspensionFalsa.sinPlazo))
  ponerRestante(61)
  assert.match(linea(), /\b2\b/)
  ponerRestante(59)
  assert.match(linea(), /\b59\b/)
  ponerRestante(null)
  power.setSfMinutosSuspensionReal(5)
  ponerDespierto(true)
  assert.ok(linea().endsWith(textos.suspensionFalsa.suprimido))
  power.setSfSustituirReal(true)
  assert.ok(linea().endsWith(textos.suspensionFalsa.plazo.sustituido))
})
