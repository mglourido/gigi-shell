// La mascota esquiva los paneles de la barra. Las medidas están copiadas de cada panel a
// `paneles.ts`: si uno cambia de ancho o de animación, aquí se ve.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  ANCHO_CALENDARIO, ANCHO_NOTIFICACIONES, ANCHO_QUICK_SETTINGS, empujeDesdeDerecha, empujeDesdeIzquierda,
  franjaQuickSettings, margenConQuickSettings, seSubeAQuickSettings,
} from "../../../../../ags/modulos/mascotas/estado/paneles.ts"

const fuente = (r: string) => readFileSync(new URL(`../../../../../ags/${r}`, import.meta.url), "utf8")

test("las medidas copiadas siguen siendo las de cada panel", () => {
  const de = (ruta: string, re: RegExp) => Number(re.exec(fuente(ruta))?.[1])
  const qs = "modulos/ajustes-rapidos/QuickSettings.tsx"
  assert.equal(de(qs, /const PANEL_TOTAL_WIDTH = (\d+)/), ANCHO_QUICK_SETTINGS)
  assert.equal(de("modulos/notificaciones/NotificationPanel.tsx", /const PANEL_TOTAL_WIDTH = (\d+)/), ANCHO_NOTIFICACIONES)
  assert.equal(de("modulos/calendario/PanelCalendario.tsx", /widthRequest=\{(\d+)\}/), ANCHO_CALENDARIO)

  const paneles = fuente("modulos/mascotas/estado/paneles.ts")
  assert.equal(de("estilos/_ajustes-rapidos.scss", /qs-panel-slide-in (\d+)ms/), Number(/ENTRADA_QS_MS = (\d+)/.exec(paneles)![1]))
  assert.equal(de(qs, /qs-panel-slide-out-dynamic (\d+)ms/), Number(/SALIDA_QS_MS = (\d+)/.exec(paneles)![1]))
  assert.equal(1 + de(qs, /PANEL_EXIT_CLEARANCE_RATIO = ([\d.]+)/), Number(/RECORRIDO_SALIDA_QS = ([\d.]+)/.exec(paneles)![1]))
})

test("sigue el borde de Quick Settings por tiempo y termina en su sitio", () => {
  const entrada = { tipo: "entrada", alto: 400, inicioUs: 0 } as const
  const salida = { tipo: "salida", alto: 400, inicioUs: 0 } as const
  const margen = (m: any, us: number, desde = 30) => margenConQuickSettings(m, desde, 30, 38, us)
  assert.deepEqual(margen(entrada, 0), { margen: 30, terminado: false })
  assert.deepEqual(margen(entrada, 280_000), { margen: 437, terminado: true })
  let anterior = 437
  for (let us = 0; us < 220_000; us += 20_000) {
    const r = margen(salida, us, 437)
    assert.ok(r.margen <= anterior && r.margen >= 30 && !r.terminado)
    anterior = r.margen
  }
  assert.deepEqual(margen(salida, 220_000, 437), { margen: 30, terminado: true })
  assert.deepEqual(margen(null, 5), { margen: 30, terminado: true })
  assert.equal(margen(entrada, -5000).margen, 30)
})

test("solo se sube a Quick Settings si el panel le tapa medio cuerpo", () => {
  assert.equal(seSubeAQuickSettings(0, 40, 1000), false)
  assert.equal(seSubeAQuickSettings(629, 40, 1000), false)
  assert.equal(seSubeAQuickSettings(630, 40, 1000), true)
  assert.equal(seSubeAQuickSettings(900, 40, 1000), true)
})

test("un panel solo empuja si la tapa, y la franja nunca es negativa", () => {
  assert.equal(empujeDesdeDerecha(100, 40, 1000, 350).empuje, null)
  assert.deepEqual(empujeDesdeDerecha(900, 40, 1000, 350), { empuje: { x: 604, direccion: -1 }, limiteDerecho: 604 })
  assert.equal(empujeDesdeDerecha(10, 40, 300, 350).limiteDerecho, 0)
  assert.deepEqual(empujeDesdeIzquierda(5, 1000, 428).empuje, { x: 434, direccion: 1 })
  assert.equal(empujeDesdeIzquierda(500, 1000, 428).empuje, null)
  const f = franjaQuickSettings(40, 200)
  assert.ok(f.maxX >= f.minX)
})
