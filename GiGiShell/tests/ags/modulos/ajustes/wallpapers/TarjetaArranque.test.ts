// Ajustes > Wallpapers > «Al iniciar sesión»: la espera del fondo y el botón que pide medirla. Lo que
// se enseña como «automática» tiene que ser lo que hace `wallpaper.sh`.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { componenteVacio, pulsar, textos, universal, valor, limpiezas } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { cargarComunes, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/wallpapers.json" with { type: "json" }

const leer = (r: string) => readFileSync(new URL(`../../../../../${r}`, import.meta.url), "utf8")
const prefs = leer("ags/modulos/ajustes/estado/preferencias.ts")
const sh = leer("hypr/scripts/wallpaper.sh")
const numero = (texto: string, re: RegExp) => Number(texto.match(re)![1])
const AUTO = numero(prefs, /ESPERA_ARRANQUE_AUTO = ([\d.]+)/)
const MAX = numero(prefs, /ESPERA_ARRANQUE_MAX = ([\d.]+)/)

const espera = estado<number | null>(null)
const medir = estado(false)
let conectores: (string | null)[] = []
/** El SpinButton: guarda el valor y avisa al cambiar, como el de GTK. */
const campo: any = {
  valor: 0, oyentes: new Map<number, () => void>(), rango: [] as number[],
  set_value(v: number) { if (v !== this.valor) { this.valor = v; for (const fn of this.oyentes.values()) fn() } },
  get_value() { return this.valor },
  set_digits() {}, set_valign() {}, set_css_classes() {},
  connect(_: string, fn: () => void) { this.oyentes.set(1, fn); return 1 },
  disconnect(id: number) { this.oyentes.delete(id) },
}

let m: any
if (!sinAgs) {
  const base = universal("Gtk")
  const Gtk = new Proxy(base, {
    get: (o, k) => k === "SpinButton"
      ? { new_with_range: (min: number, max: number, paso: number) => { campo.rango = [min, max, paso]; return campo } }
      : Reflect.get(o, k),
  })
  const comunes = await cargarComunes({
    "ags/gtk4": { Gtk, Gdk: universal("Gdk"), Astal: universal("Astal") },
    "ags/gtk4/app": { default: { get_monitors: () => conectores.map((c) => ({ get_connector: () => c })) } },
    "ags/modulos/ajustes/preferences": {
      ESPERA_ARRANQUE_AUTO: AUTO, ESPERA_ARRANQUE_MAX: MAX, esperaArranqueFondo: espera, medirEsperaArranque: medir,
      setEsperaArranqueFondo: (v: number | null) => { espia("setEspera")(v); espera.poner(v) },
      setMedirEsperaArranque: (v: boolean) => { espia("setMedir")(v); medir.poner(v) },
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/wallpapers/TarjetaArranque.tsx", { dobles: comunes })
}

test("«automática» enseña lo mismo que esperaría wallpaper.sh", { skip: sinAgs }, () => {
  assert.equal(numero(sh, /ESPERA_AUTO_MS=(\d+)/), Math.round(AUTO * 1000))
  const internos = new RegExp(sh.match(/grep -qvE '([^']+)'/)![1])
  for (const lista of [["eDP-1"], ["LVDS-1"], ["DSI-1"], ["DP-1"], ["eDP-1", "HDMI-A-1"], ["eDP-1", "DP-3"]]) {
    conectores = lista
    espera.poner(null)
    m.default()
    const externa = lista.some((c) => !internos.test(`: ${c}: 1920x1080`))
    assert.equal(campo.get_value(), externa ? AUTO : 0, lista.join(" + "))
    desmontar()
  }
})

test("tocar el campo fija la espera; «Automática» la suelta", { skip: sinAgs }, () => {
  conectores = ["DP-1"]
  espera.poner(null)
  anotado()
  const v = m.default()
  assert.deepEqual(campo.rango, [0, MAX, 0.1])
  const automatica = boton(v, t.arranque.automatica)
  assert.equal(valor(automatica.props.visible), false)
  assert.deepEqual(anotado(), [], "pintar el valor no lo guarda")

  campo.set_value(4.5)
  assert.deepEqual(anotado(), [["setEspera", 4.5]])
  assert.equal(valor(automatica.props.visible), true)
  assert.ok(textos(v).some((x) => x.includes("4,5")), textos(v).join(" | "))

  espera.poner(1)
  assert.equal(campo.get_value(), 1, "un cambio de fuera se refleja")
  assert.deepEqual(anotado(), [], "sin volver a guardarlo")

  pulsar(automatica)
  assert.deepEqual(anotado(), [["setEspera", null]])
  assert.equal(campo.get_value(), AUTO)

  desmontar()
  assert.equal(limpiezas.length + campo.oyentes.size, 0, "al cerrar Ajustes no queda nada escuchando")
})

test("medir en el próximo inicio se pide y se cancela con el mismo botón", { skip: sinAgs }, () => {
  medir.poner(false)
  const v = m.default()
  anotado()
  pulsar(boton(v, t.arranque.medirBoton))
  assert.ok(textos(v).includes(t.arranque.medirPendiente))
  pulsar(boton(v, t.arranque.cancelar))
  assert.ok(textos(v).includes(t.arranque.medirInfo))
  assert.deepEqual(anotado(), [["setMedir", true], ["setMedir", false]])
  desmontar()
})
