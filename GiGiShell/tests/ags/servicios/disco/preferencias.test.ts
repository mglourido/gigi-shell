import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ejecutados, execAsync, ficheros, simular } from "../energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/almacenamiento.json"
// Editado a mano: cada campo roto cae a su default sin arrastrar a los demás.
ficheros.set(RUTA, JSON.stringify({
  auto: "si", intervaloHoras: -3, umbralUso: 140, retenerJournal: "mucho; rm", diasPapelera: 30,
  rutasPersonalizadas: ["/falso/casa/proyecto/tmp", "", 7],
  acciones: { papelera: true, cacheSombreadores: true, cachePaquetesTotal: true, registros: "true" },
}))
simular({ "gi://GLib": { default: GLib }, "ags": { createState }, "ags/process": { execAsync } })
const p = await import("../../../../ags/servicios/disco/preferencias.ts")
const escrito = () => JSON.parse(ficheros.get(RUTA)!)

test("cargar valida campo a campo y la autolimpieza no se enciende sola", () => {
  assert.equal(p.autoLimpieza.get(), false)
  assert.equal(p.intervaloHoras.get(), 24)
  assert.equal(p.umbralUso.get(), 0)
  assert.equal(p.retenerJournal.get(), "200M")
  assert.equal(p.diasPapelera.get(), 30)
  assert.deepEqual(p.rutasPersonalizadas.get(), ["/falso/casa/proyecto/tmp"])
  assert.deepEqual([p.accionAutomatica("papelera").get(), p.accionAutomatica("registros").get()], [true, false])
})

test("los setters rechazan lo inválido sin tocar el fichero", () => {
  const antes = ficheros.get(RUTA)
  p.setIntervaloHoras(0); p.setUmbralUso(101); p.setDiasPapelera(-1); p.setDiasDescargas(NaN)
  p.setRetenerJournal("200 megas")
  assert.equal(ficheros.get(RUTA), antes)
  p.setRetenerJournal("  1g ")
  assert.equal(escrito().retenerJournal, "1G")
})

test("lo que se escribe no puede llevar al lote una acción con contraseña o manual", () => {
  p.setAutoLimpieza(true)
  assert.equal(escrito().auto, true)
  assert.equal(escrito().acciones.papelera, true)
  assert.equal("cacheSombreadores" in escrito().acciones, false)
  assert.equal("cachePaquetesTotal" in escrito().acciones, false)
})

test("proteger una carpeta la saca de «borrar», con lo que cuelga de ella y nada más", () => {
  p.anadirRutaPersonalizada("/falso/casa/proyecto/tmp/a")
  p.anadirRutaPersonalizada("/falso/casa/proyecto-viejo")
  const revision = p.revisionLimpieza.get()
  assert.equal(p.anadirRutaProtegida(" /falso/casa/proyecto "), true)
  assert.deepEqual(escrito().rutasPersonalizadas, ["/falso/casa/proyecto-viejo"])
  assert.deepEqual(escrito().rutasProtegidas, ["/falso/casa/proyecto"])
  assert.ok(p.revisionLimpieza.get() > revision)
  assert.equal(p.anadirRutaProtegida("/falso/casa/proyecto"), false)
  assert.equal(p.anadirRutaPersonalizada("   "), false)
})

test("«Ejecutar ahora» llama al script de arranque forzando", () => {
  p.limpiarAhora()
  assert.deepEqual(ejecutados.at(-1), ["/falso/config/hypr/scripts/limpieza-arranque.sh", "--ahora"])
})

test("si el fichero se rompe con el shell abierto, el siguiente cambio no lo pisa", () => {
  const roto = '{ "rutasProtegidas": ["/falso/casa/tesis"], }'
  ficheros.set(RUTA, roto)
  p.setDiasPapelera(5)
  assert.equal(ficheros.get(RUTA), roto)
  assert.equal(p.configIlegible.get(), true)
})

test("un fichero ilegible al cargar no se sobrescribe, y corregido se relee antes de guardar", async () => {
  const roto = "[]"
  ficheros.set(RUTA, roto)
  // Otra instancia del módulo: la de arriba ya cargó.
  const q = await import("../../../../ags/servicios/disco/preferencias.ts?ilegible")
  assert.equal(q.configIlegible.get(), true)
  q.setAutoLimpieza(true)
  q.anadirRutaPersonalizada("/falso/casa/tmp")
  assert.equal(ficheros.get(RUTA), roto)

  // Corregido a mano, con BOM: en memoria hay valores por defecto, así que se relee en vez de escribir.
  ficheros.set(RUTA, '\uFEFF{"rutasProtegidas":["/falso/casa/tesis"]}')
  q.setNotificarLimpieza(false)
  assert.equal(q.configIlegible.get(), false)
  assert.deepEqual(q.rutasProtegidas.get(), ["/falso/casa/tesis"])
  q.setNotificarLimpieza(false)
  assert.deepEqual(escrito().rutasProtegidas, ["/falso/casa/tesis"])
})

test("cada casilla y cada lista se guarda, y quitar una ruta deshace lo añadido", () => {
  ficheros.set(RUTA, "{}")
  p.releerSiIlegible()
  p.setAccionAutomatica("miniaturas", true)
  assert.equal(p.accionAutomatica("miniaturas").get(), true)
  assert.equal(escrito().acciones.miniaturas, true)
  p.setAccionAutomatica("miniaturas", false)
  assert.equal(escrito().acciones.miniaturas, false)

  const antes = p.revisionLimpieza.get()
  p.setDescargasAPapelera(true)
  p.anadirRutaPersonalizada("/falso/casa/quitar")
  p.anadirRutaProtegida("/falso/casa/guardar")
  p.quitarRutaPersonalizada("/falso/casa/quitar")
  p.quitarRutaProtegida("/falso/casa/guardar")
  assert.equal(escrito().descargasAPapelera, true)
  assert.equal(escrito().rutasPersonalizadas.includes("/falso/casa/quitar"), false)
  assert.equal(escrito().rutasProtegidas.includes("/falso/casa/guardar"), false)
  assert.equal(p.revisionLimpieza.get(), antes + 5, "todo lo que cambia cuánto se libera reestima")
})

test("releer al abrir la sección solo actúa si estaba ilegible", () => {
  assert.equal(p.configIlegible.get(), false)
  assert.equal(p.releerSiIlegible(), false)
  ficheros.set(RUTA, "{mal")
  p.setNotificarLimpieza(true)
  assert.equal(p.releerSiIlegible(), false, "sigue mal")
  ficheros.set(RUTA, '{"diasDescargas":9}')
  assert.equal(p.releerSiIlegible(), true)
  assert.equal(p.diasDescargas.get(), 9)
})
