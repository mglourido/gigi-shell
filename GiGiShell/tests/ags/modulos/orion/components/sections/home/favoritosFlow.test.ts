// Rejilla de favoritos de Inicio, con favorites.ts, appResolver.ts y el lanzamiento anclado reales:
// qué se ve, qué hace cada clic y qué queda en favorites.json al reordenar arrastrando.
import assert from "node:assert/strict"
import test from "node:test"
import { emitir } from "../../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../../_tsx.ts"
import { ejecutados, ficheros, sistema, vencer } from "../../../../../servicios/energia/_falsos.ts"
import { gesto, gtkUtilsDoble, deTipo } from "../../../_orion.ts"
import { sinRestos } from "../../../../_dobles.ts"

const FAVORITOS = "/falso/casa/.local/share/orion/favorites.json"
const favorito = (n: string) => ({ id: `${n}.desktop`, name: n.toUpperCase(), exec: n, iconName: n })
ficheros.set(FAVORITOS, JSON.stringify([favorito("uno"), favorito("fantasma"), favorito("dos"), favorito("tres")]))
for (const p of ["uno", "dos", "tres"]) sistema.programas.add(p)

const escritorios: Record<string, any> = {
  "dos.desktop": { get_commandline: () => "dos --ventana %U", get_filename: () => "/falso/apps/dos.desktop" },
}
const GioUnix = { DesktopAppInfo: { new: (id: string) => escritorios[id] ?? null } }
const hecho: unknown[][] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/orion/components/sections/home/favoritosFlow.tsx", {
    dobles: {
      "gi://GioUnix?version=2.0": { default: GioUnix },
      "gi://GioUnix": { default: GioUnix },
      "gi://GObject": { default: { TYPE_STRING: "texto" } },
      "ags/modulos/orion/state": { showAppContext: apunta("ficha"), hidePanel: apunta("cerrar") },
      "ags/modulos/orion/data/historial": { registrarApp: apunta("historial") },
      "ags/servicios/aplicaciones/catalogoInstaladas": { getAppInfos: () => [] },
      "ags/modulos/orion/components/shared/gtkUtils": gtkUtilsDoble,
      "ags/modulos/orion/components/shared/tarjetaApp": {
        crearIconoApp: () => null,
        construirTileApp: (boton: any, _i: unknown, nombre: string) => { boton.nombre = nombre },
      },
    },
  })
}

function montar(mapeado = true) {
  const raiz = m.HomeSection()
  const flow = deTipo(raiz, "Gtk.FlowBox")[0]
  if (mapeado) { raiz.props.mapped = true; emitir(raiz, "map") }
  return { raiz, flow }
}
const nombres = (flow: any): string[] => flow.hijos.map((b: any) => b.nombre)
const boton = (flow: any, nombre: string) => flow.hijos.find((b: any) => b.nombre === nombre)
/** El orden que pintaría el FlowBox: su `set_sort_func` sobre los hijos actuales. */
function orden(flow: any): string[] {
  const comparar = flow.llamadas.find(([n]: [string]) => n === "set_sort_func")[1][0]
  const celda = (b: any) => ({ get_first_child: () => b })
  return [...flow.hijos].sort((a, b) => comparar(celda(a), celda(b))).map((b: any) => b.nombre)
}
const guardados = () => JSON.parse(ficheros.get(FAVORITOS)!).map((f: any) => f.id.replace(".desktop", ""))
function limpiar() { hecho.length = 0; ejecutados.length = 0; vencer() }

test("los tiles se montan al enseñar la sección y solo salen los que existen", { skip: sinAgs }, () => {
  const { raiz, flow } = montar(false)
  assert.deepEqual(nombres(flow), [])
  raiz.props.mapped = true; emitir(raiz, "map")
  assert.deepEqual(nombres(flow), ["UNO", "DOS", "TRES"])
})

test("un clic rellena la ficha con el Exec del .desktop y su ruta, sin lanzar", { skip: sinAgs }, () => {
  const { flow } = montar()
  limpiar()
  emitir(boton(flow, "DOS"), "clicked")
  assert.equal(ejecutados.length, 0)
  const [[que, ficha]] = hecho as [string, any][]
  assert.equal(que, "ficha")
  assert.deepEqual([ficha.appId, ficha.execRaw, ficha.execName, ficha.desktopFile],
    ["dos.desktop", "dos --ventana", "dos", "/falso/apps/dos.desktop"])
  // El «Abrir» de esa ficha lanza anclado y lo apunta en el historial.
  ficha.launch()
  assert.deepEqual(ejecutados, [["/falso/config/hypr/scripts/lanzar-anclado.py", "dos --ventana"]])
  assert.equal(hecho.at(-1)![1], "abierta")
})

test("doble clic lanza y cierra Orion; el clic que GTK emite después se ignora", { skip: sinAgs }, () => {
  const { flow } = montar()
  limpiar()
  gesto(boton(flow, "UNO"), "GestureClick", "pressed", 2)
  emitir(boton(flow, "UNO"), "clicked")
  assert.deepEqual(ejecutados, [["/falso/config/hypr/scripts/lanzar-anclado.py", "uno"]])
  assert.deepEqual(hecho.map(([n]) => n), ["historial", "cerrar"])
})

test("arrastrar reordena en vivo; soltar fuera restaura; soltar encima lo guarda", { skip: sinAgs }, () => {
  const { flow } = montar()
  limpiar()
  const origen = boton(flow, "TRES"), destino = boton(flow, "UNO")
  gesto(origen, "DragSource", "prepare")
  gesto(origen, "DragSource", "drag-begin")
  assert.ok(origen.clases.has("app-dragging"), "el tile que se lleva se marca")
  gesto(destino, "DropTarget", "motion")
  assert.deepEqual(orden(flow), ["TRES", "UNO", "DOS"])
  // Con un arrastre en curso el tile ni se selecciona ni se abre.
  emitir(origen, "clicked")
  gesto(origen, "GestureClick", "pressed", 2)
  assert.deepEqual([hecho, ejecutados], [[], []])
  gesto(origen, "DragSource", "drag-end")
  assert.ok(!origen.clases.has("app-dragging"))
  assert.deepEqual(orden(flow), ["UNO", "DOS", "TRES"])
  assert.deepEqual(guardados(), ["uno", "fantasma", "dos", "tres"])

  gesto(origen, "DragSource", "prepare")
  gesto(destino, "DropTarget", "motion")
  gesto(destino, "DropTarget", "drop")
  gesto(origen, "DragSource", "drag-end")
  vencer()
  // Los que no se ven (programa ausente) se conservan al final, no se pierden.
  assert.deepEqual(guardados(), ["tres", "uno", "dos", "fantasma"])
  assert.deepEqual(nombres(flow), ["TRES", "UNO", "DOS"])
})

test("con dos monitores, arrastrar en uno reordena ese, no el otro", { skip: sinAgs }, () => {
  const primero = montar(), segundo = montar()
  limpiar()
  const antes = orden(primero.flow)
  const [a, , c] = antes
  gesto(boton(primero.flow, c), "DragSource", "prepare")
  gesto(boton(primero.flow, a), "DropTarget", "motion")
  assert.equal(orden(primero.flow)[0], c)
  assert.deepEqual(orden(segundo.flow), antes)
  gesto(boton(primero.flow, c), "DragSource", "drag-end")
  assert.deepEqual(orden(primero.flow), antes)
})

test("un cambio de favoritos con la sección oculta se pinta al volver a enseñarla", { skip: sinAgs }, () => {
  const { raiz, flow } = montar()
  const antes = nombres(flow)
  raiz.props.mapped = false
  const otra = montar()
  gesto(boton(otra.flow, antes[2]), "DragSource", "prepare")
  gesto(boton(otra.flow, antes[0]), "DropTarget", "motion")
  gesto(boton(otra.flow, antes[0]), "DropTarget", "drop")
  vencer()
  assert.deepEqual(nombres(flow), antes)
  raiz.props.mapped = true
  emitir(raiz, "map")
  assert.deepEqual(nombres(flow), [antes[2], antes[0], antes[1]])
})

test("los favoritos de un monitor que se va no dejan suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => montar())
})
