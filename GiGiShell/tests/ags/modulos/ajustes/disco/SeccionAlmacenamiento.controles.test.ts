// Los botones de Ajustes > Almacenamiento, que borran cosas: cada uno pide exactamente su limpieza.
// El análisis, las limpiezas y las preferencias son dobles; no se toca el disco.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { relojes } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/almacenamiento.json" with { type: "json" }

const app = (i: number, extra = {}) => ({ nombre: `paquete-${i}`, origen: "repo", explicito: true, bytes: 10, descripcion: "d", ...extra })
const analisis = estado({ epoch: 0, discos: [] as any[], categorias: [] as any[], apps: [] as any[], compresion: false })
const analizando = estado(false)
const ocupadas = estado(new Set<string>())
const resultados = estado(new Map<string, any>())
const curso = estado(false)
const ilegible = estado(false)
const prefs = ajustes({ autoLimpieza: false, descargasAPapelera: false, notificarLimpieza: false })
const automaticas = new Map<string, any>()
const accionAutomatica = (id: string) => automaticas.get(id) ?? automaticas.set(id, estado(false)).get(id)
const retener = estado("2weeks")

let m: any, catalogo: any
if (!sinAgs) {
  catalogo = await import("../../../../../ags/servicios/disco/catalogo.ts")
  const comunes = await cargarComunes({
    "ags/modulos/ajustes/disco/usarAnalisis": {
      usarAnalisis: () => [analisis, analizando, espia("refrescar")], caducarAnalisis: espia("caducar"),
    },
    "ags/modulos/ajustes/disco/usarLimpiezas": {
      usarLimpiezas: () => ({ ocupadas, resultados, ejecutar: espia("limpiar") }),
      autolimpiezaEnCurso: curso, ejecutarAutolimpieza: espia("autolimpieza"),
    },
    "ags/servicios/disco/preferencias": {
      ...prefs, accionAutomatica, setAccionAutomatica: (id: string, v: boolean) => { espia("automatica")(id, v); accionAutomatica(id).poner(v) },
      configIlegible: ilegible, releerSiIlegible: () => false, retenerJournal: retener,
      setRetenerJournal: (v: string) => { espia("journal")(v); retener.poner("1week") },
      diasDescargas: estado(30), diasPapelera: estado(30), intervaloHoras: estado(24), umbralUso: estado(0),
      setDiasDescargas: espia("diasDescargas"), setDiasPapelera: espia("diasPapelera"),
      setIntervaloHoras: espia("intervalo"), setUmbralUso: espia("umbral"),
    },
    "ags/servicios/disco/registroLimpieza": {
      registroLimpieza: estado({ ultimaAuto: 0, ultimaManual: 0 }), releerRegistroLimpieza: () => {},
      segundosHastaAutolimpieza: () => 0, formatearDuracion: () => "1 h",
    },
    "ags/modulos/ajustes/pantalla/CampoNumerico": { default: (p: any) => widget("CampoNumerico", p), ALTO_CAMPO: 30 },
  })
  m = await cargarTsx("ags/modulos/ajustes/disco/SeccionAlmacenamiento.tsx", { dobles: comunes })
}

test("uso: reanalizar, limpiar una categoría y el catálogo de apps (buscar, filtrar, paginar)", { skip: sinAgs }, () => {
  const v = m.default({ vista: "uso" })
  anotado()
  assert.ok(textos(v).includes(t.seccion.analizando) && textos(v).includes(t.seccion.sinAnalisis))
  pulsar(boton(v, t.seccion.reanalizar))
  assert.deepEqual(anotado().map((a) => a[0]), ["refrescar"])

  const conBoton = catalogo.ACCIONES.filter((a: any) => a.id !== "cachePaquetesTotal").map((a: any) => a.id)
  const apps = [...Array.from({ length: 30 }, (_, i) => app(i)), app(99, { origen: "aur", explicito: false })]
  analisis.poner({ epoch: 1, discos: [], compresion: false, apps,
    categorias: conBoton.map((id: string) => ({ id, bytes: 100, liberable: 100, nota: "" })) })
  const botones = porClase(v, "alm-accion").filter((b) => b.tipo === "button")
  assert.ok(botones.length > 0, "hay categorías limpiables")
  for (const b of botones) {
    pulsar(b)
    const [[nombre, id]] = anotado() as [string, string][]
    assert.equal(nombre, "limpiar")
    assert.ok(textos(b, false).includes(catalogo.accion(id).boton), `el botón de ${id} limpia ${id}`)
  }

  const filas = () => porClase(v, "alm-app").map((f) => textos(f, false)[0])
  assert.equal(filas().length, 25)
  const [anterior, siguiente] = deTipo(porClase(v, "sp-paginacion")[0], "button")
  pulsar(siguiente)
  assert.equal(filas().length, 6)
  pulsar(anterior)
  assert.equal(filas().length, 25)
  pulsar(siguiente)
  const buscador = porClase(v, "alm-buscador")[0]
  buscador.text = "  PAQUETE-99 "
  buscador.props.onChanged(buscador)
  assert.deepEqual(filas(), ["paquete-99"], "buscar vuelve a la primera página")
  pulsar(porClase(v, "alm-buscador-limpiar")[0])
  assert.ok(buscador.llamadas.some(([n, a]: [string, unknown[]]) => n === "set_text" && a[0] === "") || buscador.text === "")
  buscador.text = ""
  buscador.props.onChanged(buscador)
  for (const [filtro, hay] of [[t.apps.filtros.dependencias, 1], [t.apps.filtros.aur, 1], [t.apps.filtros.explicitas, 25], [t.apps.filtros.todas, 25]] as const) {
    pulsar(boton(v, filtro))
    assert.equal(filas().length, hay, filtro)
  }
  analisis.poner({ epoch: 0, discos: [], categorias: [], apps: [], compresion: false })
  desmontar()
})

test("limpieza: cada botón pide su acción; los interruptores escriben lo suyo", { skip: sinAgs }, () => {
  relojes.clear()
  const v = m.default({ vista: "limpieza" })
  anotado()
  const manual = porClase(v, "dev-row").filter((f) => catalogo.ACCIONES.some((a: any) => textos(f, false)[0] === a.etiqueta) && deTipo(f, "button").length === 1)
  for (const a of catalogo.ACCIONES) {
    const fila = manual.find((f) => textos(f, false)[0] === a.etiqueta && textos(f, false).includes(a.boton))
    assert.ok(fila, a.id)
    pulsar(deTipo(fila, "button")[0])
    assert.deepEqual(anotado(), [["limpiar", a.id]])
  }
  alternar(v, t.auto.activar.titulo)
  alternar(v, t.auto.descargasAPapelera.titulo)
  alternar(v, t.auto.notificar.titulo)
  assert.deepEqual(anotado(), [["setAutoLimpieza", true], ["setDescargasAPapelera", true], ["setNotificarLimpieza", true]])
  for (const id of catalogo.ACCIONES_AUTOMATIZABLES) {
    alternar(v, catalogo.accion(id).etiqueta)
    assert.deepEqual(anotado(), [["automatica", id, true]])
  }
  pulsar(boton(v, t.auto.ejecutar))
  assert.equal(anotado()[0][0], "autolimpieza")
  curso.poner(true)
  assert.ok(textos(v).includes(t.estados.limpiando))
  curso.poner(false)
  const [journal] = deTipo(v, "entry")
  journal.set_text("3 semanas raras")
  journal.props.onActivate(journal)
  assert.deepEqual(anotado(), [["journal", "3 semanas raras"]])
  assert.equal(journal.get_text(), "1week", "queda lo que se aceptó")
  const confirmar = deTipo(v, "CampoNumerico").map((c) => c.props.alConfirmar)
  confirmar.forEach((f, i) => f(i + 1))
  assert.deepEqual(anotado(), [["intervalo", 1], ["umbral", 2], ["diasPapelera", 3], ["diasDescargas", 4]])
  desmontar()
  assert.equal(relojes.size, 0, "el reloj de la cabecera se para")
})
