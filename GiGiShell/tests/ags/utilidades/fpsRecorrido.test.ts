import { test } from "node:test"
import assert from "node:assert/strict"
import { anchoFisico, escalaDeWidget, hzDeWidget, intervaloPorPixel } from "../../../ags/utilidades/fpsRecorrido.ts"

test("recorrido: nunca por encima de los Hz ni por debajo de un paso por segundo", () => {
  assert.deepEqual([[0, 144], [30, 144], [9999, 144], [9999, 0.5]].map(([v, hz]) => intervaloPorPixel(v, hz)), [1000, 33, 7, 2000])
})

/** Un widget con o sin superficie, como los de GTK. */
function widget(o: { mhz?: number; escala?: number; entera?: number; ancho?: number } | "roto" = {}) {
  if (o === "roto") return { get_native: () => { throw new Error("desmontado") } } as any
  const superficie = o.mhz === undefined && o.escala === undefined ? null : {
    get_scale: () => o.escala ?? 0,
    get_display: () => ({ get_monitor_at_surface: () => ({ get_refresh_rate: () => o.mhz ?? 0 }) }),
  }
  return {
    get_native: () => (superficie ? { get_surface: () => superficie } : null),
    get_scale_factor: () => o.entera ?? 1,
    get_width: () => o.ancho ?? 0,
  } as any
}

test("los Hz son los del monitor del widget, y 60 si aún no se sabe", () => {
  assert.equal(hzDeWidget(widget({ mhz: 239_998 })), 239.998)
  assert.equal(hzDeWidget(widget({ mhz: 0 })), 60)
  assert.equal(hzDeWidget(widget()), 60)
  assert.equal(hzDeWidget(widget("roto")), 60)
})

test("la escala es la fraccionaria de la superficie, no la entera de GTK", () => {
  assert.equal(escalaDeWidget(widget({ escala: 1.25, entera: 2 })), 1.25)
  assert.equal(anchoFisico(widget({ escala: 1.25, entera: 2, ancho: 360 })), 450)
  assert.equal(escalaDeWidget(widget({ entera: 2 })), 2, "sin superficie, la entera")
  assert.equal(escalaDeWidget(widget("roto")), 1)
  assert.equal(anchoFisico(widget({ escala: 1.25 })), 0, "sin asignar")
})
