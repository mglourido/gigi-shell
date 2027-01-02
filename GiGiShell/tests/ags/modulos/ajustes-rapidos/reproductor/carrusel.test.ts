import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { onCleanup } from "../../../_gtk.ts"
import { simular } from "../../../servicios/energia/_falsos.ts"
import { desmontar } from "../../_dobles.ts"

const temporizadores = new Map<number, { ms: number; fn: () => unknown }>()
const retirados: number[] = []
let siguiente = 1
simular({
  ags: { onCleanup },
  "gi://GLib": { default: {
    PRIORITY_DEFAULT: 0,
    SOURCE_REMOVE: false,
    timeout_add: (_prioridad: number, ms: number, fn: () => unknown) => {
      const id = siguiente++
      temporizadores.set(id, { ms, fn })
      return id
    },
    source_remove: (id: number) => { retirados.push(id); temporizadores.delete(id) },
  } },
})

const { usarCarrusel } = await import("../../../../../ags/modulos/ajustes-rapidos/reproductor/carrusel.ts")

function vencer(ms: number) {
  const [id, timer] = [...temporizadores.entries()].find(([, t]) => t.ms === ms) ?? []
  assert.ok(timer, `hay un temporizador de ${ms} ms`)
  temporizadores.delete(id!)
  timer.fn()
}

afterEach(() => {
  desmontar()
  temporizadores.clear()
  retirados.length = 0
})

test("sin contenido cambia al instante y una animación no acepta un segundo salto", () => {
  const carrusel = usarCarrusel()
  let cambios = 0
  carrusel.deslizar(1, () => cambios++)
  assert.equal(cambios, 1)

  const clases = new Set<string>()
  carrusel.fijarContenido({ add_css_class: (c: string) => clases.add(c), remove_css_class: (c: string) => clases.delete(c) } as any)
  carrusel.deslizar(1, () => cambios++)
  carrusel.deslizar(-1, () => cambios++)
  assert.deepEqual([...clases], ["switch-out-next"])
  assert.equal(temporizadores.size, 1)

  vencer(110)
  assert.equal(cambios, 2)
  assert.ok(clases.has("switch-enter-next"))
  vencer(16)
  assert.equal(clases.size, 0)
  vencer(130)
  assert.equal(temporizadores.size, 0)
})

test("al desmontar cancela la fase de animación pendiente", () => {
  const carrusel = usarCarrusel()
  carrusel.fijarContenido({ add_css_class() {}, remove_css_class() {} } as any)
  carrusel.deslizar(-1, () => {})
  const id = [...temporizadores.keys()][0]
  desmontar()
  assert.deepEqual(retirados, [id])
  assert.equal(temporizadores.size, 0)
})
