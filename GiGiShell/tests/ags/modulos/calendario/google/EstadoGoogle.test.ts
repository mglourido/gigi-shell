// El indicador de Google Calendar del panel: pulsarlo sincroniza o conecta la cuenta, y refleja en
// qué fase está la sincronización.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos, tiene, universal, widget } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, espia } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"

const sync = estado({ fase: "sin-configurar" })
let hayCuenta = true
let ahora = 10_000_000
let alCambiarCredenciales: (...a: unknown[]) => void = () => {}

let m: any
if (!sinAgs) {
  GLib.get_user_config_dir = () => "/inventado/config"
  GLib.get_monotonic_time = () => ahora * 1000
  const gtk = { Label: function (p: object) { return widget("Gtk.Label", p) }, Button: function () { return widget("button") } }
  m = await cargarTsx("ags/modulos/calendario/google/EstadoGoogle.tsx", {
    dobles: {
      "ags/gtk4": { Gtk: new Proxy(universal("Gtk"), { get: (t, p) => (p as string) in gtk ? (gtk as any)[p] : Reflect.get(t, p) }) },
      "gi://Gio": { default: {
        FileMonitorFlags: { NONE: 0 }, FileMonitorEvent: { CHANGES_DONE_HINT: 1, CREATED: 3, DELETED: 2 },
        File: { new_for_path: () => ({ monitor_file: () => ({ connect: (senal: string, fn: any) => { if (senal === "changed") alCambiarCredenciales = fn } }) }) },
      } },
      "ags/utilidades/abrirTerminal": { abrirEnTerminal: async (ruta: string) => { espia("terminal")(ruta) } },
      "ags/estado/shell": { calendarVisible: estado(false) },
      "ags/modulos/calendario/estado": { observarMutacionesLocales: () => () => {} },
      "ags/modulos/calendario/google/autenticacion": { RUTA_CREDENCIALES: "/inventado/cred.json", hayCuentaConfigurada: () => hayCuenta },
      "ags/modulos/calendario/google/sincronizacion": {
        estadoSync: sync, establecerEstadoSync: (e: any) => { espia("fase")(e.fase) },
        sincronizar: async (o: object) => { espia("sincronizar")(o) }, sincronizarTrasEdicion: async () => {},
      },
    },
  })
  const { iniciarGoogleCalendar } = await import("../../../../../ags/modulos/calendario/google/controlador.ts")
  iniciarGoogleCalendar()
}

test("con cuenta sincroniza; sin ella abre el asistente una sola vez por pulsación doble", { skip: sinAgs }, async () => {
  const boton = m.EstadoGoogle()
  anotado()
  pulsar(boton)
  assert.deepEqual(anotado(), [["sincronizar", { manual: true }]])
  hayCuenta = false
  pulsar(boton)
  pulsar(boton)
  await turno()
  await turno()
  assert.deepEqual(anotado(), [["terminal", "/inventado/config/ags/scripts/google-calendar-auth.sh"], ["fase", "sin-configurar"]])
  ahora += 3000
  pulsar(boton)
  assert.equal(anotado().length, 1)
  desmontar()
})

test("al escribirse las credenciales sincroniza; el chip refleja cada fase", { skip: sinAgs }, () => {
  const boton = m.EstadoGoogle()
  hayCuenta = true
  anotado()
  hayCuenta = false
  alCambiarCredenciales(null, null, null, 2)
  assert.deepEqual(anotado(), [["fase", "sin-configurar"]])
  hayCuenta = true
  alCambiarCredenciales(null, null, null, 3)
  assert.deepEqual(anotado(), [["sincronizar", { manual: true }]])
  const vistos = new Set<string>()
  for (const fase of ["sin-configurar", "sincronizando", "sin-conexion", "error", "ok"]) {
    sync.poner({ fase })
    vistos.add(textos(boton).join(""))
    assert.equal(tiene(boton, "aviso"), fase === "error" || fase === "sin-conexion", fase)
  }
  assert.equal(vistos.size, 5, "un icono distinto por fase")
  desmontar()
})
