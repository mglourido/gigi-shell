// Ajustes > Seguridad: análisis en curso (cancelar), lo que quedó sin analizar, amenazas, ignorados y
// la clave de VirusTotal. El monitor y VirusTotal son dobles: no se cancela ni se analiza nada real.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, entrada, estado, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/seguridad.json" with { type: "json" }

const vivo = estado(null as any)
const historial = estado({ sinAnalizar: [], amenazas: [], ignorados: [] } as any)
const rechazada = estado(false)
const activo = estado(false)
const comprobando = estado(false)
const errorClave = estado("")
const prefs = ajustes({ avAhorroForzados: true })
let cancelacion = true
let claveValida = false

const analisis = (id: string, extra = {}) => ({
  id, ruta: `/inventado/${id}`, carpeta: false, inicio: null, total: 0, hechos: 0, tanda: null, tam: 0,
  pausa: null, actual: null, ...extra,
})
const sinAnalizar = { ruta: "/inventado/grande.iso", tam: 1000, fecha: 0, reintentos: 2, estimado: null, parcial: null, motivo: "tamano" }
const amenaza = {
  id: "a1", ruta: "/inventado/malo.bin", tam: 10, fecha: 0, antivirus: "clamav", firma: "Prueba.Firma",
  interno: null, carpeta: null, resuelta: false, ignorada: false, sha256: "abc", detectan: 0, motores: 0,
}

let cola: any, hist: any, vt: any
if (!sinAgs) {
  const RUTA = "ags/modulos/ajustes/seguridad"
  const comunes = await cargarComunes({
    "ags/servicios/seguridad/antivirus": {
      ahora: estado(100), ordenRechazada: rechazada, vivo, historial,
      cancelarAnalisis: async (id: string) => { espia("cancelar")(id); return cancelacion },
      analizar: espia("analizar"), ignorarAnalisis: espia("ignorarAnalisis"), ignorarAmenaza: espia("ignorarAmenaza"),
      atenderAmenaza: espia("atenderAmenaza"), atenderAnalisis: espia("atenderAnalisis"), verInforme: espia("informe"),
    },
    "ags/servicios/seguridad/virustotal": {
      virustotalActivo: activo, comprobandoClave: comprobando, errorClave, sincronizarVirustotal: espia("sincronizar"),
      guardarClave: async (c: string) => { espia("guardarClave")(c); return claveValida }, quitarClave: espia("quitarClave"),
    },
    "ags/servicios/seguridad/preferencias": { ...prefs },
    "ags/utilidades/iconoFichero": { iconoFichero: () => null },
  })
  const cargar = (n: string) => cargarTsx(`${RUTA}/${n}.tsx`, { dobles: comunes })
  comunes[`${RUTA}/FilaArchivo`] = await cargar("FilaArchivo")
  cola = await cargar("EnCurso")
  hist = await cargar("HistorialAntivirus")
  vt = await cargar("TarjetaVirusTotal")
}

test("en curso: sin monitor, cola vacía, ahorro y cancelar", { skip: sinAgs }, async () => {
  const v = cola.default()
  anotado()
  assert.ok(textos(v).includes(t.cola.sinMonitor))
  vivo.poner({ forzados: [], automaticos: [], totalAutomaticos: 0, pausaAutomaticos: null })
  assert.ok(textos(v).includes(t.cola.vacia) && !textos(v).includes(t.cola.sinMonitor))
  alternar(v, t.cola.ahorro.titulo)
  assert.deepEqual(anotado(), [["setAvAhorroForzados", false]])
  vivo.poner({ forzados: [analisis("uno")], automaticos: [analisis("dos")], totalAutomaticos: 4, pausaAutomaticos: null })
  assert.ok(textos(v).includes("uno") && textos(v).includes("dos") && !textos(v).includes(t.cola.vacia))
  assert.ok(textos(v).includes(t.cola.masAutomaticos.replace("{{n}}", "3")))
  const cancelar = (nombre: string) => junto(v, nombre, (n) => tiene(n, "account-secondary-btn"))
  cancelacion = false
  pulsar(cancelar("dos"))
  await turno()
  assert.equal(valor(cancelar("dos").props.sensitive), true, "si no se pudo, se puede reintentar")
  cancelacion = true
  pulsar(cancelar("uno"))
  assert.equal(valor(cancelar("uno").props.sensitive), false, "mientras se cancela no se repite")
  await turno()
  assert.deepEqual(anotado(), [["cancelar", "dos"], ["cancelar", "uno"]])
  rechazada.poner(true)
  assert.ok(textos(v).includes(t.cola.rechazado))
  rechazada.poner(false)
  vivo.poner(null)
  desmontar()
})

test("sin analizar y amenazas: analizar, ignorar, ver informe y deshacer", { skip: sinAgs }, () => {
  const v = hist.default()
  assert.ok(textos(v).includes(t.sinAnalizar.vacia) && textos(v).includes(t.amenazas.vacia))
  historial.poner({ sinAnalizar: [sinAnalizar], amenazas: [amenaza], ignorados: [] })
  anotado()
  pulsar(boton(v, t.sinAnalizar.analizar))
  vivo.poner({ forzados: [analisis("x", { ruta: sinAnalizar.ruta })], automaticos: [] })
  assert.equal(valor(boton(v, t.sinAnalizar.analizar).props.sensitive), false, "ya pedido")
  vivo.poner(null)
  pulsar(junto(v, "grande.iso", (n) => textos(n, false).includes(t.sinAnalizar.ignorar) && n.props.onClicked !== undefined))
  pulsar(boton(v, t.amenazas.informe))
  pulsar(junto(v, "malo.bin", (n) => textos(n, false).includes(t.amenazas.ignorar) && n.props.onClicked !== undefined))
  assert.deepEqual(anotado(), [["analizar", sinAnalizar], ["ignorarAnalisis", sinAnalizar], ["informe", "abc"],
    ["ignorarAmenaza", "a1"]])

  historial.poner({ sinAnalizar: [], amenazas: [{ ...amenaza, ignorada: true }], ignorados: [sinAnalizar] })
  assert.ok(textos(v).includes(t.amenazas.vacia), "la ignorada sale de la lista")
  assert.equal(textos(v).includes(t.ignorados.deshacer), false, "plegado")
  const cabecera = deTipo(v, "button").find((b) => textos(b, false).some((x) => x === t.ignorados.titulo.replace("{{n}}", "2")))
  pulsar(cabecera)
  const deshacer = (nombre: string) =>
    junto(v, nombre, (n) => textos(n, false).includes(t.ignorados.deshacer) && n.props.onClicked !== undefined)
  pulsar(deshacer("malo.bin"))
  pulsar(deshacer("grande.iso"))
  assert.deepEqual(anotado(), [["atenderAmenaza", "a1"], ["atenderAnalisis", sinAnalizar]])
  historial.poner({ sinAnalizar: [], amenazas: [], ignorados: [] })
  desmontar()
})

test("VirusTotal: guardar la clave (se borra solo si vale) y quitarla", { skip: sinAgs }, async () => {
  anotado()
  const v = vt.default()
  assert.deepEqual(anotado(), [["sincronizar"]])
  const guardar = () => boton(v, t.virustotal.guardar)
  assert.equal(valor(guardar().props.sensitive), false)
  const e = entrada(v, t.virustotal.placeholder)
  e.set_text("clave-inventada")
  assert.equal(valor(guardar().props.sensitive), true)
  pulsar(guardar())
  await turno()
  assert.equal(e.texto, "clave-inventada", "rechazada: se deja")
  claveValida = true
  e.props.onActivate()
  await turno()
  assert.equal(e.texto, "")
  assert.deepEqual(anotado(), [["guardarClave", "clave-inventada"], ["guardarClave", "clave-inventada"]])
  comprobando.poner(true)
  assert.ok(textos(v).includes(t.virustotal.comprobando))
  comprobando.poner(false)
  activo.poner(true)
  assert.ok(textos(v).includes(t.virustotal.activo))
  pulsar(boton(v, t.virustotal.quitar))
  assert.equal(anotado()[0][0], "quitarClave")
  activo.poner(false)
  desmontar()
})
