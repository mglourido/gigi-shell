// «Ajustes avanzados» del acento, con las reglas y el estado reales: cada color se fija y se suelta,
// cada deslizador guarda lo suyo en `acento.json` y «Restablecer» vuelve a fábrica.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, porClase, pulsar, textos, universal, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { cargarComunes, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }
import fabrica from "../../../../../ags/config/acento-parametros.json" with { type: "json" }

const av = t.apariencia.acento.avanzado
const CLAVES = Object.keys(fabrica.parametros)
const encendido = estado(true)
const extraidos = estado<string[] | null>(["#102030", "#405060", "#708090"])
const guardado: any[] = []

/** Lo justo de GTK para los controles: valor, señales y color. */
class Senales {
  senales = new Map<string, (() => unknown)[]>()
  connect(s: string, fn: () => unknown) { this.senales.set(s, [...this.senales.get(s) ?? [], fn]); return 1 }
  emitir(s: string, ...a: unknown[]) { return (this.senales.get(s) ?? []).map((fn: any) => fn(null, ...a)) }
}
class RGBA {
  red = 0; green = 0; blue = 0
  parse(hex: string) {
    [this.red, this.green, this.blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    return true
  }
}
const botones: any[] = []
const escalas: any[] = []
/** Un widget de _gtk.ts (para que salga en el árbol) con las señales del control real. */
function control(tipo: string, extra: object) {
  const senales = new Senales()
  return Object.assign(widget(tipo), extra, {
    connect: senales.connect.bind(senales), emitir: senales.emitir.bind(senales), senales: senales.senales,
  })
}
function ColorDialogButton() {
  let rgba = new RGBA()
  const b = control("color", {
    visible: true,
    get rgba() { return rgba },
    set rgba(v: RGBA) { rgba = v; this.emitir("notify::rgba") },
  })
  // Object.assign copia el valor de un getter, no el getter.
  Object.defineProperty(b, "rgba", { get: () => rgba, set: (v: RGBA) => { rgba = v; b.emitir("notify::rgba") } })
  botones.push(b)
  return b
}
function Scale(o: any) {
  const escala = control("escala", {
    adjustment: o.adjustment,
    observe_controllers: () => ({ get_n_items: () => 0 }),
    /** Lo que hace GTK al arrastrar: avisa y, si nadie devuelve `true`, pone el valor crudo. */
    arrastrar(v: number) { if (!this.emitir("change-value", 0, v).includes(true)) this.adjustment.value = v },
  })
  escalas.push(escala)
  return escala
}
class Adjustment { value = 0; lower: number; upper: number; constructor(o: any) { this.lower = o.lower; this.upper = o.upper } }

let m: any
let prefs: any
if (!sinAgs) {
  const Gtk = new Proxy(universal("Gtk"), {
    get: (o, k) => k === "ColorDialogButton" ? ColorDialogButton : k === "Scale" ? Scale
      : k === "Adjustment" ? Adjustment : k === "ColorDialog" ? class {} : Reflect.get(o, k),
  })
  const comunes = await cargarComunes({
    "ags/gtk4": { Gtk, Gdk: universal("Gdk"), Astal: universal("Astal") },
    "gi://Gdk": { default: { RGBA } },
    "ags/servicios/almacenamiento/json": {
      cargarJsonCrudo: () => null,
      saveJsonAsync: (ruta: string, datos: unknown) => { guardado.push({ ruta, datos }) },
    },
    "ags/servicios/fondos/acento": { acentosExtraidos: extraidos },
    "ags/modulos/ajustes/preferences": { acentoAdaptativoEnabled: encendido },
  })
  m = await cargarTsx("ags/modulos/ajustes/personalizacion/AcentoAvanzado.tsx", { dobles: comunes })
  prefs = await import("../../../../../ags/servicios/fondos/acentoPreferencias.ts")
}

const v = sinAgs ? null : m.default()
const ajustes = () => prefs.ajustesAcento.get()
const interruptores = () => porClase(v, "qs-toggle")
const restablecer = () => arbol(v).find((n) => n?.props?.onClicked && textos(n, false).includes(av.restablecer))
const escalaDe = (clave: string) => escalas[CLAVES.indexOf(clave)]
/** El fichero se escribe al soltar, no en cada paso. */
const alDisco = () => { vencer(); return guardado.at(-1) }

test("solo con el acento encendido, plegado, y con un control por cada color y umbral", { skip: sinAgs }, () => {
  const desplegable = arbol(v).find((n) => n?.props?.onClicked && textos(n, false).includes(av.titulo))
  const cuerpo = arbol(v).find((n) => n?.props?.spacing === 12)
  assert.equal(valor(v.props.visible), true)
  assert.equal(valor(cuerpo.props.visible), false)
  pulsar(desplegable)
  assert.equal(valor(cuerpo.props.visible), true)
  encendido.poner(false)
  assert.equal(valor(v.props.visible), false)
  encendido.poner(true)

  assert.equal(botones.length, 3)
  assert.equal(escalas.length, CLAVES.length)
  for (const clave of CLAVES) {
    assert.ok(textos(v, false).includes((av.parametros as any)[clave].titulo), `sin texto: ${clave}`)
  }
})

test("fijar un color empieza en el que se veía, se puede cambiar y soltar", { skip: sinAgs }, () => {
  for (const i of [0, 1, 2]) {
    assert.equal(botones[i].visible, false)
    pulsar(interruptores()[i])
    assert.equal(ajustes().manuales[i], extraidos.get()![i])
    assert.equal(botones[i].visible, true)
  }
  const nuevo = new RGBA()
  nuevo.parse("#ff8000")
  botones[1].rgba = nuevo
  assert.deepEqual(ajustes().manuales, ["#102030", "#ff8000", "#708090"])
  assert.deepEqual(alDisco().datos.manuales, ["#102030", "#ff8000", "#708090"])
  assert.match(guardado.at(-1).ruta, /gigishell\/acento\.json$/)

  extraidos.poner(null)
  pulsar(interruptores()[0])
  assert.deepEqual([ajustes().manuales[0], botones[0].visible], [null, false])
  pulsar(interruptores()[0])
  assert.match(ajustes().manuales[0], /^#[0-9a-f]{6}$/, "sin paleta calculada, el de fábrica")
})

test("cada deslizador cambia solo su umbral, con su paso y sus topes", { skip: sinAgs }, () => {
  prefs.restablecerAjustesAcento()
  for (const clave of CLAVES) {
    const def = (fabrica.parametros as any)[clave]
    const escala = escalaDe(clave)
    assert.deepEqual([escala.adjustment.lower, escala.adjustment.upper, escala.adjustment.value],
      [def.min, def.max, def.valor], clave)
    const antes = { ...ajustes().parametros }
    escala.arrastrar(def.min + def.paso * 2.4)
    const ahora = ajustes().parametros
    assert.deepEqual(Object.keys(ahora).filter((k) => ahora[k] !== antes[k] && k !== clave)
      .filter((k) => !k.startsWith(clave.slice(0, 3))), [], `${clave} movió otro`)
    assert.equal(escala.adjustment.value, ahora[clave], `${clave}: el deslizador enseña el valor redondeado`)
    escala.arrastrar(def.max + 1000)
    assert.ok(ajustes().parametros[clave] <= def.max, clave)
    prefs.restablecerAjustesAcento()
  }
})

test("un gesto largo escribe una vez, y «Restablecer» devuelve todo a fábrica", { skip: sinAgs }, () => {
  prefs.restablecerAjustesAcento()
  vencer()
  assert.equal(valor(restablecer().props.sensitive), false)
  guardado.length = 0
  for (const x of [1.1, 2.2, 3.3]) escalaDe("contrasteMin").arrastrar(x)
  assert.equal(guardado.length, 0)
  assert.equal(relojes.size, 1)
  assert.equal(alDisco().datos.parametros.contrasteMin, 3.3)
  assert.equal(guardado.length, 1)
  assert.ok(textos(v, false).includes("3,3"), "el número, con coma")

  assert.equal(valor(restablecer().props.sensitive), true)
  pulsar(restablecer())
  assert.equal(ajustes().parametros.contrasteMin, fabrica.parametros.contrasteMin.valor)
  assert.deepEqual(ajustes().manuales, fabrica.manuales)
  assert.equal(valor(restablecer().props.sensitive), false)
})
