// Ajustes > Orion y Portapapeles: abrir Orion, sus interruptores, las tres listas editables
// (notificaciones, carpetas ejecutables y comandos por extensión) y la limpieza del portapapeles,
// que aquí solo se anota: nunca se ejecuta.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { ejecutados } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }

const o = t.orion
const prefs = ajustes({
  orionEnabled: true, orionAppsDefault: false, orionRecordarUltimaSeccion: false,
  clipboardHistoryEnabled: false, limpiezaPortapapelesAlIniciar: false,
})
const apps = estado(["correo"] as string[])
const rutas = estado(["~/juegos"] as string[])
const comandos = estado([{ ext: "py", comando: "python3", terminal: true }] as any[])
const avisos = estado([] as any[])
const carpetas = new Set(["/inicio/ana/existe"])
let ventanaOrion: unknown = {}

let m: any
if (!sinAgs) {
  const RUTA = "ags/modulos/ajustes/personalizacion"
  const comunes = await cargarComunes({
    "gi://GLib": { default: {
      get_user_config_dir: () => "/inicio/ana/.config", get_home_dir: () => "/inicio/ana", getenv: () => null,
      file_test: (r: string) => carpetas.has(r), FileTest: { IS_DIR: 1 },
    } },
    "ags/gtk4/app": { default: { get_window: () => ventanaOrion } },
    "ags/modulos/ajustes/preferences": {
      ...prefs, orionNotisApps: apps, orionRutasEjecutables: rutas, orionComandosArchivo: comandos,
      addOrionNotisApp: espia("anadirApp"), removeOrionNotisApp: espia("quitarApp"),
      addOrionRutaEjecutables: espia("anadirRuta", (r: string) => r.startsWith("~") || r.startsWith("/")),
      removeOrionRutaEjecutables: espia("quitarRuta"),
      setOrionComandoArchivo: espia("guardarComando", (e: string, c: string) => e !== "" && c !== ""),
      removeOrionComandoArchivo: espia("quitarComando"),
    },
    "ags/modulos/notificaciones/store": { notifications: avisos },
    "ags/estado/shell": { setSettingsPanelVisible: espia("panel") },
    "ags/modulos/orion/state": { showPanel: espia("abrirOrion") },
  })
  for (const n of ["LimpiezaPortapapeles", "AppsNotificacionesOrion", "CarpetasEjecutablesOrion", "ComandosArchivoOrion"]) {
    comunes[`${RUTA}/${n}`] = await cargarTsx(`${RUTA}/${n}.tsx`, { dobles: comunes })
  }
  m = await cargarTsx(`${RUTA}/SeccionFuncionesShell.tsx`, { dobles: comunes })
}

const quitar = (v: any, nombre: string) => {
  const fila = porClase(v, "sp-rule-row").find((f) => textos(f, false).includes(nombre))!
  pulsar(porClase(fila, "sp-rule-del").at(-1))
}

test("cerrar Ajustes y abrir Orion; el botón desaparece si Orion está apagado", { skip: sinAgs }, () => {
  const v = m.default({ vista: "orion" })
  anotado()
  pulsar(boton(v, o.abrir.boton))
  assert.deepEqual(anotado(), [["panel", false], ["abrirOrion"]])
  prefs.orionEnabled.poner(false)
  assert.equal(textos(v).includes(o.abrir.titulo), false)
  assert.equal(textos(v).includes(o.paginaInicial.titulo), false)
  prefs.orionEnabled.poner(true)
  desmontar()
})

test("los interruptores de Orion y del portapapeles escriben su ajuste", { skip: sinAgs }, () => {
  const casos: [string, string, string][] = [
    ["orion", o.menu.titulo, "setOrionEnabled"],
    ["orion", o.paginaInicial.titulo, "setOrionAppsDefault"],
    ["orion", o.ultimaSeccion.titulo, "setOrionRecordarUltimaSeccion"],
    ["portapapeles", t.portapapeles.titulo, "setClipboardHistoryEnabled"],
    ["portapapeles", t.portapapeles.limpiezaAutomatica.titulo, "setLimpiezaPortapapelesAlIniciar"],
  ]
  for (const [vista, titulo, poner] of casos) {
    prefs.orionEnabled.poner(true)
    const v = m.default({ vista })
    anotado()
    alternar(v, titulo)
    assert.equal(anotado()[0][0], poner, titulo)
    desmontar()
  }
  prefs.orionEnabled.poner(true)
})

test("«Borrar ahora» lanza el script de limpieza y nada más", { skip: sinAgs }, () => {
  const v = m.default({ vista: "portapapeles" })
  ejecutados.length = 0
  pulsar(boton(v, t.portapapeles.limpiezaManual.boton))
  assert.deepEqual(ejecutados, [["/inicio/ana/.config/hypr/scripts/limpiar-portapapeles.sh", "limpiar"]])
  desmontar()
})

test("apps cuyas notificaciones salen en Orion: añadir, sugerencias y quitar", { skip: sinAgs }, () => {
  const v = m.default({ vista: "orion" })
  anotado()
  avisos.poner([
    { appName: "Zeta" }, { appName: "Correo Fácil" }, { appName: " Alfa " }, { appName: "Alfa" },
    { appName: "Sistema", source: "system" }, { appName: "" }, { appName: "B" }, { appName: "C" }, { appName: "D" },
  ])
  const sugeridas = () => porClase(v, "orion-notis-sugerencia").map((s) => textos(s, false)[0])
  assert.deepEqual(sugeridas(), ["+ Alfa", "+ B", "+ C", "+ D"], "sin las ya puestas, sin repetir y cuatro como mucho")
  pulsar(porClase(v, "orion-notis-sugerencia")[0])
  assert.deepEqual(anotado(), [["anadirApp", "Alfa"]])
  const e = entrada(v, o.notificaciones.placeholder)
  e.set_text("  Chat ")
  e.props.onActivate()
  e.props.onActivate()
  assert.deepEqual(anotado(), [["anadirApp", "Chat"]])
  e.set_text("Mensajes")
  pulsar(e.padre.hijos.at(-1))
  assert.deepEqual(anotado(), [["anadirApp", "Mensajes"]])
  quitar(v, "correo")
  assert.deepEqual(anotado(), [["quitarApp", "correo"]])
  avisos.poner([])
  desmontar()
})

test("carpetas ejecutables: avisa de una ruta inválida o que no existe", { skip: sinAgs }, () => {
  const v = m.default({ vista: "orion" })
  anotado()
  const e = entrada(v, o.ejecutables.placeholder)
  const anadir = (texto: string) => { e.set_text(texto); e.props.onActivate(); return anotado() }
  assert.deepEqual(anadir("  "), [])
  assert.deepEqual(anadir("relativa"), [["anadirRuta", "relativa"]])
  assert.ok(textos(v).includes(o.ejecutables.invalida))
  assert.equal(e.texto, "relativa", "se deja para corregirla")
  anadir("~/existe")
  assert.ok(!textos(v).includes(o.ejecutables.invalida) && !textos(v).includes(o.ejecutables.noExiste))
  assert.equal(e.texto, "")
  anadir("~/no-esta")
  assert.ok(textos(v).includes(o.ejecutables.noExiste))
  e.set_text("~/existe")
  pulsar(e.padre.hijos.at(-1))
  assert.deepEqual(anotado(), [["anadirRuta", "~/existe"]], "el botón hace lo mismo que Intro")
  quitar(v, "~/juegos")
  assert.deepEqual(anotado(), [["quitarRuta", "~/juegos"]])
  desmontar()
})

test("comandos por extensión: guardar, rechazar, editar y quitar", { skip: sinAgs }, () => {
  const v = m.default({ vista: "orion" })
  anotado()
  const ext = entrada(v, o.comandos.placeholderExt)
  const orden = entrada(v, o.comandos.placeholderComando)
  const casilla = deTipo(v, "Gtk.CheckButton")[0]
  casilla.activa = false
  casilla.get_active = () => casilla.activa
  casilla.set_active = (a: boolean) => { casilla.activa = a }
  let foco = 0
  orden.grab_focus = () => { foco++ }
  ext.props.onActivate()
  assert.equal(foco, 1, "Intro en la extensión pasa al comando")

  orden.props.onActivate()
  assert.deepEqual(anotado(), [["guardarComando", "", "", false]])
  assert.ok(textos(v).includes(o.comandos.invalida))

  ext.set_text("sh")
  orden.set_text("bash")
  casilla.set_active(true)
  pulsar(boton(v, o.comandos.guardar))
  assert.deepEqual(anotado(), [["guardarComando", "sh", "bash", true]])
  assert.deepEqual([ext.texto, orden.texto, casilla.activa], ["", "", false])
  assert.ok(!textos(v).includes(o.comandos.invalida))

  const fila = porClase(v, "sp-rule-row").find((f) => textos(f, false).includes(".py"))!
  pulsar(porClase(fila, "sp-rule-del")[0])
  assert.deepEqual([ext.texto, orden.texto, casilla.activa], ["py", "python3", true])
  assert.deepEqual(anotado(), [])
  quitar(v, ".py")
  assert.deepEqual(anotado(), [["quitarComando", "py"]])
  desmontar()
})
