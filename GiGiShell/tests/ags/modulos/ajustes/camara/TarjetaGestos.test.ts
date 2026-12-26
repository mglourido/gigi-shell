// La tarjeta de gestos: encender el modo, cada gesto y los deslizadores guardan lo que dicen.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, textos, universal, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, espia } from "../../_dobles.ts"
import { estado } from "../_comunes.ts"

const config = estado({ swipe: true, pellizco: false, puno: false, espera: true, dobleFlotar: false, sensibilidad: 0.2, cooldown: 0.5, paso: 0.1, ganancia: 2, fps: 20 } as any)
const gtk = {
  Scale: function () { return widget("Gtk.Scale") },
  Adjustment: function (p: object) { return { ...p, value: 0 } },
}
const caja = (tipo: string) => ({ children, ...props }: any) => {
  const w = widget(tipo, props)
  for (const h of [children].flat(3)) if (h) w.append(h)
  return w
}

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/ajustes/camara/TarjetaGestos.tsx", {
    dobles: {
      "ags/gtk4": { Gtk: new Proxy(universal("Gtk"), { get: (t, p) => (p as string) in gtk ? (gtk as any)[p] : Reflect.get(t, p) }) },
      "ags/componentes/Interruptor": { default: (p: any) => widget("Interruptor", p) },
      "ags/modulos/ajustes/componentes": { EncabezadoAjuste: caja("encabezado"), TarjetaAjustes: caja("tarjeta"), TextoInformativo: caja("texto") },
      "ags/utilidades/deslizador": { conectarCambioDeslizador: (escala: any, fn: unknown) => { escala.mover = fn } },
      "ags/servicios/gestos/control": {
        configGestos: config, gestosDisponibles: estado(true), gestosOcupado: estado(false),
        alternarGestos: espia("alternar"), guardar: async (c: object) => { espia("guardar")(c) },
      },
      "ags/servicios/gestos/estado": { gestos: estado({ activo: false, motivo: "sin cámara inventada" }) },
      "ags/servicios/camara/uso": { camaraEnUso: estado(false) },
    },
  })
}

test("el interruptor general alterna y cada gesto guarda lo contrario de lo que tenía", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const [general, ...gestos] = arbol(v).filter((n) => n.tipo === "Interruptor")
  general.props.alAlternar()
  for (const g of gestos) g.props.alAlternar()
  assert.deepEqual(anotado(), [["alternar"],
    ...[{ swipe: false }, { pellizco: true }, { dobleFlotar: true }, { puno: true }, { espera: false }].map((c) => ["guardar", c])])
  assert.ok(textos(v).includes("sin cámara inventada"), "se dice por qué no arrancó")
  desmontar()
})

test("cada deslizador guarda al posar, una vez, su clave dentro del rango", { skip: sinAgs }, () => {
  const v = m.default()
  const escalas = arbol(v).filter((n) => n.tipo === "Gtk.Scale")
  assert.equal(escalas.length, 5)
  relojes.clear()
  anotado()
  for (const e of escalas) { e.mover(0); e.mover(999) }
  assert.deepEqual(anotado(), [], "nada hasta posar")
  vencer()
  assert.deepEqual(anotado().map((a) => a[1]), [{ sensibilidad: 0.45 }, { cooldown: 1 }, { paso: 0.3 }, { ganancia: 4 }, { fps: 30 }])
  escalas[0].mover(0.1)
  desmontar()
  assert.equal(relojes.size, 0)
})
