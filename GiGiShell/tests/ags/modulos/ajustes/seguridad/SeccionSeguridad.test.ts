// Ajustes > Seguridad: cada interruptor de vigilancia y de descargas llega a `security.json` (que lee
// gigishell-eventd), las herramientas lanzan su script con la ruta escrita y las firmas y la caché
// piden confirmar antes de borrar. Las preferencias son las REALES sobre un disco en memoria; scripts
// y servicios solo se anotan.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { ejecutados, ficheros } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { alternar, cargarComunes, encendido, entrada, estado, interruptor } from "../_comunes.ts"
import textosSeguridad from "../../../../../ags/textos/ajustes/seguridad.json" with { type: "json" }

const RUTA = "/falso/config/gigishell/security.json"
const t = textosSeguridad
const disco = () => JSON.parse(ficheros.get(RUTA)!)
const ocupado = estado(false)
const cacheOcupada = estado(false)
const fecha = estado(null as number | null)
const periodico = estado(null as boolean | null)

let m: any, prefs: any
if (!sinAgs) {
  GLib.file_test = (ruta: string) => ficheros.has(ruta)
  ficheros.set("/proc/meminfo", "MemTotal:       32000000 kB\n")
  const comunes = await cargarComunes({
    "ags/servicios/seguridad/clamav": {
      clamavPresent: true, clamavHelperInstalled: true, clamavPurgeDisponible: true, clamavDbEpoch: fecha,
      clamavServicioPeriodico: periodico, clamavBusy: ocupado, refreshClamavState: espia("consultarFirmas"),
      updateClamavDb: espia("actualizarFirmas"), borrarFirmasClamav: espia("borrarFirmas"),
    },
    "ags/servicios/seguridad/cacheAntivirus": { borrarCacheAntivirus: espia("borrarCache"), cacheAntivirusOcupado: cacheOcupada },
    "ags/servicios/seguridad/antivirus": { observarAntivirus: espia("observar") },
  })
  m = await cargarTsx("ags/modulos/ajustes/seguridad/SeccionSeguridad.tsx", { dobles: comunes })
  prefs = await import("../../../../../ags/servicios/seguridad/preferencias.ts")
}

test("vigilancia: cada evento tiene su interruptor y apagarlo queda en security.json", { skip: sinAgs }, () => {
  const v = m.default({ vista: "vigilancia" })
  const eventos = prefs.SECURITY_ITEMS.filter((i: any) => !["downloadScan", "sandboxLaunch"].includes(i.key))
  for (const { key, label } of eventos) {
    const antes = prefs.securityEnabled(key).get()
    alternar(v, label)
    assert.equal(disco()[key], !antes, key)
    assert.equal(encendido(interruptor(v, label)), !antes, key)
    alternar(v, label)
    assert.equal(disco()[key], antes, key)
  }
  desmontar()
})

test("descargas: pausas, enlaces, tandas, reintentos y aviso se guardan", { skip: sinAgs }, () => {
  const v = m.default({ vista: "escaneos" })
  const casos: [string, string][] = [
    ...prefs.DL_PAUSE_ITEMS.map((i: any) => [i.label, i.key]),
    [t.recursosDescargas.enlazar.titulo, "dlLinkDownloads"], [t.recursosDescargas.tandas.titulo, "avTandasZip"],
    [t.recursosDescargas.reintentos.activar.titulo, "dlRetryEnabled"],
    [t.recursosDescargas.reintentos.aviso.titulo, "dlNotifyUnscanned"],
  ]
  for (const [titulo, clave] of casos) {
    const antes = encendido(interruptor(v, titulo))
    alternar(v, titulo)
    assert.equal(disco()[clave], !antes, clave)
    alternar(v, titulo)
    assert.equal(disco()[clave], antes, clave)
  }

  const gb = entrada(v, t.recursosDescargas.limite.placeholder)
  const guardar = (x: string) => { gb.set_text(x); gb.props.onActivate(); return [disco().dlMaxScanGB, gb.texto] }
  assert.deepEqual(guardar("2,5"), [2.5, "2.5"], "admite coma decimal")
  for (const malo of ["0", "-1", "abc", ""]) assert.deepEqual(guardar(malo), [2.5, "2.5"], `«${malo}»`)
  const veces = entrada(v, t.recursosDescargas.reintentos.maximo.placeholder)
  veces.set_text(" 3 ")
  veces.props.onActivate()
  assert.equal(disco().dlMaxRetries, 3)
  veces.set_text("1,5")
  veces.props.onActivate()
  assert.equal(veces.texto, String(prefs.dlMaxRetries.get()), "lo no entero no se queda escrito")
  // El botón «guardar» de cada caja hace lo mismo que Intro.
  gb.set_text("4")
  pulsar(gb.padre.hijos.find((h: any) => h.tipo === "button"))
  veces.set_text("5")
  pulsar(veces.padre.hijos.find((h: any) => h.tipo === "button"))
  assert.deepEqual([disco().dlMaxScanGB, disco().dlMaxRetries], [4, 5])
  const automatica = prefs.clamavAutoUpdatePref.get()
  alternar(v, t.firmas.automatica.titulo)
  assert.equal(prefs.clamavAutoUpdatePref.get(), !automatica)
  desmontar()
})

test("herramientas: cada caja lanza su script con la ruta, y vacía no lanza nada", { skip: sinAgs }, () => {
  const v = m.default({ vista: "escaneos" })
  ejecutados.length = 0
  pulsar(boton(v, t.recursosDescargas.escaneoForzado.boton))
  for (const [bloque, script] of [[t.lanzamientoAislado, "run-untrusted.sh"], [t.analisisManual, "scan-file.sh"]] as const) {
    const e = entrada(v, bloque.placeholder)
    e.set_text("   ")
    pulsar(boton(v, bloque.boton))
    e.set_text(" /inventado/fichero con espacios.bin ")
    pulsar(boton(v, bloque.boton))
    assert.deepEqual(ejecutados.at(-1), [`/falso/config/hypr/scripts/${script}`, "/inventado/fichero con espacios.bin"])
    assert.equal(e.texto, "")
    e.set_text("/inventado/otro")
    e.props.onActivate()
    assert.deepEqual(ejecutados.pop(), [`/falso/config/hypr/scripts/${script}`, "/inventado/otro"], "Intro lanza lo mismo")
  }
  assert.equal(ejecutados.length, 3)
  assert.deepEqual(ejecutados[0], ["/falso/config/hypr/scripts/scan-downloads.sh"])
  desmontar()
})

test("firmas y caché: actualizar al pulsar; borrar, solo tras confirmar", { skip: sinAgs }, (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] })
  anotado()
  const v = m.default({ vista: "escaneos" })
  assert.deepEqual(anotado().map((a) => a[0]).sort(), ["consultarFirmas", "observar"])
  assert.ok(textos(v).includes(t.firmas.sinBase))
  pulsar(boton(v, t.firmas.boton))
  assert.equal(anotado()[0][0], "actualizarFirmas")
  for (const [texto, orden] of [[t.firmas.borrar, "borrarFirmas"], [t.recursosDescargas.borrarCache, "borrarCache"]] as const) {
    pulsar(boton(v, texto.boton))
    assert.deepEqual(anotado(), [], `${orden}: la primera pulsación solo arma`)
    pulsar(boton(v, texto.confirmar))
    assert.deepEqual(anotado(), [[orden]])
  }
  ocupado.poner(true)
  assert.ok(textos(v).includes(t.firmas.actualizando) && textos(v).includes(t.firmas.borrar.ocupado))
  assert.equal(valor(boton(v, t.firmas.actualizando).props.sensitive), false)
  ocupado.poner(false)
  periodico.poner(true)
  assert.ok(textos(v).includes(t.firmas.servicioPeriodico))
  periodico.poner(null)
  desmontar()
})
