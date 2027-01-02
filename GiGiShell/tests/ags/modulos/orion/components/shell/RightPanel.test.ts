// El panel derecho de Orion: qué hace cada acción de la ficha y en qué queda Fijar y Desinstalar, que
// escriben en disco y borran favoritos.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, emitir, porClase, textos, widget } from "../../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../../_tsx.ts"
import { ejecutados, ficheros, turno } from "../../../../servicios/energia/_falsos.ts"
import { sinRestos } from "../../../_dobles.ts"

const [rightPanelApp, ponerApp] = createState(null as any)
const [favorites, ponerFavoritos] = createState([] as any[])
const hecho: unknown[][] = []
const seleccionadas: unknown[] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }
let resultado = "ok"
GLib.file_test = (r: string) => ficheros.has(r)
const rutaConfigApp = "/falso/config compartida/editor.conf"

let panel: any
let modulo: any
if (!sinAgs) {
  const m = await cargarTsx("ags/modulos/orion/components/shell/RightPanel.tsx", {
    dobles: {
      "ags/modulos/orion/state": {
        rightPanelApp, rightPanelVisible: createState(true)[0], orionVisible: createState(true)[0],
        hidePanel: apunta("cerrarOrion"), hideRightPanel: apunta("cerrarFicha"),
        suspenderPanel: () => true, reanudarPanel: apunta("reanudar"), descartarSuspension: apunta("descartar"),
      },
      "ags/modulos/orion/data/favorites": {
        favorites, isFavorite: (id: string) => favorites().some((f: any) => f.id === id),
        addFavorite: (f: any) => ponerFavoritos([...favorites(), f]),
        removeFavorite: (id: string) => ponerFavoritos(favorites().filter((f: any) => f.id !== id)),
      },
      "ags/modulos/orion/data/abrirConfiguracionApp": {
        abrirConfiguracionApp: (_exec: string, _id: string, nombre: string) => {
          ejecutados.push(ficheros.has(rutaConfigApp)
            ? ["xdg-open", rutaConfigApp]
            : ["kitty", "--", "bash", "-c", 'printf "No config para %s\\n" "$1"; sleep 3', "bash", nombre])
        },
      },
      "ags/modulos/orion/data/historial": { olvidarApp: apunta("olvidar") },
      "ags/servicios/aplicaciones/invalidacionCatalogo": { invalidarCatalogoApps: apunta("invalidar") },
      "ags/modulos/orion/data/uninstall": { desinstalarApp: async () => resultado },
      "ags/modulos/orion/data/ejecutables": {
        lanzarComoRoot: apunta("root"), comandoDe: (r: string) => `'${r}'`, execDeApp: (e: string) => e,
        mostrarUbicacionFicha: apunta("ubicacion"), ubicacionDeApp: () => "/usr/bin/editor", seEjecuta: () => true,
      },
      "ags/modulos/orion/components/shared/tarjetaApp": { crearIconoApp: () => widget("icono") },
    },
  })
  modulo = m
  panel = m.default({ navegacion: { establecerAcciones: () => {}, seleccionarAccion: (n: unknown) => { seleccionadas.push(n) } } })
}

const app = (id: string) => ({
  appId: id, name: "Editor", iconName: "editor", execRaw: "editor --nuevo", execName: "editor",
  launch: apunta("abrir"),
})
const nombres = () => porClase(panel, "rp-action").map((b) => textos(b)[0])
function pulsarAccion(nombre: string) {
  const boton = porClase(panel, "rp-action").find((b) => textos(b)[0] === nombre)
  assert.ok(boton, `no está «${nombre}»: ${nombres()}`)
  hecho.length = 0; ejecutados.length = 0
  emitir(boton, "clicked")
}

test("abrir, abrir como root y mostrar ubicación actúan sobre esa app y apartan Orion", { skip: sinAgs }, () => {
  ponerApp(app("a.desktop"))
  pulsarAccion("Abrir")
  assert.deepEqual(hecho, [["abrir"], ["cerrarOrion"]])
  pulsarAccion("Ejecutar como root")
  assert.deepEqual(hecho, [["cerrarOrion"], ["root", "editor --nuevo"]])
  pulsarAccion("Mostrar ubicación")
  assert.deepEqual(hecho, [["ubicacion", "/usr/bin/editor"], ["cerrarOrion"]])
})

test("editar config abre la ruta localizada; sin ninguna, lo dice en una terminal", { skip: sinAgs }, () => {
  pulsarAccion("Editar config")
  assert.equal(ejecutados[0][0], "kitty")
  ficheros.set(rutaConfigApp, "")
  pulsarAccion("Editar config")
  assert.deepEqual(ejecutados, [["xdg-open", rutaConfigApp]])
})

test("fijar y desfijar cambian el favorito y el texto del botón", { skip: sinAgs }, () => {
  pulsarAccion("Fijar en inicio")
  assert.deepEqual(favorites().map((f: any) => [f.id, f.exec]), [["a.desktop", "editor --nuevo"]])
  pulsarAccion("Desfijar")
  assert.deepEqual(favorites(), [])
})

test("el foco en una acción de la ficha la deja seleccionada", { skip: sinAgs }, () => {
  ponerApp(app("a.desktop"))
  const boton = porClase(panel, "rp-action")[1]
  seleccionadas.length = 0
  boton.has_focus = false
  emitir(boton, "notify::has-focus")
  assert.equal(seleccionadas.length, 0)
  boton.has_focus = true
  emitir(boton, "notify::has-focus")
  assert.equal(seleccionadas.length, 1)
})

test("desinstalar solo olvida la app si de verdad se fue", { skip: sinAgs }, async () => {
  for (const [r, sigueFijada, resto] of [
    ["cancelado", true, [["reanudar", { soltarApp: false }]]],
    ["externo", true, [["descartar"]]],
    ["ok", false, [["olvidar", "a.desktop"], ["invalidar"], ["reanudar", { soltarApp: true }]]],
  ] as const) {
    resultado = r
    ponerFavoritos([{ id: "a.desktop" }])
    pulsarAccion("Desinstalar")
    await turno()
    assert.equal(favorites().length === 1, sigueFijada, r)
    assert.deepEqual(hecho, resto, r)
  }
})

test("la ficha de un monitor que se va no deja suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => modulo.default({ navegacion: { establecerAcciones: () => {}, seleccionarAccion: () => {} } }))
})
