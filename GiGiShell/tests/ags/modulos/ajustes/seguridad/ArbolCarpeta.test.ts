// El árbol de una carpeta en análisis: lista al abrirse (carpetas y ficheros, sin lo demás), pagina de
// 60 en 60, baja a subcarpetas y suelta la lectura al cerrarse.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { boton, desmontar } from "../../_dobles.ts"
import { cargarComunes, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/seguridad.json" with { type: "json" }

const DIRECTORIO = 1, REGULAR = 2, ENLACE = 3
const arbolDisco = new Map<string, [string, number][]>([
  ["/inventado", [["b.txt", REGULAR], ["atajo", ENLACE], ["sub", DIRECTORIO],
    ...Array.from({ length: 70 }, (_, i): [string, number] => [`z${String(i).padStart(2, "0")}`, REGULAR])]],
  ["/inventado/sub", [["dentro.txt", REGULAR]]],
])
const cancelados: string[] = []
let lecturas = 0

let m: any
if (!sinAgs) {
  class Cancellable { cancelado = false; cancel() { this.cancelado = true; cancelados.push("x") } is_cancelled() { return this.cancelado } }
  const Gio = {
    Cancellable, FileType: { DIRECTORY: DIRECTORIO, REGULAR }, FileQueryInfoFlags: { NOFOLLOW_SYMLINKS: 1 },
    File: { new_for_path: (ruta: string) => ({
      enumerate_children_async: (...a: any[]) => {
        lecturas++
        let entregado = false
        const enumerador = {
          next_files_async: (_n: number, _p: number, _c: unknown, fn: any) => fn(null, {}),
          next_files_finish: () => {
            if (entregado) return []
            entregado = true
            return (arbolDisco.get(ruta) ?? []).map(([n, tipo]) => ({ get_name: () => n, get_file_type: () => tipo }))
          },
          close_async: () => {},
        }
        a.at(-1)({ enumerate_children_finish: () => {
          if (!arbolDisco.has(ruta)) throw new Error("no existe")
          return enumerador
        } }, {})
      },
    }) },
  }
  const comunes = await cargarComunes({ "gi://Gio": { default: Gio }, "gi://GLib": { default: GLib },
    "ags/utilidades/iconoFichero": { iconoFichero: () => null } })
  const RUTA = "ags/modulos/ajustes/seguridad"
  comunes[`${RUTA}/FilaArchivo`] = await cargarTsx(`${RUTA}/FilaArchivo.tsx`, { dobles: comunes })
  m = await cargarTsx(`${RUTA}/ArbolCarpeta.tsx`, { dobles: comunes })
}

const nombres = (v: any) => porClase(v, "av-arbol-nombre").map((n) => textos(n, false)[0])

test("solo lee abierto, pagina, baja a subcarpetas y suelta al cerrar", { skip: sinAgs }, () => {
  const abierto = estado(false)
  const actual = estado(null as string | null)
  const v = m.default({ carpeta: "/inventado", actual, abierto })
  assert.equal(lecturas, 0)
  abierto.poner(true)
  assert.equal(lecturas, 1)
  assert.equal(nombres(v).length, 60)
  assert.ok(nombres(v).includes("sub") && !nombres(v).includes("atajo"), "los enlaces no se listan")
  pulsar(boton(v, t.cola.arbol.mas.replace("{{n}}", "12")))
  assert.equal(nombres(v).length, 72)

  const sub = porClase(v, "av-arbol-fila").find((f) => textos(f, false).includes("sub"))!
  pulsar(sub)
  assert.equal(lecturas, 2)
  assert.ok(nombres(v).includes("dentro.txt"))

  abierto.poner(false)
  assert.equal(nombres(v).length, 0)
  abierto.poner(true)
  assert.equal(nombres(v).length, 60, "al reabrir vuelve a la primera tanda")
  abierto.poner(false)
  desmontar()
  abierto.poner(true)
  assert.equal(lecturas, 3, "desmontado no vuelve a leer")
})

test("una carpeta vacía o que ya no existe lo dice", { skip: sinAgs }, () => {
  const abierto = estado(false)
  const v = m.default({ carpeta: "/no-existe", actual: estado(null), abierto })
  abierto.poner(true)
  assert.ok(textos(v).includes(t.cola.arbol.vacia))
  desmontar()
})
