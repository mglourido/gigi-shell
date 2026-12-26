// Ajustes > Actualizaciones: qué comando abre cada botón (los «importantes» piden una segunda
// pulsación), qué se dice en cada estado y los avisos configurables. Nada se ejecuta: `actualizar`
// solo anota el comando que habría abierto en la terminal.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, porClase, pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/actualizaciones.json" with { type: "json" }

const fase = estado("reposo")
const revision = estado(null as any)
const fallo = estado(null as string | null)
const prefs = ajustes({ updatesMonitorEnabled: true, updatesPeriodicEnabled: true, updatesIntervalHours: 6 })
const vigilados = estado(["paquete-uno"] as string[])

const paquete = (name: string, prioridad = "") => ({ name, from: "1", to: "2", prioridad })
const completa = (extra = {}) => ({
  revisado: 1_700_000_000, gestor: "arch", ayudante: "paru", updateCmd: "sudo pacman -Syu",
  sistema: { estado: "ok", paquetes: [paquete("nucleo", "kernel"), paquete("libre")] },
  aur: { estado: "ok", paquetes: [paquete("comunidad")] },
  shell: { estado: "ok", rama: "main", pendientes: 0, cambios: [] as string[] },
  ...extra,
})

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "gi://GLib": { default: { DateTime: { new_from_unix_local: () => ({ format: () => "10:30" }) } } },
    "ags/modulos/ajustes/preferences": {
      ...prefs, updatesWatchList: vigilados, addUpdatesWatch: espia("vigilar"), removeUpdatesWatch: espia("dejar"),
    },
    "ags/servicios/sistema/revisionActualizaciones": {
      actualizar: espia("actualizar"), buscarActualizaciones: espia("buscar"), fallo, fase,
      INSTALADOR: "/inventado/install.sh", revision,
    },
  })
  const ruta = "ags/modulos/ajustes/actualizaciones"
  comunes[`${ruta}/AvisosActualizaciones`] = await cargarTsx(`${ruta}/AvisosActualizaciones.tsx`, { dobles: comunes })
  m = await cargarTsx(`${ruta}/SeccionActualizaciones.tsx`, { dobles: comunes })
}

const botonesActualizar = (v: any) => arbol(v, true).filter((n) => n?.props && tiene(n, "account-secondary-btn"))
  .filter((b) => b.props.label === t.grupo.actualizar)

test("sin revisar solo se ofrece buscar, y buscando se bloquea", { skip: sinAgs }, () => {
  revision.poner(null)
  const v = m.default()
  anotado()
  assert.ok(textos(v).includes(t.resumen.sinRevisar))
  assert.equal(textos(v).includes(t.resumen.actualizarTodo), false)
  pulsar(boton(v, t.resumen.buscar))
  assert.deepEqual(anotado(), [["buscar"]])
  fase.poner("buscando")
  assert.ok(textos(v).includes(t.resumen.buscando))
  assert.equal(valor(boton(v, t.resumen.buscar).props.sensitive), false)
  fase.poner("reposo")
  fallo.poner("revision")
  assert.ok(textos(v).some((x) => x.includes(t.resumen.error)))
  fallo.poner(null)
  desmontar()
})

test("cada botón abre su comando: todo, sistema, AUR y el shell", { skip: sinAgs }, () => {
  revision.poner(completa())
  const v = m.default()
  anotado()
  pulsar(boton(v, t.resumen.actualizarTodo))
  assert.deepEqual(anotado(), [["actualizar", "paru -Syu"]])
  const porOrigen = botonesActualizar(v)
  assert.equal(porOrigen.length, 2, "sin cambios en el shell no hay botón del shell")
  porOrigen.forEach(pulsar)
  assert.deepEqual(anotado(), [["actualizar", "sudo pacman -Syu"], ["actualizar", "paru -Sua"]])

  revision.poner(completa({ shell: { estado: "ok", rama: "main", pendientes: 3, cambios: ["Uno", "Dos"] } }))
  assert.ok(textos(v).some((x) => x.includes("• Uno\n• Dos") && x.split("\n").length === 3), "y «1 más»")
  const esperado = "GIGISHELL_BRANCH=main bash /inventado/install.sh --actualizar"
  pulsar(boton(v, t.resumen.actualizarTodo))
  pulsar(botonesActualizar(v)[2])
  assert.deepEqual(anotado(), [["actualizar", esperado], ["actualizar", esperado]])
  desmontar()
})

test("los importantes piden confirmar con una segunda pulsación, que caduca", { skip: sinAgs }, (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] })
  revision.poner(completa())
  const v = m.default()
  anotado()
  const armar = () => pulsar(boton(v, t.prioritarias.actualizar))
  armar()
  assert.deepEqual(anotado(), [])
  c.mock.timers.tick(4000)
  assert.ok(textos(v).includes(t.prioritarias.actualizar), "caducada, vuelve a su texto")
  armar()
  pulsar(boton(v, t.prioritarias.confirmar))
  assert.deepEqual(anotado(), [["actualizar", "sudo pacman -Sy --needed nucleo"]])
  fase.poner("actualizando")
  armar()
  armar()
  assert.deepEqual(anotado(), [], "con una actualización en marcha no hace nada")
  fase.poner("reposo")
  desmontar()
})

test("al día, con un origen que falló o sin ayudante, se dice lo que hay", { skip: sinAgs }, () => {
  const vacio = { estado: "ok", paquetes: [] }
  revision.poner(completa({ sistema: vacio, aur: vacio }))
  const v = m.default()
  assert.ok(textos(v).includes(t.resumen.alDia))
  assert.equal(textos(v).includes(t.resumen.actualizarTodo), false)
  revision.poner(completa({ sistema: vacio, aur: { estado: "error", paquetes: [] } }))
  assert.ok(textos(v).includes(t.resumen.incompleto) && textos(v).includes(t.grupo.error))
  revision.poner(completa({ ayudante: "", aur: { estado: "no_disponible", paquetes: [] } }))
  assert.ok(textos(v).includes(t.grupo.noDisponible) && textos(v).includes(t.aur.tituloSinAyudante))
  revision.poner(null)
  desmontar()
})

test("avisos: interruptores, intervalo en horas y paquetes vigilados", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const horas = entrada(v, t.avisos.intervalo.placeholder)
  const guardar = (x: string) => { horas.set_text(x); horas.props.onActivate(); return [anotado(), horas.texto] }
  assert.deepEqual(guardar(" 12 "), [[["setUpdatesIntervalHours", 12]], "12"])
  for (const malo of ["0", "-3", "abc", ""]) assert.deepEqual(guardar(malo), [[], "12"], `«${malo}»`)
  horas.set_text("24")
  pulsar(boton(v, t.avisos.intervalo.guardar))
  assert.deepEqual(anotado(), [["setUpdatesIntervalHours", 24]])

  const nombre = entrada(v, t.avisos.vigilados.placeholder)
  nombre.set_text("  ")
  nombre.props.onActivate()
  nombre.set_text(" paquete-dos ")
  pulsar(boton(v, t.avisos.vigilados.anadir))
  assert.deepEqual(anotado(), [["vigilar", "paquete-dos"]])
  assert.equal(nombre.texto, "")
  pulsar(porClase(v, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["dejar", "paquete-uno"]])

  alternar(v, t.avisos.periodicas.titulo)
  assert.equal(textos(v).includes(t.avisos.intervalo.titulo), false)
  alternar(v, t.avisos.titulo)
  assert.equal(textos(v).includes(t.avisos.periodicas.titulo), false)
  assert.deepEqual(anotado(), [["setUpdatesPeriodicEnabled", false], ["setUpdatesMonitorEnabled", false]])
  desmontar()
})
