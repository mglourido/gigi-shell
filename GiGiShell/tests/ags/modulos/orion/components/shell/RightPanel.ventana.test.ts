// Fichas de ventana, de carpeta y de fichero del panel derecho, con las órdenes reales a Hyprland.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, emitir, widget } from "../../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../../_tsx.ts"
import { ejecutados } from "../../../../servicios/energia/_falsos.ts"
import { gtkUtilsDoble, leido, todos } from "../../_orion.ts"

const [rightPanelApp, ponerApp] = createState(null as any)
const [orionVisible] = createState(true)
const hecho: unknown[][] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }
let modo = 0
let permisos = { renombrar: true, papelera: true }
GLib.file_test = () => false

let panel: any
if (!sinAgs) {
  const m = await cargarTsx("ags/modulos/orion/components/shell/RightPanel.tsx", {
    dobles: {
      "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => [{ address: "a1", fullscreen: modo }] }) } },
      "ags/servicios/escritorios/escritorioEnfocado": { idEscritorioEnfocado: () => 3 },
      "ags/modulos/orion/state": {
        rightPanelApp, rightPanelVisible: createState(true)[0], orionVisible,
        hidePanel: apunta("cerrarOrion"), hideRightPanel: apunta("cerrarFicha"),
        suspenderPanel: () => false, reanudarPanel: () => {}, descartarSuspension: () => {},
      },
      "ags/modulos/orion/data/favorites": { favorites: createState([])[0], isFavorite: () => false },
      "ags/modulos/orion/data/appResolver": {},
      "ags/modulos/orion/data/historial": {},
      "ags/servicios/aplicaciones/invalidacionCatalogo": {},
      "ags/modulos/orion/data/uninstall": {},
      "ags/modulos/orion/data/ejecutables": {
        lanzarComoRoot: apunta("root"), comandoDe: (r: string) => `'${r}'`, execDeApp: (e: string) => e,
        mostrarUbicacionFicha: apunta("ubicacion"), ubicacionDeApp: () => "", seEjecuta: (r: string) => r.endsWith(".sh"),
      },
      "ags/modulos/orion/data/rutas": {
        abrirEnExplorador: apunta("explorador"), entrarEnCarpeta: apunta("entrar"), permisosDe: () => permisos,
      },
      "ags/modulos/orion/components/shell/accionesRuta": {
        renombrarDesdeOrion: apunta("renombrar"), borrarDesdeOrion: apunta("papelera"),
      },
      "ags/modulos/orion/components/shared/gtkUtils": gtkUtilsDoble,
      "ags/modulos/orion/components/shared/tarjetaApp": { crearIconoApp: () => widget("icono") },
    },
  })
  panel = m.default({ navegacion: { establecerAcciones: () => {}, seleccionarAccion: () => {} } })
}

const botones = () => todos(panel, "rp-action")
const nombres = () => botones().map((b) => leido(b)[0])
function pulsarAccion(nombre: string) {
  const boton = botones().find((b) => leido(b)[0] === nombre)
  assert.ok(boton, `no está «${nombre}»: ${nombres()}`)
  hecho.length = 0; ejecutados.length = 0
  emitir(boton, "clicked")
}
const ventana = (titulo: string) => ({
  appId: "ventana:0xa1", name: "Editor", iconName: "editor", execRaw: "", execName: "editor", launch: () => {},
  ventana: { direccion: "a1", titulo, escritorio: "2" },
})
const foco = "dispatch hl.dsp.focus({window='address:0xa1'})"

test("ficha de ventana: cada acción manda su orden a Hyprland", { skip: sinAgs }, () => {
  ponerApp(ventana("notas"))
  assert.ok(leido(panel).includes("VENTANA · ESCRITORIO 2") && leido(panel).includes("notas"))
  const casos: [string, string[], string[]][] = [
    ["Ir a la ventana", ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xa1'})"], ["cerrarOrion"]],
    ["Traer aquí", ["hyprctl", "--batch", `dispatch hl.dsp.window.move({workspace=3, window='address:0xa1'}) ; ${foco}`], ["cerrarOrion"]],
    ["Pantalla completa", ["hyprctl", "--batch", `dispatch hl.dsp.window.fullscreen({mode='fullscreen', action='toggle', window='address:0xa1'}) ; ${foco}`], ["cerrarOrion"]],
    ["Maximizar", ["hyprctl", "--batch", `dispatch hl.dsp.window.fullscreen({mode='maximized', action='toggle', window='address:0xa1'}) ; ${foco}`], ["cerrarOrion"]],
    // Cerrar la ventana deja Orion abierto: solo se quita la ficha.
    ["Cerrar ventana", ["hyprctl", "dispatch", "hl.dsp.window.close({window='address:0xa1'})"], ["cerrarFicha"]],
  ]
  for (const [accion, orden, efecto] of casos) {
    pulsarAccion(accion)
    assert.deepEqual(ejecutados, [orden], accion)
    assert.deepEqual(hecho.map(([n]) => n), efecto, accion)
  }
})

test("volver a abrir la ficha de una ventana enseña su estado y título de ahora", { skip: sinAgs }, () => {
  modo = 0
  ponerApp(null); ponerApp(ventana("antes"))
  assert.ok(nombres().includes("Maximizar") && nombres().includes("Pantalla completa"))
  modo = 1
  ponerApp(ventana("después"))
  assert.ok(nombres().includes("Restaurar tamaño"), nombres().join())
  assert.ok(leido(panel).includes("después") && !leido(panel).includes("antes"))
  modo = 2
  ponerApp(ventana("después"))
  assert.ok(nombres().includes("Salir de pantalla completa"), nombres().join())
})

const carpeta = (ruta: string, actual = false) => ({
  appId: `ruta:${ruta}`, name: "docs", iconName: "folder", execRaw: "", execName: "", launch: () => {},
  rutaCarpeta: ruta, carpetaActual: actual,
})

test("ficha de carpeta: abrir entra, el explorador cierra Orion y renombrar/papelera según permisos", { skip: sinAgs }, () => {
  ponerApp(carpeta("/falso/docs"))
  assert.deepEqual(nombres(), ["Abrir", "Abrir en el explorador", "Renombrar", "Mover a la papelera"])
  pulsarAccion("Abrir")
  assert.deepEqual(hecho, [["entrar", "/falso/docs"]])
  pulsarAccion("Abrir en el explorador")
  assert.deepEqual(hecho, [["explorador", "/falso/docs"], ["cerrarOrion"]])
  pulsarAccion("Renombrar")
  assert.deepEqual(hecho, [["renombrar", "/falso/docs", true]])
  pulsarAccion("Mover a la papelera")
  assert.deepEqual(hecho, [["papelera", "/falso/docs"]])

  permisos = { renombrar: false, papelera: false }
  ponerApp(carpeta("/falso/sistema", true))
  assert.deepEqual(nombres(), ["Abrir en el explorador"], "ni «Abrir» en la carpeta listada ni escritura sin permiso")
  permisos = { renombrar: true, papelera: true }
})

test("ficha de fichero: solo un programa ofrece root; renombrar y papelera solo en el explorador", { skip: sinAgs }, () => {
  const fichero = (ruta: string, enExplorador: boolean) => ({
    appId: `exe:${ruta}`, name: ruta, iconName: "x", execRaw: "", execName: "", rutaEjecutable: ruta, enExplorador,
    launch: apunta("abrir"),
  })
  ponerApp(fichero("/falso/nota.pdf", false))
  assert.deepEqual(nombres(), ["Abrir", "Mostrar ubicación"])
  ponerApp(fichero("/falso/arranque.sh", true))
  assert.deepEqual(nombres(), ["Abrir", "Ejecutar como root", "Mostrar ubicación", "Renombrar", "Mover a la papelera"])
  pulsarAccion("Ejecutar como root")
  assert.deepEqual(hecho, [["cerrarOrion"], ["root", "'/falso/arranque.sh'"]])
  pulsarAccion("Renombrar")
  assert.deepEqual(hecho, [["renombrar", "/falso/arranque.sh", false]])
  pulsarAccion("Mostrar ubicación")
  assert.deepEqual(hecho, [["ubicacion", "/falso/arranque.sh"], ["cerrarOrion"]])
})
