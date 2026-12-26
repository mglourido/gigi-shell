// Ajustes > Fecha e idioma: cada selector, interruptor y botón llama a su operación del sistema con el
// valor elegido. Las operaciones (localectl, timedatectl, GeoClue) son dobles: nada cambia de verdad.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/fecha-idioma.json" with { type: "json" }

const prefs = ajustes({ timeFormat: "24h", relojBarraSegundos: false, relojQsSegundos: false })
const snapshot = estado({ locale: "es_ES.UTF-8", timezone: "Europa/Inventada", ntp: true, geoclueAvailable: true, geoclueBlocked: false })
const guardadas = estado({ autoTimezone: true, source: "auto", location: { name: "" } })
const busy = estado(false)
const busquedas: { q: string; resolver: (r: unknown[]) => void; fallar: (e: unknown) => void }[] = []

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/modulos/ajustes/preferences": prefs,
    "ags/servicios/pantalla/controls": { DisplaySelect: (p: any) => widget("DisplaySelect", p) },
    "ags/modulos/ajustes/fecha-idioma/fechaHora": {
      snapshot, prefs: guardadas, busy, refresh: espia("refrescar"),
      listLocales: async () => ["es_ES.UTF-8", "en_US.UTF-8", "xx"], listTimezones: async () => ["Europa/Inventada", "Asia/Inventada"],
      applyLocale: espia("idioma"), applyTimezone: espia("zona"), setNtp: espia("ntp"), setManualTime: espia("hora"),
      setLocationBlocked: espia("bloquear"), setLocationSource: espia("origen"), setAutoTimezone: espia("zonaAuto"),
      refreshAutoLocation: espia("ubicar"), setManualLocation: espia("ciudad"),
      searchCity: (q: string) => new Promise((resolver, fallar) => { busquedas.push({ q, resolver, fallar }) }),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/fecha-idioma/SeccionFechaIdioma.tsx", { dobles: comunes })
}

test("idioma: lista los locales con nombre y país, y aplica el elegido", { skip: sinAgs }, async () => {
  const v = m.default({ vista: "idioma" })
  await turno()
  const [selector] = deTipo(v, "DisplaySelect")
  const opciones = valor(selector.props.options) as any[]
  assert.deepEqual(opciones.map((o) => o.value), ["es_ES.UTF-8", "en_US.UTF-8", "xx"])
  assert.deepEqual(opciones.map((o) => o.active), [true, false, false])
  assert.ok(opciones[0].label.includes(t.idioma.nombres.espanol) && opciones[0].label.includes("ES"))
  assert.equal(opciones[2].label, "xx")
  anotado()
  selector.props.onSelect("en_US.UTF-8")
  assert.deepEqual(anotado(), [["idioma", "en_US.UTF-8"]])
  desmontar()
})

test("fecha: formato, segundos, NTP, zona automática, zona y hora manuales", { skip: sinAgs }, async () => {
  const v = m.default({ vista: "fecha" })
  await turno()
  anotado()
  const f = t.fechaHora
  pulsar(boton(v, f.formatoHora.opciones.doceHoras))
  alternar(v, f.segundosBarra.titulo)
  alternar(v, f.segundosQs.titulo)
  alternar(v, f.ntp.titulo)
  alternar(v, f.zonaAutomatica.titulo)
  assert.deepEqual(anotado(), [["setTimeFormat", "12h"], ["setRelojBarraSegundos", true], ["setRelojQsSegundos", true],
    ["ntp", false], ["zonaAuto", false]])
  assert.equal(deTipo(v, "DisplaySelect").length, 0, "con zona automática no se elige zona")
  assert.equal(textos(v).includes(f.horaManual.titulo), false, "con NTP no se pone la hora a mano")

  guardadas.poner({ ...guardadas(), autoTimezone: false })
  snapshot.poner({ ...snapshot(), ntp: false })
  deTipo(v, "DisplaySelect")[0].props.onSelect("Asia/Inventada")
  const campo = entrada(v, f.horaManual.placeholder)
  campo.set_text("07:30")
  campo.props.onActivate()
  pulsar(boton(v, f.horaManual.aplicar))
  assert.deepEqual(anotado(), [["zona", "Asia/Inventada"], ["hora", "07:30"], ["hora", "07:30"]])
  snapshot.poner({ ...snapshot(), ntp: true })
  guardadas.poner({ ...guardadas(), autoTimezone: true })
  desmontar()
})

test("ubicación: permiso, origen, actualizar y buscar ciudad sin que una respuesta vieja pise", { skip: sinAgs }, async () => {
  const v = m.default({ vista: "ubicacion" })
  anotado()
  const u = t.ubicacion
  alternar(v, u.permiso.titulo)
  pulsar(boton(v, u.origen.opciones.manual))
  pulsar(boton(v, u.actual.actualizar))
  assert.deepEqual(anotado(), [["bloquear", true], ["origen", "manual"], ["ubicar"]])
  busy.poner(true)
  assert.ok(textos(v).includes(u.actual.actualizando))
  busy.poner(false)

  guardadas.poner({ ...guardadas(), source: "manual" })
  const campo = entrada(v, u.busqueda.placeholder)
  const buscar = (q: string) => { campo.set_text(q); pulsar(boton(v, u.busqueda.boton)) }
  const resultados = () => porClase(v, "dl-city-result")
  buscar("alf")
  buscar("alfa")
  busquedas[1].resolver([{ name: "Alfaville" }])
  await turno()
  busquedas[0].resolver([{ name: "Vieja" }])
  await turno()
  assert.deepEqual(resultados().map((r) => textos(r, false)[0]), ["Alfaville"])
  pulsar(resultados()[0])
  assert.deepEqual(anotado(), [["ciudad", { name: "Alfaville" }]])
  assert.equal(resultados().length, 0)
  buscar("beta")
  busquedas.at(-1)!.fallar(new Error("sin red"))
  await turno()
  assert.equal(resultados().length, 0)
  buscar("  ")
  assert.equal(busquedas.length, 3, "vacío no busca")
  campo.set_text("gamma")
  campo.props.onActivate()
  assert.equal(busquedas.at(-1)!.q, "gamma", "Intro también busca")

  snapshot.poner({ ...snapshot(), geoclueBlocked: true })
  assert.ok(textos(v).includes(u.bloqueada))
  assert.equal(valor(porClase(v, "dl-city-result")[0]?.props.sensitive ?? false), false)
  snapshot.poner({ ...snapshot(), geoclueBlocked: false })
  guardadas.poner({ ...guardadas(), source: "auto" })
  desmontar()
})
