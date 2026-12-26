// Ajustes > Suspensión de pantalla: cada interruptor y cada − / + guardan la configuración completa;
// preparar y quitar la hibernación; y lo que se explica según haya hibernación o no.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { alternar, cargarComunes, junto } from "../_comunes.ts"

const estado = <T>(inicial: T) => { const [leer, poner] = createState(inicial); return Object.assign(leer, { poner }) }
const activable = estado(true)
const motivo = estado("Sin swap")
const guardado: any[] = []

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/pantalla/inactividadAhorro": {
      leerInactividadGeneral: () => ({
        dpms: { timeout: 300, enabled: true }, lock: { timeout: 600, enabled: true },
        suspend: { timeout: 20, enabled: false }, bloqueoAlSuspender: true,
      }),
      guardarInactividadGeneral: (...a: unknown[]) => { guardado.push(a) },
    },
    "ags/servicios/energia/hibernacion": {
      comprobarHibernacion: espia("comprobar"), hibernacionActivable: activable, hibernacionMotivo: motivo,
      leerHibernacion: () => ({ totalSeconds: 7200, enabled: false }),
      planificar: (h: any, s: any) => s.enabled ? { modo: "retardo", retardo: h.totalSeconds - s.timeout } : { modo: "directa" },
      prepararHibernacion: espia("preparar"), quitarHibernacion: espia("quitar"),
    },
  })
  const ruta = "ags/modulos/ajustes/pantalla"
  const Fila = await cargarTsx(`${ruta}/FilaInactividad.tsx`, { dobles: comunes })
  m = await cargarTsx(`${ruta}/Inactividad.tsx`, { dobles: { ...comunes, [`${ruta}/FilaInactividad`]: Fila } })
}

const ultimo = () => guardado.at(-1)!
const paso = (v: any, titulo: string, signo: "−" | "+") =>
  pulsar(junto(v, titulo, (n) => n.props.onClicked !== undefined && textos(n, false).includes(signo)))

test("los tiempos se leen en minutos, con un mínimo de 1", { skip: sinAgs }, () => {
  const v = m.default()
  assert.deepEqual(textos(v).filter((t) => / min$/.test(t)), ["5 min", "10 min"])
  assert.ok(textos(v).includes("Nunca"), "la suspensión apagada dice «Nunca»")
  desmontar()
})

test("− y + cambian el tiempo de su fila y guardan todo, sin bajar de 1 min", { skip: sinAgs }, () => {
  const v = m.default()
  guardado.length = 0
  paso(v, "Apagar pantalla", "+")
  assert.deepEqual(ultimo(), [{
    dpms: { timeout: 360, enabled: true }, lock: { timeout: 600, enabled: true }, suspend: { timeout: 60, enabled: false },
  }, true, { enabled: false, totalSeconds: 7200 }])
  paso(v, "Bloquear", "−")
  assert.equal(ultimo()[0].lock.timeout, 540)
  alternar(v, "Suspender")
  paso(v, "Suspender", "−")
  assert.deepEqual(ultimo()[0].suspend, { timeout: 60, enabled: true })
  paso(v, "Hibernar", "+")
  assert.equal(ultimo()[2].totalSeconds, 7260)
  assert.equal(guardado.length, 5)
  desmontar()
})

test("cada interruptor enciende y apaga su acción", { skip: sinAgs }, () => {
  const v = m.default()
  guardado.length = 0
  alternar(v, "Apagar pantalla")
  assert.equal(ultimo()[0].dpms.enabled, false)
  alternar(v, "Bloquear")
  assert.equal(ultimo()[0].lock.enabled, false)
  alternar(v, "Hibernar")
  assert.equal(ultimo()[2].enabled, true)
  alternar(v, /Bloquear al suspender/)
  assert.equal(ultimo()[1], false)
  desmontar()
})

test("la explicación de la hibernación sigue al plan, y sin ella se ofrece prepararla", { skip: sinAgs }, () => {
  const v = m.default()
  const lee = () => textos(v).join("\n")
  assert.match(lee(), /Tiempo total sin actividad/)
  alternar(v, "Hibernar")
  assert.match(lee(), /Hibernará directamente/)
  alternar(v, "Suspender")
  assert.match(lee(), /Se suspenderá a los 1 min.*hibernar 119 min después/)
  anotado()
  const visibleBoton = (texto: RegExp) => arbol(v, true).some((n) => valor(n?.props?.label)?.toString().match(texto))
  assert.equal(visibleBoton(/Preparar hibernación/), false)
  pulsar(boton(v, /Quitar hibernación/))
  activable.poner(false)
  assert.match(lee(), /Sin swap/)
  assert.ok(textos(v).includes("No disponible"))
  assert.equal(visibleBoton(/Preparar hibernación/), true)
  assert.equal(visibleBoton(/Quitar hibernación/), false)
  pulsar(boton(v, /Preparar hibernación/))
  assert.deepEqual(anotado().map((a) => a[0]), ["quitar", "preparar"])
  activable.poner(true)
  desmontar()
})
